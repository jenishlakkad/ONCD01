// Shared Inquiry Cart store for the storefront pages.
//
// Guests: the cart lives in this browser (localStorage) only.
// Signed-in customers: the cart belongs to the ACCOUNT (server, see
// server/routes/cartPostgres.js) — the same on every device and browser
// they sign in on. localStorage then holds a copy of it, so pages can read
// the cart instantly (getCart() stays synchronous) and it paints before the
// server answers. Each change is applied to that copy at once and sent to
// the server as a single step (add / set quantity / remove / clear), and
// the server's answer — the full current cart — replaces the copy.
//
// - Signing in merges the guest cart of this browser into the account.
// - The copy is refreshed from the account on every page load and whenever
//   the tab comes back into view, so a change on the phone shows up here.
// - Signing out (or a session that has ended) forgets the copy, so the next
//   person on this device doesn't see it; it's still in the account.
// Tabs stay in sync through the 'storage' event, and pages re-read the cart
// on 'aurum-cart-change'.

import { inquiryTitle, inquirySpecRows, inquiryPriceLabel } from './inquiryItem.js';
import { refFor, rememberNote, pendingFor } from './inquiryRef.js';
import { readCachedTypeVisibility } from './productTypes.js';
import { trackAddToCart, trackLead } from './tracking.js';
import { lineChatUrl } from './inquiryChannels.js';

const KEY = 'aurum_cart_v1';
const OWNER_KEY = 'aurum_cart_owner'; // account id the copy belongs to (none = guest cart)
const DIRTY_KEY = 'aurum_cart_dirty'; // a change couldn't reach the server yet
const HINT_KEY = 'aurum_session_hint'; // set while signed in (utils/customerAuth.js)

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

function readCart() {
  try {
    const raw = ls.get(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocal(items) {
  ls.set(KEY, JSON.stringify(items));
  try { window.dispatchEvent(new CustomEvent('aurum-cart-change')); } catch {}
}

// ── Account sync ─────────────────────────────────────────────────────────
// Every server call goes through one queue, in order, so answers can't
// overtake each other. An answer is applied only when nothing else is
// waiting behind it — otherwise it would briefly undo changes still on
// their way (the last answer covers them all).
let queue = Promise.resolve();
let pending = 0;
const signedIn = () => ls.get(HINT_KEY) === '1';
const accountId = () => ls.get(OWNER_KEY);

async function call(method, path, body) {
  const res = await fetch('/api/cart' + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, data: json && json.data };
}

function enqueue(task) {
  pending++;
  const run = queue.then(task).catch(() => {}).finally(() => { pending--; });
  queue = run;
  return run;
}

// The server's cart → the local copy. Product details come from the live
// catalog; if a piece is no longer listed, the details this browser saved
// when it was added are kept so the line still reads properly.
function applyServerCart(data) {
  if (!data || !Array.isArray(data.items) || pending > 1) return;
  const local = new Map(readCart().map((i) => [i.sku, i]));
  const items = data.items.map((it) => ({
    sku: it.sku,
    name: it.name || (local.get(it.sku) || {}).name || it.sku,
    priceLabel: it.priceLabel || '',
    qty: Number(it.qty) || 1,
    product: it.product || (local.get(it.sku) || {}).product || null,
  }));
  if (JSON.stringify(items) !== JSON.stringify(readCart())) saveLocal(items);
}

const slim = (items) => items.map((i) => ({ sku: i.sku, name: i.name, priceLabel: i.priceLabel || '', qty: i.qty || 1 }));

// Signed out, or the session has ended: the copy of an account's cart is
// forgotten (a guest's own cart is left alone).
function dropAccountCopy() {
  if (accountId()) { ls.del(OWNER_KEY); ls.del(DIRTY_KEY); saveLocal([]); }
}

let syncQueued = false;
let lastSync = 0;
export function syncCart() {
  if (!signedIn()) { dropAccountCopy(); return Promise.resolve(); }
  if (syncQueued) return queue;
  syncQueued = true;
  lastSync = Date.now();
  return enqueue(async () => {
    syncQueued = false;
    const got = await call('GET', '');
    if (got.status === 401 || got.status === 403) { dropAccountCopy(); return; }
    if (!got.data) return;
    const id = String(got.data.customerId);
    let data = got.data;
    const owner = accountId();
    if (owner !== id) {
      // Just signed in: bring this browser's guest cart into the account.
      // A copy left behind by a DIFFERENT account is never merged into it.
      const guest = owner ? [] : readCart();
      if (guest.length) {
        const merged = await call('POST', '/merge', { items: slim(guest) });
        if (merged.data) data = merged.data;
      }
      ls.set(OWNER_KEY, id);
      ls.del(DIRTY_KEY);
    } else if (ls.get(DIRTY_KEY)) {
      // A change made here didn't reach the server (offline) — send it now.
      const merged = await call('POST', '/merge', { items: slim(readCart()) });
      if (merged.data) { data = merged.data; ls.del(DIRTY_KEY); }
    }
    applyServerCart(data);
  });
}

// One change → the account. Before the account is known on this page (the
// first moments after signing in) there's nothing to send it to yet: the
// change is in the local copy, which the sign-in merge carries over.
function sendChange(method, path, body) {
  if (!signedIn()) return;
  if (!accountId()) { syncCart(); return; }
  enqueue(async () => {
    let got;
    try { got = await call(method, path, body); } catch { ls.set(DIRTY_KEY, '1'); return; }
    if (got.status === 401 || got.status === 403) { dropAccountCopy(); return; }
    if (got.status >= 500) { ls.set(DIRTY_KEY, '1'); return; }
    applyServerCart(got.data);
  });
}

// Signing out: forget this device's copy (the account keeps the cart).
export function forgetLocalCart() {
  ls.del(OWNER_KEY);
  ls.del(DIRTY_KEY);
  saveLocal([]);
}

// What the customer sees and can send: items from a catalog switched off in
// Admin > Product Types are left out (they stay stored, and come back if the
// catalog is switched on again). Items saved without product details have no
// known type and are always shown.
export function getCart() {
  const vis = readCachedTypeVisibility();
  return readCart().filter((i) => !(i.product && i.product.type && vis[i.product.type] === false));
}

// Every page already re-reads the cart on 'aurum-cart-change'; a change in
// which catalogs are on has to trigger the same refresh.
try {
  window.addEventListener('oncd-type-visibility-change', () => {
    try { window.dispatchEvent(new CustomEvent('aurum-cart-change')); } catch {}
  });
} catch {}

// item.product (optional) is the full raw serialized product row (see
// server/lib/serializeProduct.js) - when present it's what buildMessage()
// below uses to render full per-item specs and group items by product type.
// Without it (older stored carts, or callers that don't have it) the
// message falls back to just sku/name/priceLabel.
export function addToCart(item) {
  const items = readCart();
  const existing = items.find(i => i.sku === item.sku);
  if (existing) {
    existing.qty = (existing.qty || 1) + (item.qty || 1);
    if (item.product) existing.product = item.product;
  } else {
    items.push({
      sku: item.sku,
      name: item.name,
      priceLabel: item.priceLabel || '',
      qty: item.qty || 1,
      product: item.product || null,
    });
  }
  saveLocal(items);
  sendChange('POST', '/items', { sku: item.sku, name: item.name, priceLabel: item.priceLabel || '', qty: item.qty || 1, mode: 'add' });
  trackAddToCart({ sku: item.sku, name: item.name, qty: item.qty || 1, product: item.product || null });
  return items;
}

export function removeFromCart(sku) {
  const items = readCart().filter(i => i.sku !== sku);
  saveLocal(items);
  sendChange('DELETE', '/items/' + encodeURIComponent(sku));
  return items;
}

export function clearCart() {
  saveLocal([]);
  sendChange('DELETE', '');
}

// Quantity from the drawer's stepper (jewelry pieces; a loose stone is one
// of a kind and always 1). Clamped to 1..99.
export function setQty(sku, qty) {
  const items = readCart();
  const it = items.find((i) => i.sku === sku);
  if (!it) return items;
  it.qty = Math.max(1, Math.min(99, Math.round(Number(qty) || 1)));
  saveLocal(items);
  sendChange('PATCH', '/items/' + encodeURIComponent(sku), { qty: it.qty });
  return items;
}

// Undo for a removal: puts the exact item back where it was.
export function restoreItem(item, index) {
  if (!item || !item.sku) return readCart();
  const items = readCart().filter((i) => i.sku !== item.sku);
  items.splice(Math.max(0, Math.min(items.length, Number(index) || 0)), 0, item);
  saveLocal(items);
  sendChange('POST', '/items', { sku: item.sku, name: item.name, priceLabel: item.priceLabel || '', qty: item.qty || 1, mode: 'set' });
  return items;
}

// The one Inquiry Cart drawer every storefront page uses
// (utils/cartDrawer.js) — loaded on first use.
export function openCartDrawer() {
  return import('./cartDrawer.js').then((m) => m.openCart()).catch((err) => console.error('[cart] drawer failed to load', err));
}

// *word* is the shared bold convention on WhatsApp and Skype (their compose
// boxes render single-asterisk-wrapped text as bold). LINE and plain-text
// email don't render it, but it still reads fine there as plain emphasis
// markers - matches utils/inquiryItem.js's single-item message format.
function bold(text) {
  return `*${text}*`;
}

const TYPE_LABEL = { diamond: 'DIAMOND', jewelry: 'JEWELRY', gemstone: 'GEMSTONE' };
const TYPE_ORDER = ['diamond', 'jewelry', 'gemstone', 'other'];

// opts: { header, customer, note } - customer is the shape returned by
// GET /api/auth/me (id, full_name, email, mobile, company_name, ...), or
// omitted/null for a guest. Groups items by product type (diamond/jewelry/
// gemstone) so a mixed cart reads as clearly separated inquiries instead of
// one flat list, and mirrors the single-item popup's Product/Customer/
// Message section layout (see utils/inquiryItem.js inquiryMessage()).
export function buildMessage(items, opts) {
  opts = opts || {};
  if (!items || !items.length) return '';
  const header = opts.header || "Hello, I'd like to inquire about the following items:";
  // The reference ties this message to the inquiry stored for the sales
  // desk (see utils/inquiryRef.js); the note is remembered for submitInquiry.
  rememberNote(items, opts.note);
  const lines = [header, '', `Reference: ${bold(refFor(items))}`];

  const groups = new Map();
  for (const it of items) {
    const type = (it.product && it.product.type) || 'other';
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push(it);
  }
  const orderedTypes = [...groups.keys()].sort((a, b) => TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b));

  for (const type of orderedTypes) {
    const groupItems = groups.get(type);
    const label = TYPE_LABEL[type] || 'OTHER';
    lines.push('', bold(`${label} INQUIRY (${groupItems.length} item${groupItems.length > 1 ? 's' : ''})`));
    groupItems.forEach((it, idx) => {
      const p = it.product;
      const title = p ? inquiryTitle(p) : it.name;
      // The label stored when the item was added: it carries the chosen
      // metal's price and any offer quoted at that moment.
      const priceLabel = it.priceLabel || (p ? inquiryPriceLabel(p) : 'Price on request');
      lines.push('', `${idx + 1}. SKU: ${it.sku}`, `   Item: ${bold(title)}`);
      if (p) {
        for (const row of inquirySpecRows(p)) lines.push(`   ${row.label}: ${row.value}`);
      }
      lines.push(`   Qty: ${it.qty}`, `   Price: ${bold(priceLabel)}`);
    });
  }

  if (opts.customer && opts.customer.id) {
    const c = opts.customer;
    lines.push('', bold('CUSTOMER DETAILS'), `Customer ID: ${c.customer_code || c.id}`, `Name: ${bold(c.full_name || '')}`, `Email: ${c.email || ''}`);
    if (c.mobile) lines.push(`Phone: ${c.mobile}`);
    if (c.company_name) lines.push(`Company: ${c.company_name}`);
  }

  if (opts.note && opts.note.trim()) {
    lines.push('', bold('MESSAGE'), opts.note.trim());
  }

  return lines.join('\n');
}

// LINE chat links live with the other channel rules (utils/inquiryChannels.js).
export { lineChatUrl };

// contacts matches the shape returned by GET /api/settings/public:
// { whatsapp, inquiryEmail, supportEmail, lineId, skypeId, channels, ... }
export function channelLink(channel, message, contacts) {
  const text = message || '';
  const c = contacts || {};
  // A channel this visitor may not use (Admin › Settings › Inquiry
  // Channels) gets no link — e.g. Email for approved accounts only must not
  // fall back to the public support address.
  if (Array.isArray(c.channels) && channel !== 'skype') {
    const ch = c.channels.find((x) => x && x.key === channel);
    if (!ch || ch.open !== true) return '#';
  }
  // Not set up in Admin > Settings: no link rather than a made-up contact.
  const contact = { whatsapp: c.whatsapp, email: c.inquiryEmail || c.supportEmail, line: c.lineId, skype: c.skypeId }[channel];
  if (!contact || !String(contact).trim()) return '#';
  switch (channel) {
    case 'whatsapp':
      return 'https://wa.me/' + (c.whatsapp || '').replace(/[^\d]/g, '') + '?text=' + encodeURIComponent(text);
    case 'email':
      return (
        'mailto:' + (c.inquiryEmail || c.supportEmail || '') + '?subject=' +
        encodeURIComponent('Product Inquiry') +
        '&body=' +
        encodeURIComponent(text)
      );
    // Unlike wa.me/mailto, LINE's own add-friend/open-chat link
    // (https://line.me/R/ti/p/{id} — same pattern already used correctly
    // in Contact.dc.html) has no official query param to prefill message
    // text, so `text` is intentionally unused here; this just opens a
    // chat with the configured account directly instead of LINE's generic
    // "share to any contact" sheet (line.me/R/msg/text/), which never
    // routed to the business's own LINE ID at all — the customer would
    // have to already have that ID as a friend and pick it manually, so
    // in practice the inquiry never reached the configured LINE account.
    case 'line':
      return lineChatUrl(c.lineId) || '#';
    case 'skype':
      return 'skype:' + (c.skypeId || '') + '?chat&text=' + encodeURIComponent(text);
    default:
      return '#';
  }
}

// Fire-and-forget: records the inquiry server-side so admin can see it,
// without blocking the WhatsApp/Email/LINE/Skype deep link the button also opens.
// Sends the same reference that's printed in the message, plus the note the
// customer typed, so the stored inquiry matches what the desk receives.
// Fires 'oncd-inquiry-sent' with {id, ref} once it's stored.
export function submitInquiry(items, channel) {
  if (!items || !items.length) return;
  // Counted the moment it's sent: the same tap opens WhatsApp/email/LINE,
  // which may leave the page before the server answers.
  trackLead(items, channel);
  const { ref, note } = pendingFor(items);
  try {
    fetch('/api/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      keepalive: true,
      body: JSON.stringify({
        items: items.map((i) => ({ sku: i.sku, name: i.name, qty: i.qty, priceLabel: i.priceLabel })),
        channel, ref, note,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json && json.data) {
          try { window.dispatchEvent(new CustomEvent('oncd-inquiry-sent', { detail: json.data })); } catch {}
        }
      })
      .catch((err) => console.error('[cart] failed to record inquiry', err));
  } catch (err) {
    console.error('[cart] failed to record inquiry', err);
  }
}

// Every page that loads this module gets the same entry points into the
// drawer: a "...?cart=open" address (old bookmarks, e-mails), and any link
// to "...?cart=open" on the page (e.g. Dashboard's "Review & send inquiry")
// opens the drawer right where the customer is instead of navigating away.
try {
  const params = new URLSearchParams(window.location.search);
  if (params.get('cart') === 'open') {
    params.delete('cart');
    const qs = params.toString();
    try { history.replaceState(history.state, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash); } catch {}
    setTimeout(openCartDrawer, 0);
  }
  if (!window.__oncdCartLinks) {
    window.__oncdCartLinks = true;
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest && e.target.closest('a[href*="cart=open"]');
      if (!a) return;
      e.preventDefault();
      openCartDrawer();
    });
  }
} catch {}

// Keep this page's copy in step with the account: now, whenever the tab
// comes back into view (at most every 10 s), and when the page is restored
// from the back/forward cache.
try {
  syncCart();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastSync > 10000) syncCart();
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) syncCart(); });
} catch {}
