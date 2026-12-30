// Meta (Facebook) Pixel — the settings behind Admin › Meta Pixel, and the
// base code every storefront page gets in its <head>.
//
// How it reaches the pages: the server adds the snippet to each storefront
// .dc.html page as it sends it (pageMiddleware below), so the pages
// themselves carry no tracking code, a change in the admin panel is live on
// the next page load, and admin pages are never tracked.
//
// Where the settings live: one reserved row in seo_pages (page_key
// '_meta_pixel'). seo_pages already holds what goes into each page's <head>,
// and a new row needs no schema change. meta_description holds the settings
// as JSON. The SEO page and the public SEO route never touch keys that start
// with '_' (routes/seoPostgres.js, routes/adminSeoPostgres.js).
//
// Until someone saves Admin › Meta Pixel for the first time there is no row:
// the pixel from Meta's setup instructions (DEFAULT_PIXEL_ID) is on, with
// every event, and advanced matching is off.
//
// Storefront events (fbq('track', …)) are sent by utils/metaPixel.js; the
// snippet hands it the settings as window.__oncdPixel.

const fs = require('fs');
const path = require('path');
const db = require('../db/postgres');

const ROW_KEY = '_meta_pixel';
const DEFAULT_PIXEL_ID = '1211623948055926';

// The standard Meta events this site sends besides PageView (which is part
// of the base code and always on). The admin page lists them from here.
const EVENTS = [
  { key: 'ViewContent', label: 'Product viewed', help: 'A diamond, jewelry or gemstone page is opened.' },
  { key: 'Search', label: 'Search', help: 'A visitor searches the Diamonds, Jewelry, Gemstones or Exclusive Collection list.' },
  { key: 'AddToCart', label: 'Added to inquiry cart', help: 'A product is added to the inquiry cart.' },
  { key: 'AddToWishlist', label: 'Saved for later', help: 'A signed-in customer saves a product (the heart).' },
  { key: 'Lead', label: 'Inquiry sent', help: 'An inquiry is sent by WhatsApp, email or LINE — from a product, a shop list or the inquiry cart.' },
  { key: 'Contact', label: 'Contact', help: 'A message is sent from the Contact page, or a visitor taps your WhatsApp, phone, email, LINE or Skype link.' },
  { key: 'CompleteRegistration', label: 'Account created', help: 'A new customer confirms their email address (the account then waits for your approval).' },
];
const EVENT_KEYS = EVENTS.map((e) => e.key);

// Meta pixel IDs are 15–16 digit numbers; a little leeway either side in
// case Meta ever changes the length. Digits only also means the ID can go
// straight into the page's <script> with nothing to escape.
const PIXEL_ID_RE = /^\d{10,20}$/;
function cleanPixelId(v) {
  return String(v == null ? '' : v).replace(/[\s-]/g, '');
}
function isValidPixelId(v) {
  return PIXEL_ID_RE.test(String(v || ''));
}

function defaults() {
  const events = {};
  for (const k of EVENT_KEYS) events[k] = true;
  return { enabled: true, pixelId: DEFAULT_PIXEL_ID, events, advancedMatching: false };
}

// Anything stored (or sent) is reduced to exactly this shape.
function normalize(raw) {
  const d = defaults();
  const r = raw && typeof raw === 'object' ? raw : {};
  const events = {};
  for (const k of EVENT_KEYS) events[k] = r.events && typeof r.events[k] === 'boolean' ? r.events[k] : d.events[k];
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    pixelId: typeof r.pixelId === 'string' ? cleanPixelId(r.pixelId) : d.pixelId,
    events,
    advancedMatching: typeof r.advancedMatching === 'boolean' ? r.advancedMatching : d.advancedMatching,
  };
}

// ── Reading the settings ─────────────────────────────────────────────
// Every storefront page view needs them, so they're kept in memory and
// re-read every 30 seconds (a save refreshes them at once).
const TTL_MS = 30 * 1000;
let cache = null; // { at, value: { settings, saved, updatedAt } }
let inflight = null;

async function readRow() {
  const row = await db.get('SELECT meta_description, updated_at FROM seo_pages WHERE page_key = $1', [ROW_KEY]);
  if (!row) return { settings: defaults(), saved: false, updatedAt: null };
  let parsed = null;
  try { parsed = JSON.parse(row.meta_description || 'null'); } catch (_) { parsed = null; }
  return { settings: normalize(parsed), saved: true, updatedAt: row.updated_at || null };
}

// { settings, saved, updatedAt }. Throws only if the database can't be
// reached and nothing has been read yet.
async function getState({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  if (!inflight) {
    inflight = readRow()
      .then((value) => { cache = { at: Date.now(), value }; return value; })
      .finally(() => { inflight = null; });
  }
  try {
    return await inflight;
  } catch (err) {
    // A brief database hiccup keeps the last known settings rather than
    // switching tracking on or off by accident.
    if (cache) return cache.value;
    throw err;
  }
}

async function getSettings() {
  return (await getState()).settings;
}

// ── Saving (Admin › Meta Pixel) ──────────────────────────────────────
// Returns { settings } or { error } — the message is shown to the admin.
function validate(body) {
  const b = body && typeof body === 'object' ? body : {};
  const pixelId = cleanPixelId(b.pixelId);
  const enabled = b.enabled === true;
  if (pixelId && !isValidPixelId(pixelId)) {
    return { error: 'That doesn’t look like a pixel ID. It’s the 15–16 digit number shown in Meta Events Manager (numbers only).' };
  }
  if (enabled && !pixelId) {
    return { error: 'Enter your pixel ID to switch the pixel on — the 15–16 digit number shown in Meta Events Manager.' };
  }
  const events = {};
  for (const k of EVENT_KEYS) events[k] = !(b.events && b.events[k] === false);
  return { settings: { enabled, pixelId, events, advancedMatching: b.advancedMatching === true } };
}

async function save(settings) {
  const clean = normalize(settings);
  await db.query(
    `INSERT INTO seo_pages (page_key, meta_title, meta_description, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (page_key) DO UPDATE SET meta_title = EXCLUDED.meta_title, meta_description = EXCLUDED.meta_description, updated_at = NOW()`,
    [ROW_KEY, 'Meta Pixel settings (Admin › Meta Pixel)', JSON.stringify(clean)]
  );
  cache = null;
  return getState({ fresh: true });
}

// ── Advanced matching ────────────────────────────────────────────────
// For a signed-in customer the pixel's init call carries their email,
// phone and customer number — normalised the way Meta asks (lowercase
// email, phone digits with country code) and SHA-256 hashed here, so the
// readable values never appear in the page or reach Meta. Looked up once
// every few minutes per customer, not on every page.
const crypto = require('crypto');
const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const MATCH_TTL_MS = 5 * 60 * 1000;
const matchCache = new Map(); // customerId -> { at, data }

async function matchingDataFor(customerId) {
  const hit = matchCache.get(customerId);
  if (hit && Date.now() - hit.at < MATCH_TTL_MS) return hit.data;
  const row = await db.get('SELECT id, email, mobile FROM customers WHERE id = $1', [customerId]);
  let data = null;
  if (row) {
    data = {};
    const em = String(row.email || '').trim().toLowerCase();
    if (em) data.em = sha256(em);
    const ph = String(row.mobile || '').replace(/\D/g, '').replace(/^00/, '');
    if (ph.length >= 7) data.ph = sha256(ph);
    data.external_id = sha256(String(row.id));
  }
  if (matchCache.size > 1000) matchCache.clear();
  matchCache.set(customerId, { at: Date.now(), data });
  return data;
}

function sessionCustomerId(req) {
  const n = Number(req && req.session ? req.session.customerId : null);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// ── The snippet ──────────────────────────────────────────────────────
// JSON for inside an inline <script>: "<" can't end the tag early, and the
// two line separators JavaScript rejects in strings are escaped.
function scriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// Meta's base code (unchanged apart from the ID), plus:
//  • window.__oncdPixel — the settings utils/metaPixel.js reads;
//  • one click listener that sends "Contact" when a visitor taps a
//    WhatsApp / phone / email / LINE / Skype link — skipped when that same
//    tap just sent an inquiry (counted as "Lead" instead) or was cancelled.
function snippet(settings, userData) {
  const id = settings.pixelId;
  const cfg = { id, events: settings.events, matching: !!(settings.advancedMatching) };
  const init = userData ? `fbq('init', '${id}', ${scriptJson(userData)});` : `fbq('init', '${id}');`;
  return `
<!-- Meta Pixel Code (managed in Admin › Meta Pixel) -->
<script>
window.__oncdPixel=${scriptJson(cfg)};
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window,document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
${init}
fbq('track', 'PageView');
document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href')||'',m=/^tel:/i.test(h)?'Phone':/^mailto:/i.test(h)?'Email':/^(https?:\\/\\/)?(wa\\.me|api\\.whatsapp\\.com)\\/|^whatsapp:/i.test(h)?'WhatsApp':/^https?:\\/\\/line\\.me\\//i.test(h)?'LINE':/^skype:/i.test(h)?'Skype':'';if(!m)return;setTimeout(function(){var c=window.__oncdPixel;if(e.defaultPrevented||!c||c.events.Contact===false)return;if(c.lastLeadAt&&Date.now()-c.lastLeadAt<3000)return;try{fbq('track','Contact',{content_name:m});}catch(_){}},0);},true);
</script>
<noscript><img height="1" width="1" style="display:none" alt="" src="https://www.facebook.com/tr?id=${id}&amp;ev=PageView&amp;noscript=1"/></noscript>
<!-- End Meta Pixel Code -->
`;
}

function injectInto(html, code) {
  const at = html.search(/<\/head\s*>/i);
  if (at === -1) return html;
  return html.slice(0, at) + code + html.slice(at);
}

// ── Serving the storefront pages ─────────────────────────────────────
// Storefront pages only: every *.dc.html page except the Admin ones.
const STOREFRONT_PAGE = /^\/(?!Admin)[A-Za-z0-9_-]+\.dc\.html$/;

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

// Placed just before the static file server. Anything it doesn't handle
// (pixel off, not a storefront page, a missing file, the database out of
// reach) falls through to the plain file exactly as before.
function pageMiddleware(rootDir) {
  return async function metaPixelPages(req, res, next) {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !STOREFRONT_PAGE.test(req.path)) return next();
    let settings;
    try { settings = await getSettings(); } catch (_) { return next(); }
    if (!settings.enabled || !isValidPixelId(settings.pixelId)) return next();

    let html;
    try { html = await readPage(path.join(rootDir, req.path.slice(1))); } catch (_) { return next(); }

    let userData = null;
    if (settings.advancedMatching) {
      const cid = sessionCustomerId(req);
      if (cid) { try { userData = await matchingDataFor(cid); } catch (_) { userData = null; } }
    }

    // Same caching as the plain files (always revalidated; the ETag changes
    // with the settings). A page carrying a customer's details is theirs
    // only. A stricter rule set earlier (the Exclusive page) is kept.
    const set = res.get('Cache-Control');
    if (!set) res.set('Cache-Control', userData ? 'private, no-cache' : 'public, max-age=0');
    else if (userData && !/private/i.test(set)) res.set('Cache-Control', 'private, no-cache');
    res.type('html');
    return res.send(injectInto(html, snippet(settings, userData)));
  };
}

module.exports = {
  ROW_KEY,
  DEFAULT_PIXEL_ID,
  EVENTS,
  getState,
  getSettings,
  validate,
  save,
  isValidPixelId,
  pageMiddleware,
  // for tests
  _snippet: snippet,
  _injectInto: injectInto,
};
