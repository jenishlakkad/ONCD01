// Google Tag Manager — the settings behind Admin › Google Tag Manager and
// the container code storefront pages get at the top of their <head>
// (added by lib/siteTags.js; admin pages never get it).
//
// Settings: reserved seo_pages row '_gtm' (lib/tagSettingsStore.js). Until
// someone saves Admin › Google Tag Manager there is no row: the container
// from Google's setup instructions (DEFAULT_CONTAINER_ID) is on.
//
// The site's own events reach GTM through the dataLayer, pushed by
// utils/tracking.js as Google Analytics 4 recommended events — the admin
// page lists them from EVENTS below so whoever sets up GTM knows the names.

const { createStore } = require('./tagSettingsStore');

const ROW_KEY = '_gtm';
const DEFAULT_CONTAINER_ID = 'GTM-MBH4FFC5';

const EVENTS = [
  { name: 'view_item', when: 'A diamond, jewelry or gemstone page is opened.', data: 'ecommerce.items (item_id = SKU, item_name, item_category); value and currency when the visitor can see the price' },
  { name: 'search', when: 'A visitor searches the Diamonds, Jewelry, Gemstones or Exclusive Collection list (once they stop typing).', data: 'search_term, search_area' },
  { name: 'add_to_cart', when: 'A product is added to the inquiry cart.', data: 'ecommerce.items (with quantity); value and currency when the price is visible' },
  { name: 'add_to_wishlist', when: 'A signed-in customer saves a product (the heart).', data: 'ecommerce.items' },
  { name: 'generate_lead', when: 'An inquiry is sent by WhatsApp, email or LINE — the one to use for Google Ads conversions.', data: 'inquiry_channel, item_ids, items_count' },
  { name: 'contact', when: 'A Contact-page message is sent, or a visitor taps your WhatsApp, phone, email, LINE or Skype link.', data: 'contact_method (contact_form, whatsapp, phone, email, line, skype)' },
  { name: 'sign_up', when: 'A new customer confirms their email address.', data: 'method = email' },
];

// "GTM-" and 4–12 letters/digits (Google's IDs are currently 7–8). Only
// those characters, so the ID can go straight into the page with nothing to
// escape.
const CONTAINER_ID_RE = /^GTM-[A-Z0-9]{4,12}$/;
function cleanContainerId(v) {
  return String(v == null ? '' : v).replace(/\s+/g, '').toUpperCase();
}
function isValidContainerId(v) {
  return CONTAINER_ID_RE.test(String(v || ''));
}

function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    containerId: typeof r.containerId === 'string' ? cleanContainerId(r.containerId) : DEFAULT_CONTAINER_ID,
  };
}

const store = createStore({ key: ROW_KEY, label: 'Google Tag Manager settings (Admin › Google Tag Manager)', normalize });

function isLive(settings) {
  return !!(settings && settings.enabled && isValidContainerId(settings.containerId));
}

// Returns { settings } or { error } — the message is shown to the admin.
function validate(body) {
  const b = body && typeof body === 'object' ? body : {};
  const containerId = cleanContainerId(b.containerId);
  const enabled = b.enabled === true;
  if (containerId && !isValidContainerId(containerId)) {
    return { error: 'That doesn’t look like a container ID. It starts with “GTM-”, like GTM-MBH4FFC5 — copy it from the top of your container in Google Tag Manager.' };
  }
  if (enabled && !containerId) {
    return { error: 'Enter your container ID (it starts with “GTM-”) to switch Google Tag Manager on.' };
  }
  return { settings: { enabled, containerId } };
}

// Google's container code, as Tag Manager gives it, with the ID — with one
// difference: a page Chrome loads ahead of a click (lib/pages.js) starts
// the container only when it is actually shown, so a link the shopper only
// pointed at is never a page view. Shown normally, it runs at once, exactly
// as Google's version does (the same gtm.js, added the way Google's classic
// snippet adds it).
function headCode(settings) {
  const id = settings.containerId;
  return `
<!-- Google Tag Manager (managed in Admin › Google Tag Manager) -->
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  (function(start){if(document.prerendering){document.addEventListener('prerenderingchange',start,{once:true});}else{start();}})(function(){
    gtag('js', new Date());
    var j=document.createElement('script');j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id=${id}';
    var f=document.getElementsByTagName('script')[0];f.parentNode.insertBefore(j,f);
  });
</script>
<!-- End Google Tag Manager -->
`;
}

module.exports = {
  ROW_KEY,
  DEFAULT_CONTAINER_ID,
  EVENTS,
  getState: store.getState,
  getSettings: store.getSettings,
  save: store.save,
  validate,
  isValidContainerId,
  isLive,
  headCode,
};
