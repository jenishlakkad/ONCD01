const express = require('express');
const db = require('../db/postgres');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const { customerCode } = require('../lib/customerCode');
const { toPublicMediaUrl } = require('../lib/mediaUrl');
const { siteOrigin } = require('../lib/messaging');
const { sendMailInBackground } = require('../lib/mailer');
const T = require('../lib/emailTemplates');
const {
  EXCLUSIVE_MIGRATION_SQL, getExclusiveSchema, resetExclusiveSchemaCache, collectionLabels,
} = require('../lib/exclusive');

// Admin > Exclusive Collection: who the members are and which pieces are
// members-only (lib/exclusive.js). Members need the Users permission,
// pieces need Products; the overview shows whatever the admin's role may see.
const router = express.Router();
router.use(requireAdmin);

const can = (req, module) => ((req.adminPermissions || {})[module] || 'none') === 'manage';
const NOTE_MAX = 200;
const MAX_IDS = 2000;

async function requireSchema() {
  const schema = await getExclusiveSchema();
  if (!schema.ready) {
    throw new ApiError(409, 'The Exclusive Collection needs a one-time database update first — run the SQL shown on this page in Supabase.');
  }
  return schema;
}
const cleanIds = (raw) => [...new Set((Array.isArray(raw) ? raw : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
const cleanNote = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, NOTE_MAX);

// Setup state, for any admin page that needs to know (Products, Users).
router.get('/status', asyncRoute(async (req, res) => {
  const schema = await getExclusiveSchema();
  res.json({ data: { ready: schema.ready, migrationSql: schema.ready ? '' : EXCLUSIVE_MIGRATION_SQL } });
}));

router.post('/recheck', asyncRoute(async (req, res) => {
  resetExclusiveSchemaCache();
  const schema = await getExclusiveSchema();
  res.json({ data: { ready: schema.ready } });
}));

// Everything the Exclusive Collection page shows.
router.get('/', asyncRoute(async (req, res) => {
  const canMembers = can(req, 'users');
  const canPieces = can(req, 'products');
  if (!canMembers && !canPieces) throw new ApiError(403, 'Your role does not have access to the Exclusive Collection.');
  const [schema, labels] = await Promise.all([getExclusiveSchema(), collectionLabels()]);
  const base = { ready: schema.ready, migrationSql: schema.ready ? '' : EXCLUSIVE_MIGRATION_SQL, labels, canMembers, canPieces };
  if (!schema.ready) return res.json({ data: { ...base, members: [], customers: [], pieces: [] } });

  const [customers, pieces] = await Promise.all([
    canMembers
      ? db.all(`SELECT id, full_name, email, company_name, country, status, exclusive_access, exclusive_since, exclusive_note, created_at
                FROM customers ORDER BY exclusive_access DESC, exclusive_since DESC NULLS LAST, full_name`)
      : [],
    canPieces
      ? db.all(`SELECT p.id, p.sku, p.type, p.status, p.visibility, p.weight_carat, p.shape, p.color, p.clarity, p.stone_name,
                       p.metal, p.gold_purity, p.origin, p.total_price, p.created_at, pt.enabled AS type_enabled,
                       c.name AS category_name,
                       (SELECT m.url FROM product_media m WHERE m.product_id = p.id AND m.kind = 'image' ORDER BY m.sort_order LIMIT 1) AS image_url
                FROM products p JOIN product_types pt ON pt.key = p.type LEFT JOIN categories c ON c.id = p.category_id
                WHERE p.exclusive ORDER BY p.type, p.created_at DESC, p.id DESC`)
      : [],
  ]);
  const person = (c) => ({
    id: Number(c.id), code: customerCode(c.id), name: c.full_name, email: c.email, company: c.company_name || '',
    country: c.country || '', status: c.status, member: c.exclusive_access === true,
    since: c.exclusive_since, note: c.exclusive_note || '', createdAt: c.created_at,
  });
  res.json({
    data: {
      ...base,
      members: customers.filter((c) => c.exclusive_access).map(person),
      // Everyone else, for the "Add members" picker.
      customers: customers.filter((c) => !c.exclusive_access).map(person),
      pieces: pieces.map((p) => ({
        id: Number(p.id), sku: p.sku, type: p.type, status: p.status, visibility: p.visibility,
        // On the storefront for members right now (not hidden / draft / catalog off).
        live: p.status === 'active' && p.visibility === 'visible' && p.type_enabled === true,
        weightCarat: p.weight_carat, shape: p.shape, color: p.color, clarity: p.clarity, stoneName: p.stone_name,
        metal: p.metal, goldPurity: p.gold_purity, origin: p.origin, category: p.category_name || '',
        totalPrice: p.total_price == null ? null : Number(p.total_price),
        imageUrl: p.image_url ? toPublicMediaUrl(p.image_url) : '', createdAt: p.created_at,
      })),
    },
  });
}));

// Give or take away access. { customerIds, access, note?, notify? }
// notify: email the invitation to customers who just GAINED access and can
// sign in (approved). Access for a pending/suspended account is recorded,
// and starts working once the account is approved.
router.put('/members', requirePermission('users', 'manage'), asyncRoute(async (req, res) => {
  await requireSchema();
  const b = req.body || {};
  const ids = cleanIds(b.customerIds);
  if (!ids.length) throw new ApiError(400, 'Choose at least one customer.');
  if (ids.length > MAX_IDS) throw new ApiError(400, `Too many customers in one go (${MAX_IDS} max).`);
  const access = b.access === true;
  const note = b.note === undefined ? undefined : cleanNote(b.note);

  const changed = await db.transaction(async (client) => {
    const before = (await client.query(
      'SELECT id, full_name, email, status, exclusive_access FROM customers WHERE id = ANY($1::bigint[]) FOR UPDATE', [ids.map(String)]
    )).rows;
    if (!before.length) return { before, gained: [], lost: [] };
    const found = before.map((r) => String(r.id));
    if (access) {
      await client.query(
        `UPDATE customers SET exclusive_access = TRUE,
           exclusive_since = CASE WHEN exclusive_access THEN exclusive_since ELSE NOW() END,
           exclusive_note = COALESCE($2, exclusive_note), updated_at = NOW()
         WHERE id = ANY($1::bigint[])`,
        [found, note === undefined ? null : note || null]
      );
    } else {
      await client.query(
        `UPDATE customers SET exclusive_access = FALSE, exclusive_since = NULL, exclusive_note = NULL, updated_at = NOW()
         WHERE id = ANY($1::bigint[])`, [found]
      );
    }
    return {
      before,
      gained: access ? before.filter((r) => !r.exclusive_access) : [],
      lost: access ? [] : before.filter((r) => r.exclusive_access),
    };
  });
  if (!changed.before.length) throw new ApiError(404, 'Customer not found.');

  const touched = access ? changed.gained : changed.lost;
  if (touched.length) {
    const names = touched.slice(0, 6).map((r) => r.full_name).join(', ') + (touched.length > 6 ? ` +${touched.length - 6} more` : '');
    await writeAudit({
      actor: req.adminUser.full_name,
      action: access ? `Gave Exclusive Collection access${touched.length > 1 ? ` (${touched.length})` : ''}` : `Removed Exclusive Collection access${touched.length > 1 ? ` (${touched.length})` : ''}`,
      target: names, module: 'Users',
    });
  } else if (access && note !== undefined) {
    await writeAudit({ actor: req.adminUser.full_name, action: 'Edited Exclusive member note', target: changed.before.map((r) => r.full_name).join(', '), module: 'Users' });
  }

  // Invitations: only to people who just gained access and can sign in.
  const invited = [];
  if (access && b.notify === true) {
    const origin = siteOrigin(req);
    const labels = await collectionLabels();
    for (const c of changed.gained.filter((r) => r.status === 'approved')) {
      sendMailInBackground(async () => {
        const m = await T.exclusiveInviteEmail({ name: c.full_name, origin, labels });
        const brand = await T.getBrand();
        return { to: c.email, replyTo: brand.deskEmail || undefined, ...m };
      });
      invited.push(c.email);
    }
  }
  res.json({
    data: {
      updated: touched.length,
      unchanged: changed.before.length - touched.length,
      missing: ids.length - changed.before.length,
      invited: invited.length,
      // Access recorded, but it only works once the account is approved.
      notApproved: access ? changed.gained.filter((r) => r.status !== 'approved').map((r) => r.full_name) : [],
    },
  });
}));

// Add or remove pieces. { ids?: [], skus?: [], exclusive: bool }
router.put('/pieces', requirePermission('products', 'manage'), asyncRoute(async (req, res) => {
  await requireSchema();
  const b = req.body || {};
  const on = b.exclusive === true;
  const ids = cleanIds(b.ids);
  const skus = [...new Set((Array.isArray(b.skus) ? b.skus : []).map((s) => String(s || '').trim()).filter(Boolean))];
  if (!ids.length && !skus.length) throw new ApiError(400, 'Choose at least one product.');
  if (ids.length + skus.length > MAX_IDS) throw new ApiError(400, `Too many products in one go (${MAX_IDS} max).`);

  const result = await db.transaction(async (client) => {
    const found = (await client.query(
      `SELECT id, sku, exclusive FROM products
       WHERE id = ANY($1::bigint[]) OR lower(sku) = ANY($2::text[]) FOR UPDATE`,
      [ids.map(String), skus.map((s) => s.toLowerCase())]
    )).rows;
    const toChange = found.filter((r) => (r.exclusive === true) !== on);
    if (toChange.length) {
      await client.query('UPDATE products SET exclusive = $1, updated_at = NOW() WHERE id = ANY($2::bigint[])', [on, toChange.map((r) => String(r.id))]);
    }
    return { found, changed: toChange };
  });
  const foundSkus = new Set(result.found.map((r) => r.sku.toLowerCase()));
  const missingSkus = skus.filter((s) => !foundSkus.has(s.toLowerCase()));
  if (result.changed.length) {
    const list = result.changed.slice(0, 8).map((r) => r.sku).join(', ') + (result.changed.length > 8 ? ` +${result.changed.length - 8} more` : '');
    await writeAudit({
      actor: req.adminUser.full_name,
      action: on
        ? (result.changed.length === 1 ? 'Added product to Exclusive Collection' : `Added ${result.changed.length} products to Exclusive Collection`)
        : (result.changed.length === 1 ? 'Removed product from Exclusive Collection' : `Removed ${result.changed.length} products from Exclusive Collection`),
      target: list, module: 'Products',
    });
  }
  res.json({
    data: {
      updated: result.changed.length,
      unchanged: result.found.length - result.changed.length,
      ids: result.found.map((r) => Number(r.id)),
      missingSkus,
    },
  });
}));

module.exports = router;
