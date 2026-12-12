// Attribute merges ("aliases"): product values that count as an existing
// list entry without being changed. Merging "Cushion Modified Brilliant"
// into "Cushion" makes those diamonds show under Cushion — the Diamonds and
// Gemstones filters, the homepage Shop by Shape tile and its count, the
// admin counts — while each product keeps (and its page still shows) its
// own "Cushion Modified Brilliant". Un-merging undoes it; no product is ever
// rewritten.
//
// A merge covers either EVERY product with that value (product_ids NULL —
// stones added later included) or only the stones the admin ticked
// (product_ids = their ids). Works for shapes, colours and certifications.
//
// The table is added by ALIAS_MIGRATION_SQL; picking individual stones also
// needs PRODUCT_IDS_SQL (the product_ids column). Until they're run, nothing
// is merged / only whole-value merges are offered, and the admin shows the SQL.
const db = require('../db/postgres');

const PRODUCT_IDS_SQL = `-- ONCD attribute merges: allow merging only some of a value's stones.
ALTER TABLE attribute_aliases ADD COLUMN IF NOT EXISTS product_ids bigint[];
`;

const ALIAS_MIGRATION_SQL = `-- ONCD attribute merges: product values shown under an existing shape/colour/certification.
CREATE TABLE IF NOT EXISTS attribute_aliases (
  id             bigserial PRIMARY KEY,
  attribute_id   bigint NOT NULL REFERENCES product_attributes(id) ON DELETE CASCADE,
  attribute_type text   NOT NULL,
  alias          text   NOT NULL,
  product_ids    bigint[],
  created_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE attribute_aliases ADD COLUMN IF NOT EXISTS product_ids bigint[];
ALTER TABLE attribute_aliases ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS attribute_aliases_type_alias_uq ON attribute_aliases (attribute_type, lower(alias));
CREATE INDEX IF NOT EXISTS attribute_aliases_attribute_idx ON attribute_aliases (attribute_id);
`;

let schema = null;
let schemaAt = 0;
async function getAliasSchema() {
  if (schema && schema.ready && schema.productIds) return schema;
  if (schema && Date.now() - schemaAt < 60 * 1000) return schema;
  const row = await db.get(
    `SELECT to_regclass('attribute_aliases') IS NOT NULL AS ok,
            EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('attribute_aliases') AND attname = 'product_ids' AND NOT attisdropped) AS ids`
  );
  schema = { ready: !!(row && row.ok), productIds: !!(row && row.ok && row.ids) };
  schemaAt = Date.now();
  return schema;
}
function resetAliasSchema() { schema = null; schemaAt = 0; }

// Every merge with the entry it belongs to. Cached briefly; admin changes
// call resetAliases().
let cache = null;
let cacheAt = 0;
async function loadAliases() {
  if (cache && Date.now() - cacheAt < 30 * 1000) return cache;
  const s = await getAliasSchema();
  let rows = [];
  if (s.ready) {
    rows = await db.all(
      `SELECT al.id, al.alias, al.attribute_type, ${s.productIds ? 'al.product_ids' : 'NULL::bigint[] AS product_ids'},
              a.id AS attribute_id, a.name, a.enabled
       FROM attribute_aliases al JOIN product_attributes a ON a.id = al.attribute_id
       ORDER BY lower(al.alias)`
    );
  }
  cache = rows.map((r) => ({
    id: Number(r.id), alias: r.alias, type: r.attribute_type, attributeId: Number(r.attribute_id), name: r.name, enabled: !!r.enabled,
    // null = every product with this value; otherwise only these products.
    productIds: Array.isArray(r.product_ids) ? r.product_ids.map(Number) : null,
  }));
  cacheAt = Date.now();
  return cache;
}
function resetAliases() { cache = null; cacheAt = 0; }

// attribute id -> { values: [whole-value merges], ids: [product ids of partial merges] }
async function aliasesByAttribute() {
  const map = new Map();
  for (const a of await loadAliases()) {
    if (!map.has(a.attributeId)) map.set(a.attributeId, { values: [], ids: [] });
    const e = map.get(a.attributeId);
    if (a.productIds) e.ids.push(...a.productIds);
    else e.values.push(a.alias);
  }
  return map;
}

// Does this product (its value for the attribute's column + its id) belong
// to the merge?
function aliasCovers(alias, value, productId) {
  if (String(value || '') !== alias.alias) return false;
  return !alias.productIds || alias.productIds.includes(Number(productId));
}

module.exports = {
  ALIAS_MIGRATION_SQL, PRODUCT_IDS_SQL, getAliasSchema, resetAliasSchema, loadAliases, resetAliases, aliasesByAttribute, aliasCovers,
};
