// The marketing tags on the storefront pages. As each storefront .dc.html
// page is sent, the tags switched on in the admin panel are added to it:
//
//   <head>
//     Google Tag Manager          ← straight after <head>, as Google asks
//     Meta domain verification    ← home page only, pixel on or off
//     …the page's own head…
//     window.__oncdTags + contact-link taps
//     Meta Pixel base code        ← before </head>, as Meta asks
//     Organization structured data ← home page only: the public social
//                                    profiles (Admin › Social Media), for
//                                    search engines
//   </head>
//
// So the page files carry no tracking code, a change in the admin panel is
// live on the next page load, and admin pages are never tracked. With every
// tag off (or the settings out of reach) the plain file is served exactly
// as before — except the home page's verification tag, which falls back to
// Meta's code (lib/metaPixel.js) so Meta's re-checks never miss it.
//
// window.__oncdTags = { meta: { id, events, matching } | null, gtm: 'GTM-…' | null }
// is what utils/tracking.js (the storefront's events) and the Cookie and
// Privacy Policy pages read.

const fs = require('fs');
const path = require('path');
const metaPixel = require('./metaPixel');
const googleTagManager = require('./googleTagManager');
const socialLinks = require('./socialLinks');
const { scriptJson } = require('./tagSettingsStore');

// Storefront pages only: every *.dc.html page except the Admin ones.
const STOREFRONT_PAGE = /^\/(?!Admin)[A-Za-z0-9_-]+\.dc\.html$/;
// Where "/" redirects (server/app.js) — the page Meta reads to verify the domain.
const HOME_PAGE = '/Home.dc.html';

const fileCache = new Map(); // absolute path -> { mtimeMs, size, html }
async function readPage(file) {
  const st = await fs.promises.stat(file);
  if (!st.isFile()) throw Object.assign(new Error('Not a file'), { code: 'ENOENT' });
  const hit = fileCache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.html;
  const html = await fs.promises.readFile(file, 'utf8');
  fileCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, html });
  return html;
}

// Runs in the browser — added to the page as source. A tap on a WhatsApp,
// phone, email, LINE or Skype link is a "contact" for the tags that are on.
// It's checked after the page's own click handlers, so a cancelled tap, or
// one that just sent an inquiry (counted as a lead — utils/tracking.js
// marks lastLeadAt), isn't counted.
function contactTapListener() {
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href') || '';
    var m = /^tel:/i.test(h) ? 'phone'
      : /^mailto:/i.test(h) ? 'email'
      : /^(https?:\/\/)?(wa\.me|api\.whatsapp\.com)\/|^whatsapp:/i.test(h) ? 'whatsapp'
      : /^https?:\/\/line\.me\//i.test(h) ? 'line'
      : /^skype:/i.test(h) ? 'skype' : '';
    if (!m) return;
    setTimeout(function () {
      var t = window.__oncdTags;
      if (e.defaultPrevented || !t) return;
      if (t.lastLeadAt && Date.now() - t.lastLeadAt < 3000) return;
      if (t.meta && t.meta.events.Contact !== false && typeof window.fbq === 'function') {
        var label = { phone: 'Phone', email: 'Email', whatsapp: 'WhatsApp', line: 'LINE', skype: 'Skype' }[m];
        try { window.fbq('track', 'Contact', { content_name: label }); } catch (_) {}
      }
      if (t.gtm) (window.dataLayer = window.dataLayer || []).push({ event: 'contact', contact_method: m });
    }, 0);
  }, true);
}

function siteEventsCode(cfg) {
  return `
<!-- Site events for the marketing tags (utils/tracking.js) -->
<script>
window.__oncdTags=${scriptJson(cfg)};
(${contactTapListener.toString()})();
</script>
`;
}

function insertAfterHeadOpen(html, code) {
  const m = /<head(?:\s[^>]*)?>/i.exec(html);
  if (!m) return null;
  const at = m.index + m[0].length;
  return html.slice(0, at) + code + html.slice(at);
}
function insertBeforeHeadClose(html, code) {
  const at = html.search(/<\/head\s*>/i);
  if (at === -1) return null;
  return html.slice(0, at) + code + html.slice(at);
}

// schema.org Organization with the business's public profiles ("sameAs"),
// so search engines can tie them to this website. Only links everyone may
// see; none → nothing added.
function organizationCode(req, profiles) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'ONCD',
    url: `${req.protocol}://${req.get('host')}/`,
    sameAs: profiles,
  };
  return `
<!-- Organization + social profiles (managed in Admin › Social Media) -->
<script type="application/ld+json">${scriptJson(data)}</script>
`;
}

async function settingsOrNull(promise) {
  try { return await promise; } catch (_) { return null; }
}

// Placed just before the static file server (server/app.js).
function pageMiddleware(rootDir) {
  return async function siteTagPages(req, res, next) {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !STOREFRONT_PAGE.test(req.path)) return next();

    const isHome = req.path === HOME_PAGE;
    const [meta, gtm, social] = await Promise.all([
      settingsOrNull(metaPixel.getSettings()),
      settingsOrNull(googleTagManager.getSettings()),
      isHome ? settingsOrNull(socialLinks.getSettings()) : null,
    ]);
    const metaOn = metaPixel.isLive(meta);
    const gtmOn = googleTagManager.isLive(gtm);
    const verifyCode = isHome ? metaPixel.domainVerificationFor(meta) : '';
    const profiles = social ? socialLinks.publicProfileUrls(social) : [];
    if (!metaOn && !gtmOn && !verifyCode && !profiles.length) return next();

    let html;
    try { html = await readPage(path.join(rootDir, req.path.slice(1))); } catch (_) { return next(); }

    const userData = metaOn ? await metaPixel.userDataFor(req, meta) : null;
    const cfg = { meta: metaOn ? metaPixel.clientConfig(meta) : null, gtm: gtmOn ? gtm.containerId : null };
    const top = (gtmOn ? googleTagManager.headCode(gtm) : '')
      + (verifyCode ? metaPixel.domainVerificationTag(verifyCode) : '');
    const bottom = (metaOn || gtmOn ? siteEventsCode(cfg) + (metaOn ? metaPixel.headCode(meta, userData) : '') : '')
      + (profiles.length ? organizationCode(req, profiles) : '');

    let out = html;
    if (top) { out = insertAfterHeadOpen(out, top); if (out === null) return next(); }
    if (bottom) { out = insertBeforeHeadClose(out, bottom); if (out === null) return next(); }

    // Same caching as the plain files (always revalidated; the ETag changes
    // with the settings). A page carrying a customer's details is theirs
    // only. A stricter rule set earlier (the Exclusive page) is kept.
    const set = res.get('Cache-Control');
    if (!set) res.set('Cache-Control', userData ? 'private, no-cache' : 'public, max-age=0');
    else if (userData && !/private/i.test(set)) res.set('Cache-Control', 'private, no-cache');
    res.type('html');
    return res.send(out);
  };
}

module.exports = { pageMiddleware };
