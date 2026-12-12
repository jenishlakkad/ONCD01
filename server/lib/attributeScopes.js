// Attribute lists per product type. Diamonds, Jewelry and Gemstones each
// keep their OWN picklists (Admin > Attributes), all stored in
// product_attributes and told apart by attribute_type:
//
//   diamond   shape | color | certification          (the original lists)
//   gemstone  gemstone:shape | gemstone:color | gemstone:certification
//   jewelry   jewelry:metal | jewelry:purity | jewelry:metalColor |
//             jewelry:shape | jewelry:color | jewelry:certification
//
// No schema change is needed (attribute_type is free text and the unique
// index is per type). A product type's list that hasn't been created yet
// (no rows) FALLS BACK to the Diamonds list of the same kind — exactly the
// behaviour from before lists were separated — so nothing changes for a
// type until the admin sets its own list up.
const db = require('../db/postgres');

const PRODUCT_TYPES = ['diamond', 'jewelry', 'gemstone'];

// Fixed column whitelist — never built from user input.
const COLUMN = {
  shape: 'shape', color: 'color', certification: 'certificate_authority',
  metal: 'metal', purity: 'gold_purity', metalColor: 'gold_color',
};

const SCOPES = {
  diamond: {
    label: 'Diamonds', one: 'diamond', many: 'diamonds',
    groups: [
      { kind: 'shape', label: 'Shapes', one: 'Shape' },
      { kind: 'color', label: 'Colours', one: 'Colour' },
      { kind: 'certification', label: 'Certifications', one: 'Certification' },
    ],
  },
  jewelry: {
    label: 'Jewelry', one: 'piece', many: 'pieces',
    groups: [
      { kind: 'metal', label: 'Metals', one: 'Metal' },
      { kind: 'purity', label: 'Gold purity', one: 'Purity' },
      { kind: 'metalColor', label: 'Metal colours', one: 'Metal colour' },
      { kind: 'shape', label: 'Stone shapes', one: 'Stone shape' },
      { kind: 'color', label: 'Stone colours', one: 'Stone colour' },
      { kind: 'certification', label: 'Certifications', one: 'Certification' },
    ],
  },
  gemstone: {
    label: 'Gemstones', one: 'gemstone', many: 'gemstones',
    groups: [
      { kind: 'shape', label: 'Shapes', one: 'Shape' },
      { kind: 'color', label: 'Colours', one: 'Colour' },
      { kind: 'certification', label: 'Certifications', one: 'Certification' },
    ],
  },
};

function attrTypeOf(productType, kind) {
  return productType === 'diamond' ? kind : `${productType}:${kind}`;
}

// 'gemstone:shape' -> { productType: 'gemstone', kind: 'shape', column: 'shape', group }
function parseAttrType(type) {
  const s = String(type || '');
  const [productType, kind] = s.includes(':') ? s.split(':') : ['diamond', s];
  const scope = SCOPES[productType];
  const group = scope && scope.groups.find((g) => g.kind === kind);
  if (!group || attrTypeOf(productType, kind) !== s) return null;
  return { type: s, productType, kind, column: COLUMN[kind], group, scope };
}

const ALL_TYPES = PRODUCT_TYPES.flatMap((t) => SCOPES[t].groups.map((g) => attrTypeOf(t, g.kind)));

// The Diamonds list a product type falls back to while its own list of this
// kind doesn't exist (only kinds the Diamonds lists have).
function fallbackType(type) {
  const p = parseAttrType(type);
  if (!p || p.productType === 'diamond') return null;
  return SCOPES.diamond.groups.some((g) => g.kind === p.kind) ? p.kind : null;
}

// The original table only accepts the three Diamonds list names (a CHECK
// constraint). This widens it to every list above — run once by the admin
// (Admin > Attributes shows it); until then only the Diamonds lists exist
// and every product type keeps using them.
const SCOPE_MIGRATION_SQL = `-- ONCD: let Jewelry and Gemstones keep their own attribute lists.
ALTER TABLE product_attributes DROP CONSTRAINT IF EXISTS product_attributes_attribute_type_check;
ALTER TABLE product_attributes ADD CONSTRAINT product_attributes_attribute_type_check
  CHECK (attribute_type IN (${ALL_TYPES.map((t) => `'${t}'`).join(', ')}));
`;
let scopeSchema = null;
let scopeSchemaAt = 0;
async function getScopeSchema() {
  if (scopeSchema && (scopeSchema.ready || Date.now() - scopeSchemaAt < 60 * 1000)) return scopeSchema;
  const row = await db.get(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE conrelid = to_regclass('product_attributes') AND conname = 'product_attributes_attribute_type_check'`
  );
  // No constraint at all, or one that allows every list.
  const ready = !row || ALL_TYPES.every((t) => row.def.includes(`'${t}'`));
  scopeSchema = { ready, sql: ready ? '' : SCOPE_MIGRATION_SQL };
  scopeSchemaAt = Date.now();
  return scopeSchema;
}
function resetScopeSchema() { scopeSchema = null; scopeSchemaAt = 0; }

// Which lists exist (have at least one row). Cached briefly; admin writes
// call resetScopes().
let readyCache = null;
let readyAt = 0;
async function readyTypes() {
  if (readyCache && Date.now() - readyAt < 30 * 1000) return readyCache;
  const rows = await db.all('SELECT attribute_type AS t, COUNT(*)::int AS n FROM product_attributes GROUP BY attribute_type');
  readyCache = new Set(rows.filter((r) => r.n > 0).map((r) => r.t));
  readyAt = Date.now();
  return readyCache;
}
function resetScopes() { readyCache = null; readyAt = 0; }

// The list that actually applies to `type` right now: its own once it
// exists, otherwise the Diamonds list of the same kind (or none).
async function effectiveType(type) {
  const ready = await readyTypes();
  if (ready.has(type)) return type;
  return fallbackType(type) || type;
}

module.exports = {
  PRODUCT_TYPES, COLUMN, SCOPES, ALL_TYPES,
  attrTypeOf, parseAttrType, fallbackType, readyTypes, resetScopes, effectiveType,
  SCOPE_MIGRATION_SQL, getScopeSchema, resetScopeSchema,
};
