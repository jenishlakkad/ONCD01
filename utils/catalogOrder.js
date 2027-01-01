// The order products are shown in on the Diamonds, Jewelry and Gemstones
// pages — set in Admin › Product Order.
//
// ONE implementation, used in two places so they can never disagree:
//  - the server (server/lib/catalogOrder.js) orders GET /api/products with it;
//  - the admin page runs the very same code for its live preview.
// In Node it's a CommonJS module; in the browser `import('./utils/catalogOrder.js')`
// runs it and it sets window.oncdCatalogOrder.
//
// A catalog's settings:
//   mode     'newest'  — newest first (how the site always worked);
//            'mix'     — every page gets a fair mix: products are grouped by
//                        `mixBy` (e.g. color family) and each group is spread
//                        evenly through the whole list;
//            'shuffle' — a random order that changes once a day (Hong Kong time).
//   mixBy    what 'mix' groups by (a MIX_FIELDS key for the catalog).
//   rotate   'mix' only: refresh the mix every day instead of newest-first
//            inside each group.
//   pinned   SKUs shown at the very top, in exactly this order.
//   first    rules: matching products come before everything else.
//   last     rules: matching products go to the end.
//   buried   SKUs that go to the end.
// A product that's pinned or buried by SKU ignores the rules; one matching
// both a "first" and a "last" rule is shown first. Inside the "first",
// "middle" and "last" blocks the catalog's mode decides the order, so a big
// boosted group still comes mixed, not as one long run.
(function (root) {
  'use strict';

  const TYPES = ['diamond', 'jewelry', 'gemstone'];
  const MODES = ['newest', 'mix', 'shuffle'];
  const LIMITS = { pinned: 60, buried: 200, rules: 20, value: 80, sku: 64 };
  const TIME_ZONE = 'Asia/Hong_Kong';

  // ── What a product looks like to the rules ─────────────────────────────
  // Products arrive in the public API shape (server/lib/serializeProduct.js).
  const text = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim();
  const fold = (v) => text(v).toLowerCase();

  // Colour family from a colour name. GIA names end with the dominant hue
  // ("Fancy Brownish Pink" is pink, "Fancy Pink-Brown" is brown); words
  // ending in -ish / -y are only modifiers. D–Z grades are white diamonds.
  const HUES = {
    black: 'Black', white: 'White', gray: 'Gray', grey: 'Gray', pink: 'Pink', rose: 'Pink',
    purple: 'Purple', violet: 'Purple', red: 'Red', orange: 'Orange', yellow: 'Yellow',
    canary: 'Yellow', green: 'Green', blue: 'Blue', brown: 'Brown', champagne: 'Brown',
    cognac: 'Brown', chocolate: 'Brown', colorless: 'White', colourless: 'White', chameleon: 'Chameleon',
  };
  function colorFamily(color) {
    let s = fold(color);
    if (!s) return '';
    if (/salt\s*(and|&|n)\s*pepper/.test(s)) return 'Salt & Pepper';
    s = s.split(',')[0].trim();
    if (/^[d-z](\s*(-|–|to)\s*[d-z])?$/.test(s)) return 'White';
    let found = '';
    for (const word of s.split(/[^a-z]+/)) if (HUES[word]) found = HUES[word];
    return found || 'Other';
  }

  const hasMedia = (p) => (Array.isArray(p.media) ? p.media.length > 0 : !!p.hasMedia);
  const carat = (p) => { const n = parseFloat(String(p.weightCarat == null ? '' : p.weightCarat).replace(',', '.')); return Number.isFinite(n) ? n : null; };

  // Every field a rule can look at. `types`: the catalogs that have it.
  // `ops`: how it can be compared. `mix`: it can also group the mix.
  const FIELDS = {
    colorFamily: { label: 'Color family', types: ['diamond', 'gemstone'], ops: ['is'], mix: true, get: (p) => colorFamily(p.color) },
    color: { label: 'Color', types: ['diamond', 'gemstone'], ops: ['contains', 'is'], mix: true, get: (p) => text(p.color) },
    shape: { label: 'Shape', types: ['diamond', 'gemstone', 'jewelry'], ops: ['is', 'contains'], mix: true, get: (p) => text(p.shape) },
    subcategory: { label: 'Jewelry type', types: ['jewelry'], ops: ['is'], mix: true, get: (p) => text(p.subcategory && p.subcategory.name) },
    category: { label: 'Category', types: ['diamond', 'gemstone', 'jewelry'], ops: ['is'], mix: true, get: (p) => text(p.category && p.category.name) },
    stoneName: { label: 'Stone', types: ['gemstone', 'jewelry'], ops: ['is', 'contains'], mix: true, get: (p) => text(p.stoneName) },
    metal: { label: 'Metal', types: ['jewelry'], ops: ['is', 'contains'], mix: true, get: (p) => text(p.metal) },
    goldColor: { label: 'Metal color', types: ['jewelry'], ops: ['is'], mix: true, get: (p) => text(p.goldColor) },
    certificate: { label: 'Certificate', types: ['diamond', 'gemstone'], ops: ['is'], mix: true, get: (p) => text(p.certificateAuthority) },
    clarity: { label: 'Clarity', types: ['diamond'], ops: ['is', 'contains'], mix: false, get: (p) => text(p.clarity) },
    origin: { label: 'Origin', types: ['gemstone'], ops: ['is'], mix: true, get: (p) => text(p.origin) },
    carat: { label: 'Carat weight', types: ['diamond', 'gemstone'], ops: ['gte', 'lt'], mix: false, get: (p) => carat(p) },
    sku: { label: 'SKU', types: ['diamond', 'gemstone', 'jewelry'], ops: ['starts'], mix: false, get: (p) => text(p.sku) },
    media: { label: 'Photos', types: ['diamond', 'gemstone', 'jewelry'], ops: ['none', 'has'], mix: false, get: (p) => hasMedia(p) },
  };
  const OPS = {
    is: { label: 'is', needsValue: true },
    contains: { label: 'contains', needsValue: true },
    starts: { label: 'starts with', needsValue: true },
    gte: { label: 'is at least', needsValue: true, numeric: true },
    lt: { label: 'is under', needsValue: true, numeric: true },
    none: { label: 'has no photo or video', needsValue: false },
    has: { label: 'has a photo or video', needsValue: false },
  };
  const DEFAULT_MIX = { diamond: 'colorFamily', jewelry: 'subcategory', gemstone: 'stoneName' };

  const fieldsFor = (type) => Object.keys(FIELDS).filter((k) => FIELDS[k].types.includes(type));
  const mixFieldsFor = (type) => fieldsFor(type).filter((k) => FIELDS[k].mix);

  // ── Settings: defaults, clean-up, validation ───────────────────────────
  function defaultCatalog(type) {
    return { mode: 'newest', mixBy: DEFAULT_MIX[type] || 'category', rotate: false, pinned: [], first: [], last: [], buried: [] };
  }
  function defaults() {
    const catalogs = {};
    for (const t of TYPES) catalogs[t] = defaultCatalog(t);
    return { catalogs };
  }

  const cleanSku = (s) => text(s).slice(0, LIMITS.sku);
  function cleanValue(op, v) {
    if (!OPS[op] || !OPS[op].needsValue) return '';
    if (OPS[op].numeric) { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) && n >= 0 && n < 10000 ? String(Math.round(n * 1000) / 1000) : ''; }
    return text(v).slice(0, LIMITS.value);
  }
  // A rule, tidied — or null if it can't be one.
  function cleanRule(type, r) {
    if (!r || typeof r !== 'object') return null;
    const field = String(r.field || '');
    const f = FIELDS[field];
    if (!f || !f.types.includes(type)) return null;
    const op = f.ops.includes(r.op) ? r.op : f.ops[0];
    const value = cleanValue(op, r.value);
    if (OPS[op].needsValue && value === '') return null;
    const id = /^[A-Za-z0-9_-]{1,24}$/.test(String(r.id || '')) ? String(r.id) : '';
    return { id, field, op, value };
  }
  function cleanSkus(list, max) {
    const out = [];
    const seen = new Set();
    for (const s of Array.isArray(list) ? list : []) {
      const sku = cleanSku(s);
      if (!sku || seen.has(sku.toLowerCase())) continue;
      seen.add(sku.toLowerCase());
      out.push(sku);
      if (out.length >= max) break;
    }
    return out;
  }
  function cleanRules(type, list) {
    const out = [];
    const seen = new Set();
    for (const r of Array.isArray(list) ? list : []) {
      const c = cleanRule(type, r);
      if (!c) continue;
      const key = `${c.field}|${c.op}|${c.value.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
      if (out.length >= LIMITS.rules) break;
    }
    return out;
  }
  function normalizeCatalog(type, raw) {
    const d = defaultCatalog(type);
    if (!raw || typeof raw !== 'object') return d;
    const mode = MODES.includes(raw.mode) ? raw.mode : d.mode;
    const mixBy = mixFieldsFor(type).includes(raw.mixBy) ? raw.mixBy : d.mixBy;
    const pinned = cleanSkus(raw.pinned, LIMITS.pinned);
    const pinnedSet = new Set(pinned.map((s) => s.toLowerCase()));
    // A SKU can't be both at the top and at the end: pinned wins.
    const buried = cleanSkus(raw.buried, LIMITS.buried).filter((s) => !pinnedSet.has(s.toLowerCase()));
    return { mode, mixBy, rotate: raw.rotate === true, pinned, first: cleanRules(type, raw.first), last: cleanRules(type, raw.last), buried };
  }
  function normalize(raw) {
    const src = raw && typeof raw === 'object' && raw.catalogs && typeof raw.catalogs === 'object' ? raw.catalogs : {};
    const catalogs = {};
    for (const t of TYPES) catalogs[t] = normalizeCatalog(t, src[t]);
    return { catalogs };
  }

  // True when the catalog is just "newest first" with nothing moved —
  // the storefront then calls the order "Newest First" rather than "Recommended".
  function isPlain(c) {
    return !c || (c.mode === 'newest' && !c.pinned.length && !c.first.length && !c.last.length && !c.buried.length);
  }

  // ── Matching ───────────────────────────────────────────────────────────
  function matches(rule, p) {
    const f = FIELDS[rule.field];
    if (!f) return false;
    const v = f.get(p);
    switch (rule.op) {
      case 'none': return v === false;
      case 'has': return v === true;
      case 'gte': return v !== null && v >= Number(rule.value);
      case 'lt': return v !== null && v < Number(rule.value);
      case 'is': return fold(v) === fold(rule.value);
      case 'contains': return fold(rule.value) !== '' && fold(v).includes(fold(rule.value));
      case 'starts': return fold(rule.value) !== '' && fold(v).startsWith(fold(rule.value));
      default: return false;
    }
  }

  // ── Arranging one block ────────────────────────────────────────────────
  // A stable pseudo-random number per (seed, product): FNV-1a.
  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  const timeOf = (p) => { const t = Date.parse(p.createdAt); return Number.isFinite(t) ? t : 0; };
  const newestFirst = (a, b) => (timeOf(b) - timeOf(a)) || (Number(b.id) || 0) - (Number(a.id) || 0);
  function shuffled(list, seed) {
    return list.map((p) => ({ p, h: hash(seed + '|' + p.sku) })).sort((a, b) => a.h - b.h || newestFirst(a.p, b.p)).map((x) => x.p);
  }

  // The mix: every group is spread evenly through the list, so each page
  // shows the catalog's real variety in proportion — a group that's a
  // quarter of the catalog is about a quarter of every page. Each group
  // gets its own offset (golden-ratio steps), so small groups land at
  // different places instead of all in the middle.
  function mixed(list, mixBy, rotate, seed) {
    const f = FIELDS[mixBy];
    const groups = new Map();
    for (const p of list) {
      const key = f ? fold(f.get(p)) : '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    const keys = [...groups.keys()];
    const rank = new Map(keys.map((k, i) => [k, rotate ? hash(seed + '#' + k) : i]));
    const order = rotate ? keys.slice().sort((a, b) => rank.get(a) - rank.get(b)) : keys;
    const scored = [];
    order.forEach((key, gi) => {
      const items = rotate ? shuffled(groups.get(key), seed + ':' + key) : groups.get(key);
      const offset = (0.5 + gi * 0.6180339887) % 1;
      items.forEach((p, i) => scored.push({ p, s: (i + offset) / items.length, gi }));
    });
    return scored.sort((a, b) => a.s - b.s || a.gi - b.gi).map((x) => x.p);
  }

  function arrange(list, c, seed) {
    const base = list.slice().sort(newestFirst);
    if (c.mode === 'shuffle') return shuffled(base, seed);
    if (c.mode === 'mix') return mixed(base, c.mixBy, c.rotate, seed);
    return base;
  }

  // Today's date in Hong Kong, e.g. "2027-01-01": the daily orders change
  // at midnight there, for every visitor at once.
  function daySeed(date) {
    const d = date instanceof Date ? date : new Date();
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    } catch (_) {
      return d.toISOString().slice(0, 10);
    }
  }

  // ── The whole order ────────────────────────────────────────────────────
  // Returns { items, placement: Map<sku, {block, why}> } — `block` is
  // 'pinned' | 'first' | 'middle' | 'last'; `why` names what put it there.
  function explain(products, catalog, opts) {
    const c = catalog || defaultCatalog('diamond');
    const seed = `${(opts && opts.type) || ''}:${(opts && opts.day) || daySeed()}`;
    const placement = new Map();
    const bySku = new Map();
    for (const p of products) if (p && p.sku) bySku.set(fold(p.sku), p);

    const pinned = [];
    c.pinned.forEach((sku, i) => {
      const p = bySku.get(fold(sku));
      if (p && !placement.has(p.sku)) { pinned.push(p); placement.set(p.sku, { block: 'pinned', why: `Pinned #${i + 1}` }); }
    });
    const buriedSet = new Set(c.buried.map(fold));
    const first = [], middle = [], last = [];
    for (const p of products) {
      if (!p || placement.has(p.sku)) continue;
      if (buriedSet.has(fold(p.sku))) { last.push(p); placement.set(p.sku, { block: 'last', why: 'Moved to the end' }); continue; }
      const fi = c.first.findIndex((r) => matches(r, p));
      if (fi >= 0) { first.push(p); placement.set(p.sku, { block: 'first', why: describeRule(c.first[fi]), rule: fi }); continue; }
      const li = c.last.findIndex((r) => matches(r, p));
      if (li >= 0) { last.push(p); placement.set(p.sku, { block: 'last', why: describeRule(c.last[li]), rule: li }); continue; }
      middle.push(p);
      placement.set(p.sku, { block: 'middle', why: '' });
    }
    const items = [...pinned, ...arrange(first, c, seed + ':first'), ...arrange(middle, c, seed), ...arrange(last, c, seed + ':last')];
    return { items, placement };
  }

  function order(products, catalog, opts) {
    if (!Array.isArray(products) || !products.length) return products || [];
    if (isPlain(catalog)) return products.slice().sort(newestFirst);
    return explain(products, catalog, opts).items;
  }

  function describeRule(r) {
    const f = FIELDS[r.field];
    const o = OPS[r.op];
    if (!f || !o) return '';
    if (!o.needsValue) return r.op === 'has' ? 'Has a photo or video' : 'No photo or video';
    const value = o.numeric ? `${r.value} ct` : `“${r.value}”`;
    return `${f.label} ${o.label} ${value}`;
  }

  const api = {
    TYPES, MODES, LIMITS, FIELDS, OPS, DEFAULT_MIX,
    fieldsFor, mixFieldsFor, colorFamily,
    defaults, defaultCatalog, normalize, normalizeCatalog, cleanRule, isPlain,
    matches, describeRule, daySeed, explain, order, newestFirst,
  };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.oncdCatalogOrder = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
