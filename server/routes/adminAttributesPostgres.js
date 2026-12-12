const express = require('express');
const db = require('../db/postgres');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const { toPublicMediaUrl } = require('../lib/mediaUrl');
const { loadSectionRows, sanitizeSettings, SECTION_BY_KEY } = require('../lib/homepageSections');
const { ALIAS_MIGRATION_SQL, PRODUCT_IDS_SQL, getAliasSchema, resetAliasSchema, loadAliases, resetAliases } = require('../lib/attributeAliases');
const { PRODUCT_TYPES, COLUMN, SCOPES, attrTypeOf, parseAttrType, fallbackType, resetScopes, getScopeSchema, resetScopeSchema } = require('../lib/attributeScopes');

// Jewelry / Gemstones lists need the widened type check first.
async function assertScopeWritable(t) {
  if (t.productType === 'diamond') return;
  if (!(await getScopeSchema()).ready) {
    throw new ApiError(409, `Giving ${t.scope.label} their own lists needs a one-time database update first — Admin > Attributes shows the SQL to run.`);
  }
}

// PostgreSQL counterpart to server/routes/adminAttributes.js (SQLite).
// Parallel/isolated file only — NOT mounted in app.js.
//
// NOTE: this router intentionally gates on the 'categories' permission
// module, not 'attributes' — that's not a typo, it's the existing SQLite
// route's actual behavior (attribute picklists are managed under the same
// admin permission as categories), preserved exactly.

const router = express.Router();
router.use(requireAdmin, requirePermission('categories', 'manage'));

// Every list belongs to one product type (lib/attributeScopes.js): its
// counts, "missing" values, merges, renames and in-use checks only ever look
// at products of that type. Columns come from a fixed whitelist — never from
// user input — so interpolating them into SQL below is safe.
function assertType(type) {
  const p = parseAttrType(type);
  if (!p) throw new ApiError(400, 'Invalid attribute type.');
  return p;
}

// NOTE: `AS attributeType`, `AS sortOrder`, `AS productCount` must be
// double-quoted. `a.name COLLATE "C"` / `name COLLATE "C"` preserve
// SQLite's BINARY tie-break ordering (attribute names like color grades
// mix case, e.g. "D"/"E"/"Fancy Yellow", so this one is a real, not just
// defensive, fix — same class of issue found in Step 8's categories query).
router.get('/', asyncRoute(async (req, res) => {
  const { type } = req.query;
  if (type) {
    const t = assertType(type);
    const rows = await db.all(
      `SELECT a.id, a.attribute_type AS "attributeType", a.name, a.sort_order AS "sortOrder", a.enabled,
              (SELECT COUNT(*) FROM products p WHERE p.type = $2 AND p.${t.column} = a.name) AS "productCount"
       FROM product_attributes a WHERE a.attribute_type = $1 ORDER BY a.sort_order, a.name COLLATE "C"`,
      [type, t.productType]
    );
    // product_attributes.id is BIGINT -> Number(...). COUNT(*) always
    // returns BIGINT in PostgreSQL regardless of the counted table's own
    // column types, so productCount needs the same treatment. `enabled` is
    // a real BOOLEAN column here (unchanged internally) but the existing
    // SQLite API has always returned it as 1/0 — normalized only in this
    // response mapping.
    return res.json({ data: rows.map((r) => ({ ...r, id: Number(r.id), productCount: Number(r.productCount), enabled: r.enabled ? 1 : 0 })) });
  }
  // Every list of every product type at once. Product counts per value and
  // the values products use that aren't on their type's list come from ONE
  // grouped pass over products instead of a sub-query per row.
  const kinds = Object.keys(COLUMN);
  const [rows, used, typeTotals, tileRows, aliasRows, aliasSchema, scopeSchema] = await Promise.all([
    db.all('SELECT id, attribute_type AS "attributeType", name, sort_order AS "sortOrder", enabled FROM product_attributes ORDER BY attribute_type, sort_order, name COLLATE "C"'),
    db.all(kinds.map((k) => `SELECT '${k}' AS kind, ${COLUMN[k]} AS value, type, COUNT(*)::int AS n FROM products
            WHERE ${COLUMN[k]} IS NOT NULL AND btrim(${COLUMN[k]}) <> '' GROUP BY ${COLUMN[k]}, type`).join(' UNION ALL ')),
    db.all('SELECT type, COUNT(*)::int AS n FROM products GROUP BY type'),
    shapeTiles(),
    loadAliases(),
    getAliasSchema(),
    getScopeSchema(),
  ]);
  const usage = new Map(); // `${attributeType}|${value}` -> { total, byType }
  for (const u of used) {
    const at = attrTypeOf(u.type, u.kind);
    if (!parseAttrType(at)) continue; // e.g. a metal on a loose diamond: no such list
    const k = `${at}|${u.value}`;
    if (!usage.has(k)) usage.set(k, { total: 0, byType: {} });
    const e = usage.get(k);
    e.total += u.n; e.byType[u.type] = (e.byType[u.type] || 0) + u.n;
  }
  const ready = new Set(rows.map((r) => r.attributeType));
  const listed = new Set(rows.map((r) => `${r.attributeType}|${r.name.toLowerCase()}`));
  // Merged values count under their entry. A whole-value merge leaves the
  // "missing" list; a merge of only some stones leaves the rest there.
  const partialIds = [...new Set(aliasRows.filter((a) => a.productIds).flatMap((a) => a.productIds))];
  const partialRows = partialIds.length
    ? await db.all(`SELECT id, type, ${kinds.map((k) => COLUMN[k]).join(', ')} FROM products WHERE id = ANY($1::bigint[])`, [partialIds.map(String)])
    : [];
  const mergedInto = new Map(); // attribute id -> [{ id, alias, productCount, byType, partial }]
  const partialByValue = new Map(); // `${type}|${value}` -> { merged, alias }
  for (const al of aliasRows) {
    const at = parseAttrType(al.type);
    if (!at) continue;
    const full = usage.get(`${al.type}|${al.alias}`) || { total: 0, byType: {} };
    let e = full;
    if (al.productIds) {
      e = { total: 0, byType: {} };
      for (const p of partialRows) {
        if (p.type === at.productType && al.productIds.includes(Number(p.id)) && p[at.column] === al.alias) { e.total += 1; e.byType[p.type] = (e.byType[p.type] || 0) + 1; }
      }
      if (e.total < full.total) partialByValue.set(`${al.type}|${al.alias}`, { merged: e.total, alias: al });
      else listed.add(`${al.type}|${al.alias.toLowerCase()}`);
    } else {
      listed.add(`${al.type}|${al.alias.toLowerCase()}`);
    }
    if (!mergedInto.has(al.attributeId)) mergedInto.set(al.attributeId, []);
    mergedInto.get(al.attributeId).push({
      id: al.id, alias: al.alias, productCount: e.total, byType: e.byType, partial: !!al.productIds, valueTotal: full.total,
    });
  }
  const unlisted = {};
  const usedByType = {}; // every value a type's products use (for setting a list up)
  for (const [k, e] of usage) {
    const [at, value] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
    (usedByType[at] = usedByType[at] || []).push({ name: value, productCount: e.total });
    if (!ready.has(at) || listed.has(`${at}|${value.toLowerCase()}`)) continue;
    const part = partialByValue.get(k);
    (unlisted[at] = unlisted[at] || []).push({
      name: value, productCount: e.total - (part ? part.merged : 0), byType: e.byType, valueTotal: e.total,
      ...(part ? { partialMerge: { aliasId: part.alias.id, attributeId: part.alias.attributeId, into: part.alias.name, merged: part.merged } } : {}),
    });
  }
  for (const list of [...Object.values(unlisted), ...Object.values(usedByType)]) list.sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name));
  // Per product type: its lists, which exist yet, and — for one that
  // doesn't — what setting it up would start from.
  const totals = Object.fromEntries(typeTotals.map((r) => [r.type, r.n]));
  const scopes = {};
  for (const pt of PRODUCT_TYPES) {
    const sc = SCOPES[pt];
    scopes[pt] = {
      label: sc.label, one: sc.one, many: sc.many, productCount: totals[pt] || 0,
      groups: sc.groups.map((g) => {
        const at = attrTypeOf(pt, g.kind);
        const fb = fallbackType(at);
        return {
          kind: g.kind, type: at, label: g.label, one: g.one, ready: ready.has(at),
          count: rows.filter((r) => r.attributeType === at).length,
          fallback: fb, used: usedByType[at] || [],
          copy: fb ? rows.filter((r) => r.attributeType === fb).map((r) => r.name) : [],
        };
      }),
    };
  }
  res.json({
    data: rows.map((r) => {
      const e = usage.get(`${r.attributeType}|${r.name}`) || { total: 0, byType: {} };
      const tile = r.attributeType === 'shape' ? tileRows[String(r.id)] || null : null;
      const merged = mergedInto.get(Number(r.id)) || [];
      return {
        ...r, id: Number(r.id), enabled: r.enabled ? 1 : 0, productCount: e.total, byType: e.byType,
        merged, mergedCount: merged.reduce((n, m) => n + m.productCount, 0),
        ...(r.attributeType === 'shape' ? { homepage: { hidden: !!(tile && tile.hidden), sku: (tile && tile.sku) || '', mediaId: (tile && tile.mediaId) || null } } : {}),
      };
    }),
    unlisted,
    scopes,
    scopeSchema,
    merges: {
      ready: aliasSchema.ready, productIds: aliasSchema.productIds,
      migrationSql: aliasSchema.ready ? '' : ALIAS_MIGRATION_SQL,
      productIdsSql: aliasSchema.productIds ? '' : (aliasSchema.ready ? PRODUCT_IDS_SQL : ALIAS_MIGRATION_SQL),
    },
  });
}));

// Creates a product type's own list for the first time: { type, values }.
// Until then that type used the Diamonds list (lib/attributeScopes.js); the
// admin picks what it starts with (the values its products already use
// and/or a copy of the Diamonds list).
router.post('/setup', asyncRoute(async (req, res) => {
  const t = assertType((req.body || {}).type);
  if (t.productType === 'diamond') throw new ApiError(400, 'The Diamonds lists already exist.');
  await assertScopeWritable(t);
  const raw = Array.isArray((req.body || {}).values) ? req.body.values : null;
  if (!raw) throw new ApiError(400, 'values must be a list.');
  const seen = new Set();
  const values = [];
  for (const v of raw) {
    const name = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    values.push(name);
  }
  if (!values.length) throw new ApiError(400, 'Choose at least one value to start the list with.');
  if (values.length > 300) throw new ApiError(400, 'That is more values than a list can start with (300).');
  const created = await db.transaction(async (client) => {
    // Locks this list's rows so two admins can't set the same list up twice.
    const existing = (await client.query('SELECT id FROM product_attributes WHERE attribute_type = $1 FOR UPDATE', [t.type])).rows;
    if (existing.length) throw new ApiError(409, `${t.scope.label} already have their own ${t.group.label.toLowerCase()} list — refresh the page.`);
    for (const [i, name] of values.entries()) {
      await client.query('INSERT INTO product_attributes (attribute_type, name, sort_order, enabled) VALUES ($1, $2, $3, TRUE)', [t.type, name, i]);
    }
    return values.length;
  });
  resetScopes();
  await writeAudit({ actor: req.adminUser.full_name, action: `Created ${t.scope.label} ${t.group.label.toLowerCase()} list`, target: `${created} values`, module: 'Categories' });
  res.status(201).json({ data: { type: t.type, created } });
}));

// ── Merges (lib/attributeAliases.js) ─────────────────────────────────────
router.post('/merges/recheck', asyncRoute(async (req, res) => {
  resetAliasSchema(); resetAliases();
  res.json({ data: await getAliasSchema() });
}));
router.post('/scopes/recheck', asyncRoute(async (req, res) => {
  resetScopeSchema(); resetScopes();
  res.json({ data: await getScopeSchema() });
}));

// The stones carrying a value, for the merge dialog: details to decide by,
// and the current merge (if any) so it can be edited.
router.get('/value-products', asyncRoute(async (req, res) => {
  const type = String(req.query.type || '');
  const t = assertType(type);
  const value = String(req.query.value || '').slice(0, 120);
  if (!value) throw new ApiError(400, 'Choose a value.');
  const col = t.column;
  const [products, aliases] = await Promise.all([
    db.all(
      `SELECT p.id, p.sku, p.type, p.shape, p.color, p.clarity, p.weight_carat, p.certificate_authority, p.certificate_number,
              p.metal, p.stone_name, p.origin, p.total_price, p.status, p.visibility, p.created_at,
              to_jsonb(p) -> 'exclusive' AS exclusive, pt.enabled AS type_enabled, c.name AS category,
              (SELECT m.url FROM product_media m WHERE m.product_id = p.id AND m.kind = 'image' ORDER BY m.sort_order LIMIT 1) AS photo
       FROM products p JOIN product_types pt ON pt.key = p.type LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.${col} = $1 AND p.type = $2
       ORDER BY p.type, (p.status = 'active' AND p.visibility = 'visible') DESC, p.created_at DESC, p.id DESC
       LIMIT 1500`,
      [value, t.productType]
    ),
    loadAliases(),
  ]);
  const merge = aliases.find((a) => a.type === type && a.alias === value) || null;
  res.json({
    data: {
      type, value,
      products: products.map((p) => ({
        id: Number(p.id), sku: p.sku, type: p.type, shape: p.shape, color: p.color, clarity: p.clarity, weightCarat: p.weight_carat,
        certificateAuthority: p.certificate_authority, certificateNumber: p.certificate_number, metal: p.metal, stoneName: p.stone_name,
        origin: p.origin, category: p.category || '', totalPrice: p.total_price == null ? null : Number(p.total_price),
        live: p.status === 'active' && p.visibility === 'visible' && p.type_enabled === true,
        status: p.status, visibility: p.visibility, exclusive: p.exclusive === true,
        photo: p.photo ? toPublicMediaUrl(p.photo) : '', createdAt: p.created_at,
      })),
      merge: merge ? { id: merge.id, attributeId: merge.attributeId, into: merge.name, productIds: merge.productIds } : null,
    },
  });
}));

// null / absent = every product with the value (later ones included);
// otherwise only these products — kept to ones that really carry the value.
async function cleanProductIds(type, value, raw) {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) throw new ApiError(400, 'productIds must be a list.');
  const { productIds } = await getAliasSchema();
  if (!productIds) throw new ApiError(409, 'Merging only some stones needs one more small database update — the merge dialog shows the SQL.');
  const ids = [...new Set(raw.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (!ids.length) throw new ApiError(400, 'Tick at least one stone to merge.');
  const t = assertType(type);
  const rows = await db.all(`SELECT id FROM products WHERE id = ANY($1::bigint[]) AND ${t.column} = $2 AND type = $3`, [ids.map(String), value, t.productType]);
  if (!rows.length) throw new ApiError(400, `None of the ticked stones carry “${value}” any more — refresh and try again.`);
  return rows.map((r) => Number(r.id)).sort((a, b) => a - b);
}
async function mergedCount(type, value, productIds) {
  const t = assertType(type);
  const row = productIds
    ? await db.get(`SELECT COUNT(*)::int AS n FROM products WHERE ${t.column} = $1 AND type = $2 AND id = ANY($3::bigint[])`, [value, t.productType, productIds.map(String)])
    : await db.get(`SELECT COUNT(*)::int AS n FROM products WHERE ${t.column} = $1 AND type = $2`, [value, t.productType]);
  return row.n;
}

// Merge a product value into this entry: { alias, productIds? }. Products are
// not touched.
router.post('/:id/aliases', asyncRoute(async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) throw new ApiError(404, 'Attribute not found.');
  const { ready } = await getAliasSchema();
  if (!ready) throw new ApiError(409, 'Merging needs a one-time database update first — the Attributes page shows the SQL to run.');
  const attr = await db.get('SELECT * FROM product_attributes WHERE id = $1', [req.params.id]);
  if (!attr) throw new ApiError(404, 'Attribute not found.');
  const alias = String((req.body || {}).alias || '').trim().slice(0, 120);
  if (!alias) throw new ApiError(400, 'Choose the value to merge.');
  if (alias.toLowerCase() === attr.name.toLowerCase()) throw new ApiError(400, `That is already "${attr.name}".`);
  const listed = await db.get('SELECT name FROM product_attributes WHERE attribute_type = $1 AND lower(name) = lower($2)', [attr.attribute_type, alias]);
  if (listed) throw new ApiError(409, `"${listed.name}" is its own entry in this list. Delete or disable it first if it should count as "${attr.name}".`);
  const taken = await db.get(
    `SELECT a.name FROM attribute_aliases al JOIN product_attributes a ON a.id = al.attribute_id
     WHERE al.attribute_type = $1 AND lower(al.alias) = lower($2)`, [attr.attribute_type, alias]
  );
  if (taken) throw new ApiError(409, `"${alias}" is already merged into "${taken.name}". Change or un-merge it there.`);
  const productIds = await cleanProductIds(attr.attribute_type, alias, (req.body || {}).productIds);
  const { productIds: idsColumn } = await getAliasSchema();
  const row = await db.get(
    idsColumn
      ? 'INSERT INTO attribute_aliases (attribute_id, attribute_type, alias, product_ids) VALUES ($1, $2, $3, $4::bigint[]) RETURNING id'
      : 'INSERT INTO attribute_aliases (attribute_id, attribute_type, alias) VALUES ($1, $2, $3) RETURNING id',
    idsColumn ? [attr.id, attr.attribute_type, alias, productIds ? productIds.map(String) : null] : [attr.id, attr.attribute_type, alias]
  ).catch((err) => { if (err && err.code === '23505') throw new ApiError(409, `"${alias}" is already merged.`); throw err; });
  resetAliases();
  const n = await mergedCount(attr.attribute_type, alias, productIds);
  await writeAudit({
    actor: req.adminUser.full_name, action: `Merged ${attr.attribute_type}`,
    target: `${alias} → ${attr.name} (${productIds ? `${n} picked` : `all ${n}`} products)`, module: 'Categories',
  });
  res.status(201).json({ data: { id: Number(row.id), alias, into: attr.name, productCount: n, partial: !!productIds } });
}));

// Change a merge: where it shows ({ attributeId }) and/or which stones
// ({ productIds: null for all, or a list }).
router.put('/aliases/:aliasId', asyncRoute(async (req, res) => {
  if (!/^\d+$/.test(String(req.params.aliasId))) throw new ApiError(404, 'Merge not found.');
  const { ready, productIds: idsColumn } = await getAliasSchema();
  if (!ready) throw new ApiError(404, 'Merge not found.');
  const cur = (await loadAliases()).find((a) => a.id === Number(req.params.aliasId))
    || (resetAliases(), (await loadAliases()).find((a) => a.id === Number(req.params.aliasId)));
  if (!cur) throw new ApiError(404, 'Merge not found — it may already have been undone.');
  const b = req.body || {};
  let target = { id: cur.attributeId, name: cur.name };
  if (b.attributeId !== undefined && Number(b.attributeId) !== cur.attributeId) {
    const t = await db.get('SELECT id, name, attribute_type FROM product_attributes WHERE id = $1', [Number(b.attributeId) || 0]);
    if (!t || t.attribute_type !== cur.type) throw new ApiError(400, 'Choose where to show it.');
    if (t.name.toLowerCase() === cur.alias.toLowerCase()) throw new ApiError(400, `That is already "${t.name}".`);
    target = { id: Number(t.id), name: t.name };
  }
  const changeIds = b.productIds !== undefined;
  const productIds = changeIds ? await cleanProductIds(cur.type, cur.alias, b.productIds) : cur.productIds;
  if (changeIds && productIds && !idsColumn) throw new ApiError(409, 'Merging only some stones needs one more small database update.');
  await db.query(
    idsColumn
      ? 'UPDATE attribute_aliases SET attribute_id = $1, product_ids = $2::bigint[] WHERE id = $3'
      : 'UPDATE attribute_aliases SET attribute_id = $1 WHERE id = $3',
    idsColumn ? [target.id, productIds ? productIds.map(String) : null, cur.id] : [target.id, null, cur.id]
  );
  resetAliases();
  const n = await mergedCount(cur.type, cur.alias, productIds);
  await writeAudit({
    actor: req.adminUser.full_name, action: `Changed ${cur.type} merge`,
    target: `${cur.alias} → ${target.name} (${productIds ? `${n} picked` : `all ${n}`} products)`, module: 'Categories',
  });
  res.json({ data: { id: cur.id, alias: cur.alias, into: target.name, productCount: n, partial: !!productIds } });
}));

router.delete('/aliases/:aliasId', asyncRoute(async (req, res) => {
  if (!/^\d+$/.test(String(req.params.aliasId))) throw new ApiError(404, 'Merge not found.');
  const { ready } = await getAliasSchema();
  if (!ready) throw new ApiError(404, 'Merge not found.');
  const row = await db.get(
    `SELECT al.id, al.alias, al.attribute_type, a.name FROM attribute_aliases al JOIN product_attributes a ON a.id = al.attribute_id WHERE al.id = $1`,
    [req.params.aliasId]
  );
  if (!row) throw new ApiError(404, 'Merge not found — it may already have been undone.');
  await db.query('DELETE FROM attribute_aliases WHERE id = $1', [row.id]);
  resetAliases();
  await writeAudit({ actor: req.adminUser.full_name, action: `Un-merged ${row.attribute_type}`, target: `${row.alias} (from ${row.name})`, module: 'Categories' });
  res.json({ data: { removed: true, alias: row.alias } });
}));

// ── Shop by Shape homepage tiles (stored with the homepage section) ──────
async function shapeTiles() {
  const { rows, schemaReady } = await loadSectionRows({ fresh: true });
  if (!schemaReady) return {};
  const row = rows.get('shapePicker');
  const clean = sanitizeSettings(SECTION_BY_KEY.get('shapePicker'), row && row.settings, { includeHidden: true });
  return clean.tiles || {};
}
// Saves one shape's tile config, keeping every other key of the section's
// settings exactly as stored.
// Reads and locks the section row through the same transaction client, so
// two admins saving different shapes at once can't overwrite each other.
// (Call homepageSchemaReady() before opening the transaction.)
async function homepageSchemaReady() {
  const { schemaReady } = await loadSectionRows({ fresh: true });
  if (!schemaReady) throw new ApiError(409, 'Choosing a homepage preview stone needs the one-time Homepage database update first (Admin > Homepage shows the SQL).');
}
async function saveShapeTile(client, attributeId, tile) {
  const def = SECTION_BY_KEY.get('shapePicker');
  const row = (await client.query(`SELECT settings FROM homepage_sections WHERE key = 'shapePicker' FOR UPDATE`)).rows[0];
  const tiles = { ...(sanitizeSettings(def, row && row.settings, { includeHidden: true }).tiles || {}) };
  const clean = sanitizeSettings(def, { tiles: { [attributeId]: tile } }, { includeHidden: true }).tiles || {};
  if (clean[attributeId]) tiles[attributeId] = clean[attributeId];
  else delete tiles[attributeId];
  if (!row) {
    await client.query(
      `INSERT INTO homepage_sections (key, label, enabled, sort_order) VALUES ('shapePicker', $1, $2, $3) ON CONFLICT (key) DO NOTHING`,
      [def.label, def.defaultEnabled, 1]
    );
  }
  await client.query(
    `UPDATE homepage_sections SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{tiles}', $1::jsonb, true) WHERE key = 'shapePicker'`,
    [JSON.stringify(tiles)]
  );
}

// What the Edit Shape dialog needs to pick a homepage preview stone: the
// diamonds of this shape (or, with ?all=1, every diamond), photos first,
// each with its photos; plus which stone the homepage shows automatically.
router.get('/:id/preview-options', asyncRoute(async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) throw new ApiError(404, 'Attribute not found.');
  const attr = await db.get('SELECT * FROM product_attributes WHERE id = $1', [req.params.id]);
  if (!attr || attr.attribute_type !== 'shape') throw new ApiError(404, 'Shape not found.');
  const all = req.query.all === '1';
  const myAliases = (await loadAliases()).filter((a) => a.attributeId === Number(attr.id));
  const shapeNames = [attr.name, ...myAliases.filter((a) => !a.productIds).map((a) => a.alias)];
  const pickedIds = myAliases.filter((a) => a.productIds).flatMap((a) => a.productIds).map(String);
  const [products, tiles] = await Promise.all([
    db.all(
      `SELECT p.id, p.sku, p.type, p.shape, p.weight_carat, p.color, p.clarity, p.total_price, p.status, p.visibility, p.created_at,
              to_jsonb(p) -> 'exclusive' AS exclusive, pt.enabled AS type_enabled,
              (SELECT COALESCE(json_agg(json_build_object('id', m.id, 'url', m.url) ORDER BY m.sort_order), '[]'::json)
                 FROM product_media m WHERE m.product_id = p.id AND m.kind = 'image') AS photos
       FROM products p JOIN product_types pt ON pt.key = p.type
       WHERE p.type = 'diamond' ${all ? '' : 'AND (p.shape = ANY($1) OR p.id = ANY($2::bigint[]))'}
       ORDER BY (p.shape = ANY($1) OR p.id = ANY($2::bigint[])) DESC, (p.status = 'active' AND p.visibility = 'visible') DESC, p.created_at DESC, p.id DESC
       LIMIT 400`,
      [shapeNames, pickedIds]
    ),
    shapeTiles(),
  ]);
  const list = products.map((p) => {
    const live = p.status === 'active' && p.visibility === 'visible' && p.type_enabled === true;
    return {
      id: Number(p.id), sku: p.sku, shape: p.shape, weightCarat: p.weight_carat, color: p.color, clarity: p.clarity,
      totalPrice: p.total_price == null ? null : Number(p.total_price),
      live, exclusive: p.exclusive === true, createdAt: p.created_at,
      photos: (p.photos || []).map((m) => ({ id: Number(m.id), url: toPublicMediaUrl(m.url) })),
    };
  });
  // Mirrors the homepage's automatic choice (homepagePostgres.js).
  const inShape = (p) => shapeNames.includes(p.shape) || pickedIds.includes(String(p.id));
  const auto = list.find((p) => p.shape === attr.name && p.live && !p.exclusive && p.photos.length)
    || list.find((p) => inShape(p) && p.live && !p.exclusive && p.photos.length) || null;
  const tile = tiles[String(attr.id)] || {};
  res.json({
    data: {
      shape: attr.name, enabled: !!attr.enabled,
      liveCount: list.filter((p) => inShape(p) && p.live && !p.exclusive).length,
      shapeNames,
      homepage: { hidden: !!tile.hidden, sku: tile.sku || '', mediaId: tile.mediaId || null },
      autoSku: auto ? auto.sku : '',
      products: list,
    },
  });
}));

router.post('/', asyncRoute(async (req, res) => {
  const { attributeType, name } = req.body || {};
  await assertScopeWritable(assertType(attributeType));
  if (!name || !String(name).trim()) throw new ApiError(400, 'name is required.');
  const trimmed = String(name).trim().slice(0, 80);
  // name = ? COLLATE NOCASE (SQLite case-insensitive compare) -> LOWER(name) = LOWER($N).
  // The PostgreSQL schema already has the matching case-insensitive unique
  // index on (attribute_type, LOWER(name)) — confirmed read-only — so this
  // mirrors that same case-insensitivity at the application dup-check level.
  const dup = await db.get('SELECT id FROM product_attributes WHERE attribute_type = $1 AND LOWER(name) = LOWER($2)', [attributeType, trimmed]);
  if (dup) throw new ApiError(409, 'This value already exists.');
  const maxOrderRow = await db.get('SELECT COALESCE(MAX(sort_order), -1) AS m FROM product_attributes WHERE attribute_type = $1', [attributeType]);
  const inserted = await db.get(
    'INSERT INTO product_attributes (attribute_type, name, sort_order, enabled) VALUES ($1, $2, $3, TRUE) RETURNING id',
    [attributeType, trimmed, maxOrderRow.m + 1]
  );
  resetScopes();
  await writeAudit({ actor: req.adminUser.full_name, action: `Added ${attributeType}`, target: trimmed, module: 'Categories' });
  res.status(201).json({ data: { id: Number(inserted.id) } });
}));

router.put('/reorder', asyncRoute(async (req, res) => {
  const { attributeType, order } = req.body || {};
  assertType(attributeType);
  if (!Array.isArray(order) || !order.length) throw new ApiError(400, 'A non-empty order array is required.');
  const existing = await db.all('SELECT id FROM product_attributes WHERE attribute_type = $1', [attributeType]);
  const existingIds = new Set(existing.map((r) => Number(r.id)));
  if (order.length !== existing.length || !order.every((id) => existingIds.has(id))) {
    throw new ApiError(400, 'order must contain exactly this list\'s ids.');
  }
  // Single pooled client for the whole transaction, sequential writes only.
  await db.transaction(async (client) => {
    for (const [i, id] of order.entries()) {
      await client.query('UPDATE product_attributes SET sort_order = $1 WHERE id = $2', [i, id]);
    }
  });
  await writeAudit({ actor: req.adminUser.full_name, action: `Reordered ${attributeType}`, target: attributeType, module: 'Categories' });
  res.json({ data: { reordered: true } });
}));

// Body: name?, enabled?, sortOrder?, renameProducts? (also rename the value
// on every product using the old name — otherwise those products silently
// drop out of the filter and the homepage tile), homepage? (shapes only:
// { hidden, sku, mediaId } for the Shop by Shape tile).
router.put('/:id', asyncRoute(async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) throw new ApiError(404, 'Attribute not found.');
  const existing = await db.get('SELECT * FROM product_attributes WHERE id = $1', [req.params.id]);
  if (!existing) throw new ApiError(404, 'Attribute not found.');
  const { enabled, sortOrder, renameProducts, homepage } = req.body || {};
  const name = typeof (req.body || {}).name === 'string' ? req.body.name.trim().slice(0, 80) : null;
  if ((req.body || {}).name !== undefined && !name) throw new ApiError(400, 'Name is required.');
  const renamed = !!name && name !== existing.name;
  if (renamed) {
    const dup = await db.get(
      'SELECT id FROM product_attributes WHERE attribute_type = $1 AND LOWER(name) = LOWER($2) AND id != $3',
      [existing.attribute_type, name, existing.id]
    );
    if (dup) throw new ApiError(409, 'A value with this name already exists.');
  }
  if (homepage !== undefined && existing.attribute_type !== 'shape') throw new ApiError(400, 'Only shapes have a homepage tile.');
  if (homepage && homepage.sku) {
    const pick = await db.get('SELECT id FROM products WHERE sku = $1', [String(homepage.sku)]);
    if (!pick) throw new ApiError(400, `No product has SKU ${homepage.sku}.`);
    if (homepage.mediaId) {
      const m = await db.get(`SELECT id FROM product_media WHERE id = $1 AND product_id = $2 AND kind = 'image'`, [Number(homepage.mediaId) || 0, pick.id]);
      if (!m) throw new ApiError(400, 'That photo no longer belongs to the chosen stone — pick it again.');
    }
  }
  if (homepage !== undefined) await homepageSchemaReady();
  const scope = assertType(existing.attribute_type);
  const column = scope.column;
  const result = await db.transaction(async (client) => {
    await client.query(
      'UPDATE product_attributes SET name = COALESCE($1, name), enabled = COALESCE($2, enabled), sort_order = COALESCE($3, sort_order) WHERE id = $4',
      [name, enabled === undefined ? null : !!enabled, sortOrder === undefined ? null : sortOrder, existing.id]
    );
    let productsRenamed = 0;
    if (renamed && renameProducts === true) {
      // Only this list's product type: renaming a Gemstones shape never
      // touches diamonds or jewelry that happen to use the same word.
      const r = await client.query(`UPDATE products SET ${column} = $1, updated_at = NOW() WHERE ${column} = $2 AND type = $3`, [name, existing.name, scope.productType]);
      productsRenamed = r.rowCount || 0;
    }
    if (homepage !== undefined) {
      await saveShapeTile(client, String(existing.id), {
        hidden: homepage && homepage.hidden === true,
        sku: homepage && homepage.sku ? String(homepage.sku) : '',
        mediaId: homepage && homepage.mediaId ? Number(homepage.mediaId) : null,
      });
    }
    return { productsRenamed };
  });
  const what = renamed ? `${existing.name} → ${name}` : (name || existing.name);
  await writeAudit({
    actor: req.adminUser.full_name,
    action: `Updated ${existing.attribute_type}${result.productsRenamed ? ` (renamed on ${result.productsRenamed} products)` : ''}`,
    target: what, module: 'Categories',
  });
  res.json({ data: { updated: true, productsRenamed: result.productsRenamed } });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const existing = await db.get('SELECT * FROM product_attributes WHERE id = $1', [req.params.id]);
  if (!existing) throw new ApiError(404, 'Attribute not found.');
  const scope = assertType(existing.attribute_type);
  const inUseRow = await db.get(`SELECT COUNT(*) AS n FROM products WHERE ${scope.column} = $1 AND type = $2`, [existing.name, scope.productType]);
  if (Number(inUseRow.n) > 0) throw new ApiError(409, `${Number(inUseRow.n)} ${Number(inUseRow.n) === 1 ? scope.scope.one : scope.scope.many} still use this value.`);
  await db.query('DELETE FROM product_attributes WHERE id = $1', [existing.id]);
  resetScopes();
  await writeAudit({ actor: req.adminUser.full_name, action: `Removed ${existing.attribute_type}`, target: existing.name, module: 'Categories' });
  res.json({ data: { deleted: true } });
}));

module.exports = router;
