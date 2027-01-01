// Sends every page (*.dc.html, and the home page at "/"). Each page is sent:
//
//  • with versioned file addresses, an import map and module preloads
//    (lib/assets.js), so repeat visits and moving between pages reuse the
//    browser's copies of the site's code instead of asking the server;
//  • with a soft cross-fade between pages instead of a blank flash, in
//    browsers that support it (skipped when the visitor has asked their
//    system for reduced motion);
//  • storefront pages only: with the marketing tags switched on in the
//    admin panel (lib/siteTags.js), and with speculation rules — when a
//    shopper rests the pointer on a link (or starts to tap it), Chrome and
//    Edge load that page in the background, so it is already on screen
//    when the click lands. A page loaded that way sends no marketing events
//    and records nothing (recently viewed, last visit) until it is actually
//    shown — see lib/metaPixel.js, lib/googleTagManager.js, utils/tracking.js
//    and utils/recentlyViewed.js. Other browsers simply load pages as before.
//
// Pages are always re-checked by the browser (a cheap "not modified" answer
// when nothing changed), so a change in the admin panel or a deploy is
// live on the next page load.

const fs = require('fs');
const path = require('path');
const siteTags = require('./siteTags');

const PAGE = /^\/[A-Za-z0-9_-]+\.dc\.html$/;
const STOREFRONT_PAGE = /^\/(?!Admin)[A-Za-z0-9_-]+\.dc\.html$/;
// The home page is served at the site's own address; its file keeps its name
// (server/app.js sends the old /Home.dc.html address here permanently).
const HOME_FILE = '/Home.dc.html';

const VIEW_TRANSITION = '<style>@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}</style>';

// Links to the site's own pages only; never the admin panel, the API, files,
// downloads, or links opening a new tab. "moderate": on hover (~200 ms) or
// the start of a tap/click — not every link on the page.
// ('/*.dc.html' and '/' match with or without a ?query.)
const SPECULATION_RULES = `<script type="speculationrules">${JSON.stringify({
  prerender: [{
    where: {
      and: [
        { or: [{ href_matches: '/' }, { href_matches: '/*.dc.html' }] },
        { not: { href_matches: '/Admin*' } },
        { not: { selector_matches: '[target=_blank], [download], [data-no-prerender]' } },
      ],
    },
    eagerness: 'moderate',
  }],
})}</script>`;

const fileCache = new Map(); // absolute path -> { mtimeMs, size, html, key }
async function readPage(file) {
  const st = await fs.promises.stat(file);
  if (!st.isFile()) throw Object.assign(new Error('Not a file'), { code: 'ENOENT' });
  const hit = fileCache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  const html = await fs.promises.readFile(file, 'utf8');
  const entry = { mtimeMs: st.mtimeMs, size: st.size, html, key: `${st.mtimeMs}:${st.size}` };
  fileCache.set(file, entry);
  return entry;
}

function insertBeforeHeadClose(html, code) {
  const at = html.search(/<\/head\s*>/i);
  return at === -1 ? html : html.slice(0, at) + code + html.slice(at);
}

function pageMiddleware(rootDir, assets) {
  return async function sitePage(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const pagePath = req.path === '/' ? HOME_FILE : req.path;
    if (!PAGE.test(pagePath)) return next();
    let file;
    try { file = await readPage(path.join(rootDir, pagePath.slice(1))); } catch (_) { return next(); }

    let html = assets.preparePage(pagePath, file.html, file.key);
    const storefront = STOREFRONT_PAGE.test(pagePath);
    html = insertBeforeHeadClose(html, VIEW_TRANSITION + (storefront ? SPECULATION_RULES : ''));

    let userData = null;
    if (storefront) {
      const out = await siteTags.decoratePage(req, html);
      html = out.html;
      userData = out.userData;
    }

    // Always re-checked (the ETag changes with the page, its files and the
    // tag settings). A page carrying a customer's details is theirs only;
    // a stricter rule set earlier (the Exclusive page) is kept.
    const set = res.get('Cache-Control');
    if (!set) res.set('Cache-Control', userData ? 'private, no-cache' : 'public, max-age=0');
    else if (userData && !/private/i.test(set)) res.set('Cache-Control', 'private, no-cache');
    res.type('html');
    return res.send(html);
  };
}

module.exports = { pageMiddleware, PAGE, STOREFRONT_PAGE };
