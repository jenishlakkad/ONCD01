// Admin › Product Order: the order the Diamonds, Jewelry and Gemstones pages
// list products in. The rules and the ordering itself live in
// utils/catalogOrder.js, shared with the admin page's live preview.
//
// Stored as JSON in the reserved seo_pages row '_catalog_order' (see
// lib/tagSettingsStore.js) — no schema change. With nothing saved every
// catalog is "newest first", exactly as before this feature.

const engine = require('../../utils/catalogOrder');
const { createStore } = require('./tagSettingsStore');

const store = createStore({ key: '_catalog_order', label: 'Product Order', normalize: engine.normalize });

const TYPE_LABEL = { diamond: 'Diamonds', jewelry: 'Jewelry', gemstone: 'Gemstones' };
const MODE_LABEL = { newest: 'Newest first', mix: 'Mixed variety', shuffle: 'Shuffled daily' };

// The settings an admin sent, tidied, or an error for the page to show.
function validate(body) {
  const src = body && typeof body === 'object' && body.catalogs && typeof body.catalogs === 'object' ? body.catalogs : null;
  if (!src) return { error: 'Nothing to save — the product order settings are missing.' };
  for (const t of engine.TYPES) {
    const c = src[t];
    if (c === undefined) continue;
    if (!c || typeof c !== 'object') return { error: `The ${TYPE_LABEL[t]} settings aren’t valid.` };
    if (c.mode !== undefined && !engine.MODES.includes(c.mode)) return { error: `Choose how ${TYPE_LABEL[t]} are ordered.` };
    for (const [k, max, what] of [['pinned', engine.LIMITS.pinned, 'pinned pieces'], ['buried', engine.LIMITS.buried, 'pieces moved to the end']]) {
      if (c[k] !== undefined && !Array.isArray(c[k])) return { error: `The ${TYPE_LABEL[t]} ${what} aren’t valid.` };
      if (Array.isArray(c[k]) && c[k].length > max) return { error: `${TYPE_LABEL[t]}: at most ${max} ${what}.` };
    }
    for (const [k, where] of [['first', 'Show first'], ['last', 'Show last']]) {
      if (c[k] === undefined) continue;
      if (!Array.isArray(c[k])) return { error: `The ${TYPE_LABEL[t]} “${where}” groups aren’t valid.` };
      if (c[k].length > engine.LIMITS.rules) return { error: `${TYPE_LABEL[t]}: at most ${engine.LIMITS.rules} “${where}” groups.` };
      for (let i = 0; i < c[k].length; i++) {
        if (!engine.cleanRule(t, c[k][i])) return { error: `${TYPE_LABEL[t]} › ${where}, group ${i + 1}: fill in what to match.`, type: t, list: k, index: i };
      }
    }
  }
  // Catalogs the page didn't send keep what's saved (merged by the route).
  return { settings: src };
}

// One short line per catalog that changed, for the audit log.
function describeChanges(before, after) {
  const out = [];
  for (const t of engine.TYPES) {
    const a = before.catalogs[t], b = after.catalogs[t];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const bits = [MODE_LABEL[b.mode] + (b.mode === 'mix' ? ` by ${(engine.FIELDS[b.mixBy] || {}).label || b.mixBy}${b.rotate ? ', refreshed daily' : ''}` : '')];
    if (b.pinned.length) bits.push(`${b.pinned.length} pinned`);
    if (b.first.length) bits.push(`first: ${b.first.map(engine.describeRule).join(', ')}`);
    if (b.last.length) bits.push(`last: ${b.last.map(engine.describeRule).join(', ')}`);
    if (b.buried.length) bits.push(`${b.buried.length} moved to the end`);
    out.push(`${TYPE_LABEL[t]} — ${bits.join('; ')}`);
  }
  return out;
}

// Orders one catalog's public products (already serialized) for the
// storefront. Returns { data, curated } — `curated` is false when the
// catalog is plain "newest first", so the page labels its sort that way.
async function orderCatalog(type, data) {
  if (!engine.TYPES.includes(type)) return { data, curated: false };
  let catalog;
  try {
    catalog = (await store.getSettings()).catalogs[type];
  } catch (_) {
    // The settings can't be read (database hiccup, nothing cached): the
    // catalog still shows, newest first.
    return { data, curated: false };
  }
  if (engine.isPlain(catalog)) return { data, curated: false };
  return { data: engine.order(data, catalog, { type, day: engine.daySeed() }), curated: true };
}

module.exports = {
  engine,
  TYPE_LABEL,
  getState: store.getState,
  getSettings: store.getSettings,
  save: store.save,
  validate,
  describeChanges,
  orderCatalog,
};
