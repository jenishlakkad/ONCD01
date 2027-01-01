// The storefront's marketing events, sent to whichever tags are switched on
// in the admin panel:
//
//  • Meta Pixel (Admin › Meta Pixel) — as Meta standard events
//    (fbq('track', 'ViewContent', …)); each can be switched off there.
//  • Google Tag Manager (Admin › Google Tag Manager) — pushed to the
//    dataLayer as Google Analytics 4 recommended events (view_item,
//    add_to_cart, generate_lead, …), so tags set up in GTM can fire on them.
//    The admin page lists every event name and its data.
//
// The server adds the tags and window.__oncdTags = { meta, gtm } to every
// storefront page (server/lib/siteTags.js). With both off every function
// here quietly does nothing — callers never need to check.
//
// Prices are sent only when the visitor can see them on the page (the
// server already hides them otherwise), in US dollars like the site.

import { inquiryTitle } from './inquiryItem.js';

const CURRENCY = 'USD';
const TYPE_LABEL = { diamond: 'Diamonds', jewelry: 'Jewelry', gemstone: 'Gemstones' };
const CHANNEL_LABEL = { whatsapp: 'WhatsApp', email: 'Email', line: 'LINE', skype: 'Skype' };

function tags() {
  return (typeof window !== 'undefined' && window.__oncdTags) || null;
}

// A page Chrome loads ahead of a click (server/lib/pages.js) may never be
// shown: its events wait until it is (the tags themselves start then too).
function whenShown(fn) {
  if (typeof document !== 'undefined' && document.prerendering) document.addEventListener('prerenderingchange', () => fn(), { once: true });
  else fn();
}

export function isOn() {
  const t = tags();
  return !!(t && (t.meta || t.gtm));
}

function toMeta(event, params) {
  whenShown(() => {
    const t = tags();
    const m = t && t.meta;
    if (!m || typeof window.fbq !== 'function' || (m.events && m.events[event] === false)) return;
    try { window.fbq('track', event, params || {}); } catch {}
  });
}

function toGtm(event, data) {
  whenShown(() => {
    const t = tags();
    if (!t || !t.gtm) return;
    try {
      const dl = (window.dataLayer = window.dataLayer || []);
      // Google's advice: clear the previous ecommerce object first, so one
      // event's items never leak into the next.
      if (data && data.ecommerce) dl.push({ ecommerce: null });
      dl.push({ event, ...(data || {}) });
    } catch {}
  });
}

// The price the visitor sees: the offer price while one applies, else the
// total. Per-carat-only prices aren't a basket value, so they're left out.
function priceOf(p) {
  if (!p || !p.priceVisible) return null;
  const sale = p.offer && p.offer.salePrice != null ? Number(p.offer.salePrice) : null;
  const base = p.totalPrice != null ? Number(p.totalPrice) : null;
  const v = sale != null && Number.isFinite(sale) ? sale : base;
  return Number.isFinite(v) && v > 0 ? v : null;
}

const money = (v) => Math.round(v * 100) / 100;

function withValue(params, value) {
  if (value != null && Number.isFinite(value) && value > 0) {
    params.value = money(value);
    params.currency = CURRENCY;
  }
  return params;
}

// The same name the inquiry message uses ("0.24ct Oval Diamond", …).
function productName(p) {
  return (p && inquiryTitle(p)) || undefined;
}

// GA4 item / ecommerce objects.
function gaItem({ sku, name, category, price, qty }) {
  const it = { item_id: sku };
  if (name) it.item_name = name;
  if (category) it.item_category = category;
  if (price != null) it.price = money(price);
  if (qty != null) it.quantity = qty;
  return it;
}
function gaEcommerce(items, value) {
  const e = { items };
  if (value != null && Number.isFinite(value) && value > 0) {
    e.currency = CURRENCY;
    e.value = money(value);
  }
  return e;
}

// ── Product viewed ───────────────────────────────────────────────────
const viewed = new Set();
export function trackViewContent(p) {
  if (!p || !p.sku || viewed.has(p.sku)) return;
  viewed.add(p.sku);
  const name = productName(p);
  const category = TYPE_LABEL[p.type];
  const price = priceOf(p);
  toMeta('ViewContent', withValue({ content_ids: [p.sku], content_type: 'product', content_name: name, content_category: category }, price));
  toGtm('view_item', { ecommerce: gaEcommerce([gaItem({ sku: p.sku, name, category, price, qty: 1 })], price) });
}

// ── Added to inquiry cart ── item: what utils/cart.js addToCart stores.
export function trackAddToCart(item) {
  if (!item || !item.sku) return;
  const p = item.product || null;
  const qty = Math.max(1, Number(item.qty) || 1);
  const price = priceOf(p);
  const name = item.name || productName(p);
  const category = p ? TYPE_LABEL[p.type] : undefined;
  const total = price != null ? price * qty : null;
  toMeta('AddToCart', withValue({
    content_ids: [item.sku], content_type: 'product', content_name: name, content_category: category,
    contents: [{ id: item.sku, quantity: qty }],
  }, total));
  toGtm('add_to_cart', { ecommerce: gaEcommerce([gaItem({ sku: item.sku, name, category, price, qty })], total) });
}

// ── Saved for later (the heart) ──────────────────────────────────────
export function trackAddToWishlist(item) {
  if (!item || !item.sku) return;
  const category = TYPE_LABEL[item.productType] || undefined;
  toMeta('AddToWishlist', { content_ids: [item.sku], content_type: 'product', content_name: item.name || undefined, content_category: category });
  toGtm('add_to_wishlist', { ecommerce: gaEcommerce([gaItem({ sku: item.sku, name: item.name, category })], null) });
}

// ── Inquiry sent ── items: [{ sku, qty }], channel: whatsapp|email|line|skype
export function trackLead(items, channel) {
  const list = (items || []).filter((i) => i && i.sku);
  if (!list.length) return;
  // The same tap opens WhatsApp/email/LINE: tell the page's contact-link
  // listener (server/lib/siteTags.js) this was an inquiry, not a contact.
  const t = tags();
  if (t) t.lastLeadAt = Date.now();
  const qty = (i) => Math.max(1, Number(i.qty) || 1);
  const count = list.reduce((n, i) => n + qty(i), 0);
  toMeta('Lead', {
    content_name: 'Product inquiry', content_category: CHANNEL_LABEL[channel] || channel || undefined,
    content_ids: list.map((i) => i.sku), content_type: 'product',
    contents: list.map((i) => ({ id: i.sku, quantity: qty(i) })), num_items: count,
  });
  toGtm('generate_lead', { inquiry_channel: channel || 'unknown', item_ids: list.map((i) => i.sku), items_count: count });
}

// ── Contact-page message ─────────────────────────────────────────────
export function trackContactForm() {
  toMeta('Contact', { content_name: 'Contact form' });
  toGtm('contact', { contact_method: 'contact_form' });
}

// ── Account created (email confirmed) ────────────────────────────────
export function trackRegistration() {
  toMeta('CompleteRegistration', { content_name: 'Customer account' });
  toGtm('sign_up', { method: 'email' });
}

// ── Search ── called on every keystroke; sends once the visitor stops
// typing (1.5 s), only for 2+ characters, and never the same text twice
// in a row.
let searchTimer = null;
let lastSearch = '';
export function searchTyped(query, where) {
  clearTimeout(searchTimer);
  const q = String(query || '').trim();
  if (q.length < 2) return;
  searchTimer = setTimeout(() => {
    if (q.toLowerCase() === lastSearch) return;
    lastSearch = q.toLowerCase();
    toMeta('Search', { search_string: q, content_category: where || undefined });
    toGtm('search', { search_term: q, search_area: where || undefined });
  }, 1500);
}
