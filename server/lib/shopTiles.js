// "Shop by" tile rows on the homepage — one engine for all three:
//
//   shapePicker    Shop Diamonds by Shape   tiles = Attributes > Diamonds > Shapes
//   jewelryPicker  Shop Jewelry by Type     tiles = jewelry types (Categories >
//                                           Subcategories) or jewelry collections
//   gemPicker      Shop Gemstones by Stone  tiles = gemstone categories (Ruby,
//                                           Sapphire…), or the Gemstones colour /
//                                           shape list in Attributes
//
// Each tile matches products either by a VALUE in a column (shape, colour —
// merged values included, lib/attributeAliases.js) or by an ID (category /
// subcategory). The homepage feed and the admin tile manager both build
// their SQL from matchTable() so they always agree on what a tile holds.
//
// Tile keys (the keys of the section's `tiles` / `order` settings):
//   shapePicker: "<attribute id>" (kept from before), others: "a<attribute id>",
//   "s<subcategory id>", "c<category id>".
const db = require('../db/postgres');
const publicCache = require('./publicCache');
const { loadAliases } = require('./attributeAliases');
const { attrTypeOf, fallbackType, COLUMN } = require('./attributeScopes');

const PICKERS = {
  shapePicker: {
    productType: 'diamond', page: 'Diamonds.dc.html',
    sources: { shape: { kind: 'attr', attr: 'shape', param: 'shape', label: 'Diamond shapes (Attributes › Diamonds › Shapes)' } },
    defaultSource: 'shape',
  },
  jewelryPicker: {
    productType: 'jewelry', page: 'Jewelry.dc.html',
    sources: {
      type: { kind: 'sub', param: 'type', label: 'Jewelry types (Categories › Subcategories)' },
      collection: { kind: 'cat', param: 'collection', label: 'Jewelry collections (Categories › Jewelry)' },
    },
    defaultSource: 'type',
  },
  gemPicker: {
    productType: 'gemstone', page: 'Gemstones.dc.html',
    sources: {
      stone: { kind: 'cat', param: 'stone', label: 'Gemstones (Categories › Gemstones)' },
      // No fallback: the Diamonds colour list is grades (D, E, F…), which
      // mean nothing for rubies and sapphires — the tiles wait for the
      // Gemstones colour list instead.
      color: { kind: 'attr', attr: 'color', param: 'color', label: 'Gemstone colours (Attributes › Gemstones › Colours)', ownOnly: true },
      shape: { kind: 'attr', attr: 'shape', param: 'shape', label: 'Gemstone shapes (Attributes › Gemstones › Shapes)' },
    },
    defaultSource: 'stone',
  },
};
const PICKER_KEYS = Object.keys(PICKERS);
const TILE_KEY_RE = /^[asc]?\d{1,18}$/;

// Everything the sources are built from, in ONE round trip.
async function loadCatalog() {
  const [rows, aliases] = await Promise.all([
    publicCache.all(
      `SELECT 'attr' AS src, a.id, a.attribute_type AS t, a.name, a.sort_order AS so, a.enabled, NULL::text AS grp FROM product_attributes a
       UNION ALL SELECT 'sub', s.id, NULL, s.name, s.sort_order, s.enabled, NULL FROM subcategories s
       UNION ALL SELECT 'cat', c.id, pt.key, c.name, c.sort_order, c.enabled, c.group_key FROM categories c JOIN product_types pt ON pt.id = c.product_type_id`
    ),
    loadAliases(),
  ]);
  return { rows, aliases };
}

const byOrder = (a, b) => (a.so - b.so) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// The tiles of one picker for one source, in their list order:
// [{ key, id, name, group, own: [values], merged: [{ value, ids|null }] }]
// plus how they match products ({ kind: 'value'|'id', column }).
function buildSource(pickerKey, sourceKey, catalog) {
  const picker = PICKERS[pickerKey];
  const src = picker.sources[sourceKey] || picker.sources[picker.defaultSource];
  const sourceName = picker.sources[sourceKey] ? sourceKey : picker.defaultSource;
  const { rows, aliases } = catalog;
  if (src.kind === 'attr') {
    // The list that applies to this product type: its own once it exists,
    // else the Diamonds list (lib/attributeScopes.js).
    const own = attrTypeOf(picker.productType, src.attr);
    const hasOwn = rows.some((r) => r.src === 'attr' && r.t === own);
    const listType = hasOwn || src.ownOnly ? own : (fallbackType(own) || own);
    const list = rows.filter((r) => r.src === 'attr' && r.t === listType && r.enabled).sort(byOrder);
    return {
      source: sourceName, param: src.param, match: { kind: 'value', column: COLUMN[src.attr] }, listType, listMissing: !hasOwn && !!src.ownOnly,
      tiles: list.map((r) => ({
        key: pickerKey === 'shapePicker' ? String(r.id) : `a${r.id}`, id: Number(r.id), name: r.name, group: '',
        merged: aliases.filter((al) => al.type === listType && al.attributeId === Number(r.id)).map((al) => ({ value: al.alias, ids: al.productIds })),
      })),
    };
  }
  if (src.kind === 'sub') {
    const list = rows.filter((r) => r.src === 'sub' && r.enabled).sort(byOrder);
    return {
      source: sourceName, param: src.param, match: { kind: 'id', column: 'subcategory_id' },
      tiles: list.map((r) => ({ key: `s${r.id}`, id: Number(r.id), name: r.name, group: '', merged: [] })),
    };
  }
  // Categories of this product type; gemstones list natural before lab-grown.
  const groupRank = (g) => (g === 'lab' ? 1 : 0);
  const list = rows.filter((r) => r.src === 'cat' && r.t === picker.productType && r.enabled)
    .sort((a, b) => (groupRank(a.grp) - groupRank(b.grp)) || byOrder(a, b));
  return {
    source: sourceName, param: src.param, match: { kind: 'id', column: 'category_id' },
    tiles: list.map((r) => ({ key: `c${r.id}`, id: Number(r.id), name: r.name, group: r.grp === 'lab' ? 'Lab-grown' : '', merged: [] })),
  };
}

async function loadSource(pickerKey, sourceKey) {
  return buildSource(pickerKey, sourceKey, await loadCatalog());
}

// A derived table m(pos, val, num, ids, own) with one row per way a product
// can belong to a tile (pos = the tile's index), and the join condition
// tying products `p` to it. `P` adds a bound parameter and returns its $n.
function matchTable(src, P) {
  const rows = [];
  src.tiles.forEach((t, pos) => {
    if (src.match.kind === 'id') rows.push(`(${pos}, NULL::text, ${P(String(t.id))}::bigint, NULL::bigint[], TRUE)`);
    else {
      rows.push(`(${pos}, ${P(t.name)}::text, NULL::bigint, NULL::bigint[], TRUE)`);
      for (const m of t.merged) rows.push(`(${pos}, ${P(m.value)}::text, NULL::bigint, ${m.ids ? `${P(m.ids.map(String))}::bigint[]` : 'NULL::bigint[]'}, FALSE)`);
    }
  });
  if (!rows.length) return null;
  const col = src.match.column; // fixed whitelist (PICKERS / COLUMN), never user input
  const on = src.match.kind === 'id'
    ? `p.${col} = m.num`
    : `p.${col} = m.val AND (m.ids IS NULL OR p.id = ANY(m.ids))`;
  return { table: `(VALUES ${rows.join(', ')}) AS m(pos, val, num, ids, own)`, on };
}

// Saved tile order first (keys that still exist), then the rest in list order.
function applyOrder(tiles, order) {
  if (!Array.isArray(order) || !order.length) return tiles;
  const idx = new Map(order.map((k, i) => [k, i]));
  return tiles.map((t, i) => ({ t, i })).sort((a, b) => {
    const x = idx.has(a.t.key) ? idx.get(a.t.key) : order.length + a.i;
    const y = idx.has(b.t.key) ? idx.get(b.t.key) : order.length + b.i;
    return x - y;
  }).map((x) => x.t);
}

module.exports = { PICKERS, PICKER_KEYS, TILE_KEY_RE, loadCatalog, buildSource, loadSource, matchTable, applyOrder };
