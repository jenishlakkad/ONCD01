// Meta Pixel events for the storefront.
//
// The pixel itself (fbq, and the PageView on every page) is added to each
// storefront page's <head> by the server (server/lib/metaPixel.js), with
// the admin's settings as window.__oncdPixel = { id, events, matching }.
// While the pixel is switched off in Admin › Meta Pixel neither exists and
// every function here quietly does nothing — callers never need to check.
//
// Prices are sent only when the visitor can see them on the page (the
// server already hides them otherwise), in US dollars like the site.

import { inquiryTitle } from './inquiryItem.js';

const CURRENCY = 'USD';
const TYPE_LABEL = { diamond: 'Diamonds', jewelry: 'Jewelry', gemstone: 'Gemstones' };

function config() {
  const c = typeof window !== 'undefined' ? window.__oncdPixel : null;
  return c && typeof window.fbq === 'function' ? c : null;
}

export function isOn() {
  return !!config();
}

// Sends one standard event, unless the admin switched that event off.
export function track(event, params) {
  const c = config();
  if (!c || (c.events && c.events[event] === false)) return false;
  try {
    window.fbq('track', event, params || {});
    return true;
  } catch {
    return false;
  }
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

function withValue(params, value) {
  if (value != null && Number.isFinite(value) && value > 0) {
    params.value = Math.round(value * 100) / 100;
    params.currency = CURRENCY;
  }
  return params;
}

// The same name the inquiry message uses ("0.24ct Oval Diamond", …).
function productName(p) {
  return (p && inquiryTitle(p)) || undefined;
}

// ── Product viewed ───────────────────────────────────────────────────
const viewed = new Set();
export function trackViewContent(p) {
  if (!p || !p.sku || viewed.has(p.sku)) return;
  viewed.add(p.sku);
  track('ViewContent', withValue({
    content_ids: [p.sku],
    content_type: 'product',
    content_name: productName(p),
    content_category: TYPE_LABEL[p.type],
  }, priceOf(p)));
}

// ── Added to inquiry cart ── item: what utils/cart.js addToCart stores.
export function trackAddToCart(item) {
  if (!item || !item.sku) return;
  const p = item.product || null;
  const qty = Math.max(1, Number(item.qty) || 1);
  const price = priceOf(p);
  track('AddToCart', withValue({
    content_ids: [item.sku],
    content_type: 'product',
    content_name: item.name || productName(p),
    content_category: p ? TYPE_LABEL[p.type] : undefined,
    contents: [{ id: item.sku, quantity: qty }],
  }, price != null ? price * qty : null));
}

// ── Saved for later (the heart) ──────────────────────────────────────
export function trackAddToWishlist(item) {
  if (!item || !item.sku) return;
  track('AddToWishlist', {
    content_ids: [item.sku],
    content_type: 'product',
    content_name: item.name || undefined,
    content_category: TYPE_LABEL[item.productType] || undefined,
  });
}

// ── Inquiry sent ── items: [{ sku, qty }], channel: whatsapp|email|line|skype
const CHANNEL_LABEL = { whatsapp: 'WhatsApp', email: 'Email', line: 'LINE', skype: 'Skype' };
export function trackLead(items, channel) {
  const list = (items || []).filter((i) => i && i.sku);
  if (!list.length) return;
  const c = config();
  // The same tap opens WhatsApp/email/LINE: tell the page's "Contact"
  // listener (in the server's snippet) this was an inquiry, not a contact.
  if (c) c.lastLeadAt = Date.now();
  track('Lead', {
    content_name: 'Product inquiry',
    content_category: CHANNEL_LABEL[channel] || channel || undefined,
    content_ids: list.map((i) => i.sku),
    content_type: 'product',
    contents: list.map((i) => ({ id: i.sku, quantity: Math.max(1, Number(i.qty) || 1) })),
    num_items: list.reduce((n, i) => n + Math.max(1, Number(i.qty) || 1), 0),
  });
}

// ── Contact-page message ─────────────────────────────────────────────
export function trackContactForm() {
  track('Contact', { content_name: 'Contact form' });
}

// ── Account created (email confirmed) ────────────────────────────────
export function trackRegistration() {
  track('CompleteRegistration', { content_name: 'Customer account' });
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
    track('Search', { search_string: q, content_category: where || undefined });
  }, 1500);
}
