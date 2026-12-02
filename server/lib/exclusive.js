// Exclusive Collection — pieces only chosen customers ("members") can see.
//
// The ONE rule: a product with products.exclusive = TRUE exists only for a
// signed-in, approved customer with customers.exclusive_access = TRUE. For
// everyone else it behaves exactly like a product that doesn't exist — no
// card, no count, no related item, no recommendation, the product page and
// its API answer "not found", an inquiry for its SKU is an unknown SKU.
// Every public product query adds visibleSql() to the shared PUBLIC_WHERE
// (lib/publicProducts.js), so no page can forget the rule.
//
// Nothing that names the collection ships in a public file: the section
// text, nav label and card badge are sent by the server to members only,
// and the members' page itself is served only to them (app.js).
//
// The schema (one product column, three customer columns) is added by
// EXCLUSIVE_MIGRATION_SQL, run by the site owner in Supabase. Until then
// nothing is exclusive, nobody is a member, and the admin screens show the
// SQL to run.
const db = require('../db/postgres');

const EXCLUSIVE_MIGRATION_SQL = `-- ONCD Exclusive Collection: members-only pieces.
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS exclusive boolean NOT NULL DEFAULT false;

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS exclusive_access boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS exclusive_since timestamptz,
  ADD COLUMN IF NOT EXISTS exclusive_note text;

CREATE INDEX IF NOT EXISTS products_exclusive_idx ON products (exclusive) WHERE exclusive;
CREATE INDEX IF NOT EXISTS customers_exclusive_idx ON customers (exclusive_access) WHERE exclusive_access;
`;

const CUSTOMER_COLUMNS = ['exclusive_access', 'exclusive_since', 'exclusive_note'];
const PAGE = 'ExclusiveCollection.dc.html';

// ── Schema detection (same approach as lib/offers.js) ──────────────────────
// Resolved through the search path (to_regclass), so a session's TEMP
// shadow tables are honoured by the test harness too.
let schemaCache = null;
let schemaCheckedAt = 0;
const SCHEMA_RECHECK_MS = 60 * 1000;

async function getExclusiveSchema() {
  if (schemaCache && schemaCache.ready) return schemaCache;
  if (schemaCache && Date.now() - schemaCheckedAt < SCHEMA_RECHECK_MS) return schemaCache;
  const row = await db.get(
    `SELECT (SELECT COUNT(*) FROM pg_attribute WHERE attrelid = to_regclass('products')
               AND attname = 'exclusive' AND NOT attisdropped) AS p,
            (SELECT COUNT(*) FROM pg_attribute WHERE attrelid = to_regclass('customers')
               AND attname = ANY($1) AND NOT attisdropped) AS c`,
    [CUSTOMER_COLUMNS]
  );
  const products = Number(row.p) === 1;
  const customers = Number(row.c) === CUSTOMER_COLUMNS.length;
  schemaCache = { products, customers, ready: products && customers };
  schemaCheckedAt = Date.now();
  return schemaCache;
}
function resetExclusiveSchemaCache() { schemaCache = null; schemaCheckedAt = 0; }

// The session's customer id as a safe SQL integer literal, or null. Ids are
// set by the server itself at login, but are re-checked here because they
// are interpolated (so the fragment can be appended to any query without
// renumbering its $n parameters).
function sessionCustomerId(req) {
  const raw = req && req.session ? req.session.customerId : null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// SQL condition (to AND onto PUBLIC_WHERE, products aliased `p`): the
// pieces this viewer may see. Membership is checked inside the query
// itself, so it costs no extra round trip and is always current — taking
// access away works on the very next request.
function memberExistsSql(customerId) {
  return `EXISTS (SELECT 1 FROM customers xc WHERE xc.id = ${customerId} AND xc.exclusive_access AND xc.status = 'approved')`;
}
function visibleSqlFor(customerId, schema) {
  if (!schema || !schema.ready) return '';
  if (!customerId) return ' AND p.exclusive = FALSE';
  return ` AND (p.exclusive = FALSE OR ${memberExistsSql(customerId)})`;
}
async function visibleSql(req) {
  return visibleSqlFor(sessionCustomerId(req), await getExclusiveSchema());
}
// Only the members' pieces (empty for everyone else).
async function onlyExclusiveSql(req) {
  const schema = await getExclusiveSchema();
  const id = sessionCustomerId(req);
  if (!schema.ready || !id) return ' AND FALSE';
  return ` AND p.exclusive = TRUE AND ${memberExistsSql(id)}`;
}

// A customers row → is this person a member right now?
function isMember(customer) {
  return !!(customer && customer.exclusive_access === true && customer.status === 'approved');
}
async function isMemberId(customerId) {
  const schema = await getExclusiveSchema();
  const id = Number(customerId);
  if (!schema.ready || !Number.isSafeInteger(id) || id <= 0) return false;
  const row = await db.get(`SELECT ${memberExistsSql(id)} AS m`);
  return !!(row && row.m);
}

// The collection's names, from its homepage section (Admin > Homepage), so
// the section, the page, the nav link and the card badge always agree.
// Cached briefly; the admin homepage route clears it on save.
const DEFAULT_LABELS = {
  kicker: 'Members only',
  title: 'The Exclusive Collection',
  subtitle: 'Pieces reserved for our private clients — you won’t find them anywhere else on the site.',
  ctaLabel: 'View the full collection',
};
let labelsCache = null;
let labelsAt = 0;
async function collectionLabels() {
  if (labelsCache && Date.now() - labelsAt < 30 * 1000) return labelsCache;
  let s = null;
  try {
    const { getMergedSections } = require('./homepageSections');
    s = (await getMergedSections()).sections.find((x) => x.key === 'exclusive') || null;
  } catch (_) { s = null; }
  const pick = (k) => (s && typeof s[k] === 'string' && s[k].trim() ? s[k].trim() : DEFAULT_LABELS[k]);
  const title = pick('title');
  labelsCache = {
    kicker: pick('kicker'),
    title,
    subtitle: s && typeof s.subtitle === 'string' ? s.subtitle.trim() : DEFAULT_LABELS.subtitle,
    ctaLabel: pick('ctaLabel'),
    // "The Exclusive Collection" → "Exclusive Collection" for the nav.
    navLabel: title.replace(/^the\s+/i, '').slice(0, 40) || 'Exclusive Collection',
    badge: pick('kicker').slice(0, 24),
    href: PAGE,
  };
  labelsAt = Date.now();
  return labelsCache;
}
function resetLabelsCache() { labelsCache = null; labelsAt = 0; }

// A customer object for the CUSTOMER'S OWN eyes (login, /auth/me, profile,
// dashboard). The membership columns never go out as they are — a regular
// customer must not see an "exclusive_access: false" flag — and members get
// one `exclusive` object with what their pages need.
async function customerView(customer) {
  if (!customer) return customer;
  const member = isMember(customer);
  const out = { ...customer };
  for (const c of CUSTOMER_COLUMNS) delete out[c];
  if (member) {
    const l = await collectionLabels();
    out.exclusive = { label: l.navLabel, href: l.href, badge: l.badge, since: customer.exclusive_since || null };
  }
  return out;
}

module.exports = {
  EXCLUSIVE_MIGRATION_SQL,
  CUSTOMER_COLUMNS,
  PAGE,
  getExclusiveSchema,
  resetExclusiveSchemaCache,
  sessionCustomerId,
  memberExistsSql,
  visibleSqlFor,
  visibleSql,
  onlyExclusiveSql,
  isMember,
  isMemberId,
  collectionLabels,
  resetLabelsCache,
  customerView,
};
