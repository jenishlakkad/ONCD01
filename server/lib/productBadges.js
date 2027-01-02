// Product badges — the small ribbon on a product's photo ("Best Seller",
// "New Arrival"…) and the matching pill on its page. Managed in
// Admin › Products › Badges (routes/adminProductBadgesPostgres.js).
//
// Two kinds, and a product shows at most ONE of them:
//  • chosen: the admin picks one per product from a fixed list (CHOSEN);
//    products.badge holds its key;
//  • automatic: "New Arrival" (added within the last N days) and
//    "<Lab> Certified" (has a certificate), each switched on or off here.
// A chosen badge wins; otherwise the first automatic one that applies.
// products.badge = 'none' keeps a product free of any badge, automatic
// ones included.
//
// The sale ribbon is NOT one of these (lib/offers.js): it shows whenever a
// product is on offer, even with every badge switched off, and sits above
// the badge on the card.
//
// The settings are JSON in a reserved seo_pages row (lib/tagSettingsStore.js
// — no table of their own needed). The per-product choice needs one column:
// BADGES_MIGRATION_SQL, run by the site owner in Supabase. Until then the
// automatic badges still work, and choosing one is refused with the SQL.

const db = require('../db/postgres');
const { createStore } = require('./tagSettingsStore');

const BADGES_MIGRATION_SQL = `-- ONCD product badges: the badge the admin picks for each product.
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS badge text;
`;

// The order here is the order of the admin's dropdown. `icon` names a small
// line icon drawn by the storefront stylesheet (.fb-<icon>).
const CHOSEN = [
  { key: 'best_seller', label: 'Best Seller', icon: 'star', hint: 'Your most wanted pieces' },
  { key: 'trending', label: 'Trending', icon: 'trend', hint: 'Getting a lot of interest right now' },
  { key: 'rare_find', label: 'Rare Find', icon: 'gem', hint: 'Unusual stones, colours or sizes' },
  { key: 'one_of_a_kind', label: 'One of a Kind', icon: 'spark', hint: 'Only one exists' },
  { key: 'limited_edition', label: 'Limited Edition', icon: 'hourglass', hint: 'Small run, will not be remade' },
  { key: 'ready_to_ship', label: 'Ready to Ship', icon: 'truck', hint: 'In stock, ships quickly' },
  { key: 'handcrafted', label: 'Handcrafted', icon: 'craft', hint: 'Made by hand' },
  { key: 'perfect_gift', label: 'Perfect Gift', icon: 'gift', hint: 'A great present' },
];
const CHOSEN_BY_KEY = Object.fromEntries(CHOSEN.map((b) => [b.key, b]));
const NONE = 'none';
const AUTO = [
  { key: 'new_arrival', label: 'New Arrival', icon: 'new' },
  { key: 'certified', label: 'Certified', icon: 'shield' },
];
const AUTO_BY_KEY = Object.fromEntries(AUTO.map((b) => [b.key, b]));

const DAY_MS = 86400000;
const DAYS_MIN = 1;
const DAYS_MAX = 180;
const DEFAULTS = Object.freeze({ enabled: true, newArrival: true, newArrivalDays: 14, certified: false });

function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const bool = (v, d) => (typeof v === 'boolean' ? v : d);
  const days = Math.round(Number(r.newArrivalDays));
  return {
    enabled: bool(r.enabled, DEFAULTS.enabled),
    newArrival: bool(r.newArrival, DEFAULTS.newArrival),
    newArrivalDays: Number.isFinite(days) ? Math.min(DAYS_MAX, Math.max(DAYS_MIN, days)) : DEFAULTS.newArrivalDays,
    certified: bool(r.certified, DEFAULTS.certified),
  };
}

const store = createStore({ key: '_product_badges', label: 'Product badges (Admin › Products › Badges)', normalize });

// The settings for a storefront response. Never throws: if the database
// can't be reached and nothing was read yet, no badges rather than an error.
async function badgeSettings() {
  try { return await store.getSettings(); } catch (_) { return null; }
}

// "GIA" → "GIA Certified"; anything that isn't a short lab code (a long
// name, odd characters) → plain "Certified".
function certifiedLabel(authority) {
  const lab = String(authority || '').trim();
  return /^[A-Za-z0-9&.\- ]{2,10}$/.test(lab) ? `${lab.toUpperCase()} Certified` : 'Certified';
}

// The badge a RAW products row shows right now: { key, label, icon } or null.
function resolveBadge(row, settings, now) {
  if (!row || !settings || !settings.enabled) return null;
  const chosen = row.badge == null ? '' : String(row.badge);
  if (chosen === NONE) return null;
  const pick = CHOSEN_BY_KEY[chosen];
  if (pick) return { key: pick.key, label: pick.label, icon: pick.icon };
  const at = now instanceof Date ? now.getTime() : Date.now();
  if (settings.newArrival && row.created_at) {
    const created = new Date(row.created_at).getTime();
    if (Number.isFinite(created) && at - created < settings.newArrivalDays * DAY_MS) {
      const b = AUTO_BY_KEY.new_arrival;
      return { key: b.key, label: b.label, icon: b.icon };
    }
  }
  if (settings.certified && row.certificate_authority && String(row.certificate_authority).trim()) {
    const b = AUTO_BY_KEY.certified;
    return { key: b.key, label: certifiedLabel(row.certificate_authority), icon: b.icon };
  }
  return null;
}

// What the admin may store in products.badge: '' / null (automatic), a
// CHOSEN key or 'none'. Returns the value to store, or undefined if invalid.
function cleanChoice(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (s === NONE || CHOSEN_BY_KEY[s]) return s;
  return undefined;
}
function choiceLabel(v) {
  if (!v) return 'Automatic';
  if (v === NONE) return 'No badge';
  return CHOSEN_BY_KEY[v] ? CHOSEN_BY_KEY[v].label : v;
}

// ── Schema detection (same approach as lib/exclusive.js) ────────────────
// to_regclass honours a session's TEMP shadow tables (the test harness).
const SCHEMA_RECHECK_MS = 60 * 1000;
let schemaCache = null;
let schemaCheckedAt = 0;
async function getBadgeSchema() {
  if (schemaCache && schemaCache.ready) return schemaCache;
  if (schemaCache && Date.now() - schemaCheckedAt < SCHEMA_RECHECK_MS) return schemaCache;
  const row = await db.get(
    `SELECT COUNT(*) AS n FROM pg_attribute WHERE attrelid = to_regclass('products')
       AND attname = 'badge' AND NOT attisdropped`
  );
  schemaCache = { ready: Number(row.n) === 1 };
  schemaCheckedAt = Date.now();
  return schemaCache;
}
function resetBadgeSchemaCache() { schemaCache = null; schemaCheckedAt = 0; }

// The list the admin screens and the storefront share (labels + icons).
function catalog() {
  return {
    chosen: CHOSEN.map((b) => ({ ...b })),
    auto: AUTO.map((b) => ({ ...b })),
    none: NONE,
    daysMin: DAYS_MIN,
    daysMax: DAYS_MAX,
  };
}

module.exports = {
  BADGES_MIGRATION_SQL,
  CHOSEN,
  NONE,
  DEFAULTS,
  store,
  normalize,
  badgeSettings,
  resolveBadge,
  certifiedLabel,
  cleanChoice,
  choiceLabel,
  getBadgeSchema,
  resetBadgeSchemaCache,
  catalog,
};
