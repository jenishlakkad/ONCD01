const express = require('express');
const db = require('../db/postgres');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const { visibleSql } = require('../lib/exclusive');
const { toPublicMediaUrl } = require('../lib/mediaUrl');
const catalogOrder = require('../lib/catalogOrder');

// Admin › Product Order — part of the Products permission.
//
// GET sends the saved settings together with every product a guest can see
// in each catalog (just the fields the rules look at, plus a thumbnail), so
// the page can preview any change instantly with the same code the
// storefront uses (utils/catalogOrder.js).

const { engine } = catalogOrder;
const router = express.Router();
router.use(requireAdmin);

async function loadProducts() {
  // Exactly what a guest sees (no members-only pieces), whether or not the
  // catalog is switched on in Product Types — the admin can set the order
  // up before switching it on.
  const guest = await visibleSql({ session: {} });
  const rows = await db.all(
    `SELECT p.id, p.sku, p.type, p.weight_carat, p.shape, p.color, p.clarity, p.certificate_authority,
            p.metal, p.gold_color, p.stone_name, p.origin, p.created_at,
            c.name AS category, s.name AS subcategory,
            (SELECT m.url FROM product_media m WHERE m.product_id = p.id AND m.kind = 'image' ORDER BY m.sort_order, m.id LIMIT 1) AS photo,
            EXISTS (SELECT 1 FROM product_media m WHERE m.product_id = p.id) AS has_media
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN subcategories s ON s.id = p.subcategory_id
      WHERE p.status = 'active' AND p.visibility = 'visible' AND p.type = ANY($1)${guest}
      ORDER BY p.created_at DESC, p.id DESC`,
    [engine.TYPES]
  );
  const out = {};
  for (const t of engine.TYPES) out[t] = [];
  for (const r of rows) {
    out[r.type].push({
      id: Number(r.id), sku: r.sku, weightCarat: r.weight_carat, shape: r.shape, color: r.color, clarity: r.clarity,
      certificateAuthority: r.certificate_authority, metal: r.metal, goldColor: r.gold_color, stoneName: r.stone_name,
      origin: r.origin, createdAt: r.created_at, category: r.category ? { name: r.category } : null,
      subcategory: r.subcategory ? { name: r.subcategory } : null,
      photo: r.photo ? toPublicMediaUrl(r.photo) : '', hasMedia: !!r.has_media,
    });
  }
  return out;
}

async function loadTypes() {
  const rows = await db.all('SELECT key, label, enabled FROM product_types');
  const out = {};
  for (const r of rows) out[r.key] = { label: r.label, enabled: !!r.enabled };
  return out;
}

function view(state, products, types) {
  const fields = {};
  for (const [k, f] of Object.entries(engine.FIELDS)) fields[k] = { label: f.label, types: f.types, ops: f.ops, mix: f.mix };
  return {
    settings: state.settings,
    saved: state.saved,
    updatedAt: state.updatedAt,
    products,
    types,
    fields,
    ops: engine.OPS,
    limits: engine.LIMITS,
    day: engine.daySeed(),
  };
}

const sameTime = (a, b) => {
  const x = a ? new Date(a).getTime() : null;
  const y = b ? new Date(b).getTime() : null;
  return x === y;
};

router.get('/', requirePermission('products', 'view'), asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [state, products, types] = await Promise.all([catalogOrder.getState({ fresh: true }), loadProducts(), loadTypes()]);
  res.json({ data: view(state, products, types) });
}));

router.put('/', requirePermission('products', 'manage'), asyncRoute(async (req, res) => {
  const { settings, error, type, list, index } = catalogOrder.validate(req.body);
  if (error) return res.status(400).json({ error, type: type || null, list: list || null, index: index === undefined ? null : index });

  const current = await catalogOrder.getState({ fresh: true });
  // Two admins editing at once: the second save would silently undo the
  // first. The page sends the version it loaded.
  const base = req.body && Object.prototype.hasOwnProperty.call(req.body, 'baseUpdatedAt') ? req.body.baseUpdatedAt : undefined;
  if (base !== undefined && current.saved && !sameTime(base, current.updatedAt)) {
    throw new ApiError(409, 'Someone else saved the product order a moment ago. Reload the page to see their changes, then make yours again.');
  }

  const before = current.settings;
  const merged = { catalogs: { ...before.catalogs, ...settings } };
  const state = await catalogOrder.save(merged);
  const changes = catalogOrder.describeChanges(before, state.settings);
  if (changes.length) {
    let target = changes.join(' · ');
    if (target.length > 240) target = target.slice(0, 237) + '…';
    await writeAudit({ actor: req.adminUser.full_name, action: 'Updated product order', target, module: 'Products' });
  }
  const [products, types] = await Promise.all([loadProducts(), loadTypes()]);
  res.json({ data: view(state, products, types) });
}));

module.exports = router;
