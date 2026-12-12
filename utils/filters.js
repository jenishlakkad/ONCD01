// Shared client-side search/filter helpers for the product listing pages
// (Diamonds/Jewelry/Gemstones) and the admin product table. Filtering stays
// client-side over the already-fetched catalog, matching how these pages
// already work (fetch once, filter in renderVals) rather than round-tripping
// to the server per keystroke.

// Distinct, sorted, non-empty values for a (possibly dotted) field across a
// list of items — used to build filter option lists straight from real data
// instead of a hardcoded list that can drift out of sync with the catalog.
export function distinctValues(items, path) {
  const parts = path.split('.');
  const set = new Set();
  for (const item of items) {
    let v = item;
    for (const p of parts) v = v == null ? v : v[p];
    if (v !== null && v !== undefined && v !== '') set.add(v);
  }
  return [...set].sort((a, b) => String(a).localeCompare(String(b)));
}

// True if `query` is empty, or if any of `getters(item)` contains it
// (case-insensitive substring match).
export function searchMatch(item, query, getters) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  return getters.some((get) => String(get(item) || '').toLowerCase().includes(q));
}

// ── Faceted filters (Diamonds / Jewelry / Gemstones sidebars) ──────────
// groups: [{ key, value, all, options: [names], match(item, option) }]
// `value === all` means the group isn't filtering. Returns the items that
// pass every group, plus for each group how many results each option would
// give if picked — counted against the OTHER groups' current choices, so a
// shopper never picks an option that leads to "no results".
export function facetFilter(items, groups) {
  const pass = groups.map((g) => items.map((p) => g.value === g.all || !!g.match(p, g.value)));
  const result = items.filter((_, i) => pass.every((a) => a[i]));
  const counts = {};
  groups.forEach((g, gi) => {
    const others = items.filter((_, i) => pass.every((a, k) => k === gi || a[i]));
    const m = new Map([[g.all, others.length]]);
    for (const o of g.options) m.set(o, others.filter((p) => g.match(p, o)).length);
    counts[g.key] = { map: m, total: others.length };
  });
  return { items: result, counts };
}

// The chips of one group: the "all" chip first, then every option that
// would return something (the picked one always stays, even at 0). The
// group is worth showing only if some option would actually narrow the
// results — otherwise `show` is false and the page hides the whole group.
export function facetChips(group, counted, onSelect) {
  const c = counted || { map: new Map(), total: 0 };
  const opts = group.options.filter((o) => (c.map.get(o) || 0) > 0 || o === group.value);
  const narrows = opts.some((o) => { const n = c.map.get(o) || 0; return n > 0 && n < c.total; });
  const chips = [group.all, ...opts].map((name) => ({
    name, n: name === group.all ? '' : String(c.map.get(name) || 0),
    checked: group.value === name,
    select: () => onSelect(name),
  }));
  return { chips, show: group.value !== group.all || narrows || opts.length > 1 };
}

// Diamond clarity grades, best first; anything unknown sorts after.
const CLARITY_ORDER = ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'SI3', 'I1', 'I2', 'I3'];
export function clarityRank(v) {
  const i = CLARITY_ORDER.indexOf(String(v || '').toUpperCase().replace(/\s+/g, ''));
  return i < 0 ? 99 : i;
}

// An attribute-driven group (Admin › Attributes) plus any value products
// actually carry that no attribute in the list covers — e.g. gemstone
// colours before a Gemstone colour list exists, or a typo'd import value.
// Nothing a product has can become unfilterable; extras sort A→Z after
// the list's own order and match by trimmed, case-insensitive text.
export function withLooseValues(group, items, get) {
  const norm = (v) => String(v == null ? '' : v).trim().toLowerCase();
  const known = new Set(group.options.map(norm));
  const extra = new Map();
  for (const p of items) {
    const raw = String(get(p) == null ? '' : get(p)).trim();
    const k = norm(raw);
    if (!k || known.has(k) || extra.has(k)) continue;
    if (group.options.some((o) => group.match(p, o))) continue;
    extra.set(k, raw);
  }
  if (!extra.size) return group;
  const names = [...extra.values()].sort((a, b) => a.localeCompare(b));
  const isExtra = new Set(names);
  return { ...group, options: [...group.options, ...names], match: (p, o) => (isExtra.has(o) ? norm(get(p)) === norm(o) : group.match(p, o)) };
}
