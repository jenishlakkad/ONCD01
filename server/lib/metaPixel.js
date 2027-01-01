// Meta (Facebook) Pixel — the settings behind Admin › Meta Pixel and the
// base code storefront pages get in their <head> (added by lib/siteTags.js,
// so the pages carry no tracking code and admin pages are never tracked).
//
// Settings: reserved seo_pages row '_meta_pixel' (lib/tagSettingsStore.js).
// Until someone saves Admin › Meta Pixel there is no row: the pixel from
// Meta's setup instructions (DEFAULT_PIXEL_ID) is on, with every event, and
// advanced matching is off.
//
// Domain verification: Meta's <meta name="facebook-domain-verification">
// tag on the home page (lib/siteTags.js), which proves to Meta Business
// that this website is ours. It doesn't depend on the pixel being on, and
// it must stay after the domain is verified — Meta checks it again from
// time to time.
//
// Storefront events (fbq('track', …)) are sent by utils/tracking.js.

const crypto = require('crypto');
const db = require('../db/postgres');
const { createStore, scriptJson } = require('./tagSettingsStore');

const ROW_KEY = '_meta_pixel';
const DEFAULT_PIXEL_ID = '1211623948055926';
const DEFAULT_DOMAIN_VERIFICATION = 'h79sfqitors4y2n53wa3zb6y5do4mj';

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

// Meta's domain verification codes are 30 lowercase letters and digits;
// leeway either side, letters and digits only — so the code goes straight
// into the tag's content="…" with nothing to escape. Admins may paste the
// whole meta tag, or the DNS form "facebook-domain-verification=…": the
// code is taken out of either.
const DOMAIN_CODE_RE = /^[a-z0-9]{10,64}$/i;
function cleanDomainCode(v) {
  let s = String(v == null ? '' : v).trim();
  const m = /content\s*=\s*["']?([^"'\s>]*)/i.exec(s);
  if (m) s = m[1];
  s = s.replace(/^facebook-domain-verification\s*=\s*/i, '');
  return s.replace(/["'\s]/g, '');
}
function isValidDomainCode(v) {
  return DOMAIN_CODE_RE.test(String(v || ''));
}

function defaults() {
  const events = {};
  for (const k of EVENT_KEYS) events[k] = true;
  return { enabled: true, pixelId: DEFAULT_PIXEL_ID, events, advancedMatching: false, domainVerification: DEFAULT_DOMAIN_VERIFICATION };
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
    // Missing (saved before this setting existed) → Meta's code; '' → none.
    domainVerification: typeof r.domainVerification === 'string'
      ? (isValidDomainCode(cleanDomainCode(r.domainVerification)) ? cleanDomainCode(r.domainVerification) : '')
      : d.domainVerification,
  };
}

const store = createStore({ key: ROW_KEY, label: 'Meta Pixel settings (Admin › Meta Pixel)', normalize });

// Is the pixel to be added to pages?
function isLive(settings) {
  return !!(settings && settings.enabled && isValidPixelId(settings.pixelId));
}

// ── Saving (Admin › Meta Pixel) ──────────────────────────────────────
// Returns { settings } or { error } — the message is shown to the admin.
// A body without domainVerification leaves settings.domainVerification
// undefined: the route then keeps the saved code.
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
  let domainVerification;
  if (b.domainVerification !== undefined && b.domainVerification !== null) {
    domainVerification = cleanDomainCode(b.domainVerification);
    if (domainVerification && !isValidDomainCode(domainVerification)) {
      return { error: 'That doesn’t look like a domain verification code. Paste the meta-tag Meta gives you under Domains in Business settings, or just the code inside content="…".' };
    }
  }
  const events = {};
  for (const k of EVENT_KEYS) events[k] = !(b.events && b.events[k] === false);
  return { settings: { enabled, pixelId, events, advancedMatching: b.advancedMatching === true, domainVerification } };
}

// The home page's verification code. Settings out of reach (database
// down, nothing read yet) → Meta's code, so a check by Meta at that moment
// still finds it.
function domainVerificationFor(settings) {
  return settings ? settings.domainVerification : DEFAULT_DOMAIN_VERIFICATION;
}

// Meta's tag, exactly as Meta gives it.
function domainVerificationTag(code) {
  return `
<!-- Meta domain verification (managed in Admin › Meta Pixel) -->
<meta name="facebook-domain-verification" content="${code}" />
`;
}

// ── Advanced matching ────────────────────────────────────────────────
// For a signed-in customer the pixel's init call carries their email,
// phone and customer number — normalised the way Meta asks (lowercase
// email, phone digits with country code) and SHA-256 hashed here, so the
// readable values never appear in the page or reach Meta. Looked up once
// every few minutes per customer, not on every page.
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

// The hashed details for this request's signed-in customer, or null
// (matching off, signed out, or the lookup failed).
async function userDataFor(req, settings) {
  if (!settings || !settings.advancedMatching) return null;
  const n = Number(req && req.session ? req.session.customerId : null);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  try { return await matchingDataFor(n); } catch (_) { return null; }
}

// What utils/tracking.js and the policy pages need (window.__oncdTags.meta).
function clientConfig(settings) {
  return { id: settings.pixelId, events: settings.events, matching: !!settings.advancedMatching };
}

// Meta's base code, unchanged apart from the ID (and the hashed details
// when advanced matching applies) — and wrapped so a page Chrome loads
// ahead of a click (lib/pages.js) starts the pixel, and sends its PageView,
// only when the page is actually shown. Shown normally, it runs at once.
function headCode(settings, userData) {
  const id = settings.pixelId;
  const init = userData ? `fbq('init', '${id}', ${scriptJson(userData)});` : `fbq('init', '${id}');`;
  return `
<!-- Meta Pixel Code (managed in Admin › Meta Pixel) -->
<script>
(function(start){if(document.prerendering){document.addEventListener('prerenderingchange',start,{once:true});}else{start();}})(function(){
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
});
</script>
<noscript><img height="1" width="1" style="display:none" alt="" src="https://www.facebook.com/tr?id=${id}&amp;ev=PageView&amp;noscript=1"/></noscript>
<!-- End Meta Pixel Code -->
`;
}

module.exports = {
  ROW_KEY,
  DEFAULT_PIXEL_ID,
  DEFAULT_DOMAIN_VERIFICATION,
  EVENTS,
  getState: store.getState,
  getSettings: store.getSettings,
  save: store.save,
  validate,
  isValidPixelId,
  isValidDomainCode,
  isLive,
  domainVerificationFor,
  domainVerificationTag,
  userDataFor,
  clientConfig,
  headCode,
};
