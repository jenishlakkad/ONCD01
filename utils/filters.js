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
//
// `catalog` (the page's whole product list) decides WHICH groups and
// options the sidebar has, so typing a search or picking a pill never makes
// filters vanish — options with nothing in the current results stay in
// place, greyed out (see facetChips).
export function facetFilter(items, groups, catalog) {
  const pass = groups.map((g) => items.map((p) => g.value === g.all || !!g.match(p, g.value)));
  const result = items.filter((_, i) => pass.every((a) => a[i]));
  const counts = {};
  groups.forEach((g, gi) => {
    const others = items.filter((_, i) => pass.every((a, k) => k === gi || a[i]));
    const m = new Map([[g.all, others.length]]);
    for (const o of g.options) m.set(o, others.filter((p) => g.match(p, o)).length);
    counts[g.key] = { map: m, total: others.length };
    if (catalog) {
      const inCatalog = new Map();
      for (const o of g.options) {
        const n = catalog.filter((p) => g.match(p, o)).length;
        if (n) inCatalog.set(o, n);
      }
      counts[g.key].catalog = { map: inCatalog, total: catalog.length };
    }
  });
  return { items: result, counts };
}

// The chips of one group: the "all" chip first, then its options, each
// with how many results it would give.
// • With catalog counts (facetFilter's 3rd argument): every option the
//   catalog has, in a fixed order; one that would give 0 right now is
//   `disabled`. The group shows whenever it can narrow the catalog, so the
//   sidebar looks the same while searching.
// • Without: only options that would return something, and the group hides
//   when none of them would narrow the results.
// The picked option always stays, even at 0.
export function facetChips(group, counted, onSelect) {
  const c = counted || { map: new Map(), total: 0 };
  const cat = c.catalog;
  const has = (map, o) => (map.get(o) || 0) > 0;
  const opts = group.options.filter((o) => has(cat ? cat.map : c.map, o) || o === group.value);
  const ref = cat || c;
  const narrows = opts.some((o) => { const n = ref.map.get(o) || 0; return n > 0 && n < ref.total; });
  const chips = [group.all, ...opts].map((name) => {
    const n = c.map.get(name) || 0;
    const disabled = !!cat && name !== group.all && name !== group.value && n === 0;
    return {
      name, n: name === group.all ? '' : String(n),
      checked: group.value === name,
      disabled,
      disabledClass: disabled ? 'is-off' : '',
      select: () => { if (!disabled) onSelect(name); },
    };
  });
  return { chips, show: group.value !== group.all || narrows || opts.length > 1 };
}

// Diamond clarity grades, best first; anything unknown sorts after.
export const CLARITY_GRADES = ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'SI3', 'I1', 'I2', 'I3'];
const CLARITY_ORDER = CLARITY_GRADES;
export function clarityRank(v) {
  const i = CLARITY_ORDER.indexOf(String(v || '').toUpperCase().replace(/\s+/g, ''));
  return i < 0 ? 99 : i;
}
