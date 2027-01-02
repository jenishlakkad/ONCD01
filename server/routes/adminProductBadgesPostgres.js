const express = require('express');
const db = require('../db/postgres');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const {
  BADGES_MIGRATION_SQL, store, catalog, cleanChoice, choiceLabel, getBadgeSchema, resetBadgeSchemaCache,
} = require('../lib/productBadges');

// Admin › Products › Badges (lib/productBadges.js): the badge switches and
// giving many products the same badge at once. The Products permission
// covers all of it — badges are part of how a product is presented.
const router = express.Router();
router.use(requireAdmin);

const MAX_IDS = 2000;

// How many products carry each chosen badge, per product type — shown next
// to each badge in the settings so the admin can see what's in use.
async function usage(ready) {
  if (!ready) return {};
  const rows = await db.all(
    `SELECT badge, type, COUNT(*)::int AS n FROM products
     WHERE badge IS NOT NULL AND badge <> '' GROUP BY badge, type`
  );
  const out = {};
  for (const r of rows) {
    if (!out[r.badge]) out[r.badge] = { total: 0 };
    out[r.badge][r.type] = r.n;
    out[r.badge].total += r.n;
  }
  return out;
}

async function overview() {
  const [state, schema] = await Promise.all([store.getState({ fresh: true }), getBadgeSchema()]);
  return {
    settings: state.settings,
    saved: state.saved,
    updatedAt: state.updatedAt,
    catalog: catalog(),
    ready: schema.ready,
    migrationSql: schema.ready ? '' : BADGES_MIGRATION_SQL,
    usage: await usage(schema.ready),
  };
}

router.get('/', requirePermission('products', 'view'), asyncRoute(async (req, res) => {
  res.json({ data: await overview() });
}));

router.post('/recheck', requirePermission('products', 'view'), asyncRoute(async (req, res) => {
  resetBadgeSchemaCache();
  res.json({ data: await overview() });
}));

// The switches. Only the four known fields are read; anything missing
// keeps its current value, so a partial update can't reset the others.
router.put('/settings', requirePermission('products', 'manage'), asyncRoute(async (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const before = await store.getSettings();
  const next = { ...before };
  for (const k of ['enabled', 'newArrival', 'certified']) {
    if (b[k] === undefined) continue;
    if (typeof b[k] !== 'boolean') throw new ApiError(400, 'Badge switches must be on or off.');
    next[k] = b[k];
  }
  if (b.newArrivalDays !== undefined) {
    const d = Number(b.newArrivalDays);
    const { daysMin, daysMax } = catalog();
    if (!Number.isInteger(d) || d < daysMin || d > daysMax) {
      throw new ApiError(400, `"New Arrival" days must be a whole number from ${daysMin} to ${daysMax}.`);
    }
    next.newArrivalDays = d;
  }
  const saved = await store.save(next);
  const s = saved.settings;
  const changes = [];
  if (s.enabled !== before.enabled) changes.push(s.enabled ? 'badges shown' : 'badges hidden');
  if (s.newArrival !== before.newArrival) changes.push(`New Arrival ${s.newArrival ? 'on' : 'off'}`);
  if (s.newArrivalDays !== before.newArrivalDays) changes.push(`New Arrival ${s.newArrivalDays} days`);
  if (s.certified !== before.certified) changes.push(`Certified ${s.certified ? 'on' : 'off'}`);
  if (changes.length) {
    await writeAudit({ actor: req.adminUser.full_name, action: 'Updated product badges', target: changes.join(', '), module: 'Products' });
  }
  res.json({ data: await overview() });
}));

// One badge choice for many products, in one transaction.
// badge: '' (automatic), a badge key, or 'none' (no badge at all).
router.put('/pieces', requirePermission('products', 'manage'), asyncRoute(async (req, res) => {
  const schema = await getBadgeSchema();
  if (!schema.ready) {
    throw new ApiError(409, 'Choosing a badge needs a one-time database update first. Open Products › Badges for the SQL to run.');
  }
  const b = req.body || {};
  const value = cleanChoice(b.badge);
  if (value === undefined) throw new ApiError(400, 'Pick a badge from the list.');
  const raw = Array.isArray(b.ids) ? b.ids : [];
  const ids = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw new ApiError(400, 'Choose at least one product.');
  if (ids.length > MAX_IDS) throw new ApiError(400, `Too many products in one go (${MAX_IDS} max).`);

  const result = await db.transaction(async (client) => {
    const found = (await client.query(
      'SELECT id, sku, badge FROM products WHERE id = ANY($1::bigint[]) FOR UPDATE',
      [ids.map(String)]
    )).rows;
    const toChange = found.filter((r) => (r.badge || null) !== value);
    if (toChange.length) {
      await client.query('UPDATE products SET badge = $1, updated_at = NOW() WHERE id = ANY($2::bigint[])', [value, toChange.map((r) => String(r.id))]);
    }
    return { found, changed: toChange };
  });
  if (result.changed.length) {
    const n = result.changed.length;
    const list = result.changed.slice(0, 8).map((r) => r.sku).join(', ') + (n > 8 ? ` +${n - 8} more` : '');
    await writeAudit({
      actor: req.adminUser.full_name,
      action: n === 1 ? `Set product badge: ${choiceLabel(value)}` : `Set badge on ${n} products: ${choiceLabel(value)}`,
      target: list,
      module: 'Products',
    });
  }
  res.json({
    data: {
      badge: value || '',
      updated: result.changed.length,
      unchanged: result.found.length - result.changed.length,
      ids: result.found.map((r) => Number(r.id)),
      missing: ids.length - result.found.length,
    },
  });
}));

module.exports = router;
