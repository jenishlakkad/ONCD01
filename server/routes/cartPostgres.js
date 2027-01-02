const express = require('express');
const db = require('../db/postgres');
const { asyncRoute } = require('../middleware/errorHandler');
const requireCustomer = require('../middleware/requireCustomerPostgres');
const { PUBLIC_FROM, publicWhere, serializePublicRows } = require('../lib/publicProducts');

// The signed-in customer's Inquiry Cart — ONE cart per account, the same on
// every device and browser they sign in on (cart_items, one row per SKU).
// Guests keep their cart in the browser only (utils/cart.js); when they sign
// in, that cart is merged into the account's (POST /merge).
//
// Changes are sent one at a time (add / set quantity / remove / clear)
// rather than as a whole-cart replace, so one device can never wipe out
// what another device added in the meantime. Every call answers with the
// full, current cart.
//
// Product details are filled in from the live catalog for THIS viewer:
// same visibility and price-masking rules as every storefront page
// (lib/publicProducts.js) — a stored price label is never returned for an
// item whose price this customer may not see right now.

const router = express.Router();
router.use(requireCustomer);

const MAX_ITEMS = 100;
const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const cleanQty = (v) => Math.max(1, Math.min(99, Math.round(Number(v) || 1)));
const cleanItem = (it) => ({
  sku: clean(it && it.sku, 64),
  name: clean(it && it.name, 300) || null,
  priceLabel: clean(it && it.priceLabel, 120) || null,
  qty: cleanQty(it && it.qty),
});

async function loadCart(req) {
  const rows = await db.all(
    'SELECT sku, name, price_label, qty FROM cart_items WHERE customer_id = $1 ORDER BY id',
    [req.customer.id]
  );
  const bySku = new Map();
  if (rows.length) {
    const skus = [...new Set(rows.map((r) => r.sku.toUpperCase()))];
    const productRows = await db.all(
      `SELECT p.* ${PUBLIC_FROM} WHERE ${await publicWhere(req)} AND UPPER(p.sku) = ANY($1::text[])`,
      [skus]
    );
    for (const p of await serializePublicRows(req, productRows)) bySku.set(String(p.sku).toUpperCase(), p);
  }
  return {
    customerId: req.customer.id,
    items: rows.map((r) => {
      const product = bySku.get(r.sku.toUpperCase()) || null;
      let priceLabel = r.price_label || null;
      // Price hidden for this viewer now → let the page show the masked
      // label for the product. Added as a guest (no figure in the label) and
      // the price is visible now → let the page show the real price.
      if (product && (!product.priceVisible || (priceLabel && !/\d/.test(priceLabel)))) priceLabel = null;
      return { sku: r.sku, name: r.name, priceLabel, qty: r.qty, product };
    }),
  };
}

// Insert or update one line. mode 'add' adds to an existing quantity,
// 'set' replaces it, 'max' keeps the larger (used when merging, so the
// same guest cart merged twice never doubles up).
// With `limit`, a SKU not yet in the cart is only added while the cart holds
// fewer than `limit` lines. Returns whether a row was written.
async function upsert(client, customerId, it, mode, limit) {
  const qtyExpr = mode === 'add' ? 'LEAST(99, cart_items.qty + EXCLUDED.qty)'
    : mode === 'max' ? 'GREATEST(cart_items.qty, EXCLUDED.qty)'
      : 'EXCLUDED.qty';
  // A fresh add carries the newest name (chosen metal) and price label; a
  // merge keeps what the account already had for that piece.
  const pick = (col) => (mode === 'max' ? `COALESCE(cart_items.${col}, EXCLUDED.${col})` : `COALESCE(EXCLUDED.${col}, cart_items.${col})`);
  const room = limit ? `WHERE EXISTS (SELECT 1 FROM cart_items WHERE customer_id = $1 AND sku = $2)
       OR (SELECT COUNT(*) FROM cart_items WHERE customer_id = $1) < ${Number(limit)}` : '';
  const r = await client.query(
    `INSERT INTO cart_items (customer_id, sku, name, price_label, qty)
     SELECT $1::bigint, $2::text, $3::text, $4::text, $5::int ${room}
     ON CONFLICT (customer_id, sku) DO UPDATE SET
       name = ${pick('name')}, price_label = ${pick('price_label')},
       qty = ${qtyExpr}, updated_at = NOW()
     RETURNING id`,
    [customerId, it.sku, it.name, it.priceLabel, it.qty]
  );
  return r.rows.length > 0;
}

router.get('/', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await loadCart(req) });
}));

// Add one item (or more of it).   body: { sku, name, priceLabel, qty, mode: 'add'|'set' }
router.post('/items', asyncRoute(async (req, res) => {
  const it = cleanItem(req.body);
  if (!it.sku) return res.status(400).json({ error: 'Missing SKU.' });
  const mode = (req.body || {}).mode === 'set' ? 'set' : 'add';
  // One statement: a new SKU goes in only while the cart has room.
  const done = await upsert(db, req.customer.id, it, mode, MAX_ITEMS);
  if (!done) return res.status(409).json({ error: `Your cart can hold up to ${MAX_ITEMS} pieces.`, data: await loadCart(req) });
  res.json({ data: await loadCart(req) });
}));

// Change the quantity of an item already in the cart.   body: { qty }
router.patch('/items/:sku', asyncRoute(async (req, res) => {
  await db.query(
    'UPDATE cart_items SET qty = $3, updated_at = NOW() WHERE customer_id = $1 AND sku = $2',
    [req.customer.id, clean(req.params.sku, 64), cleanQty((req.body || {}).qty)]
  );
  res.json({ data: await loadCart(req) });
}));

router.delete('/items/:sku', asyncRoute(async (req, res) => {
  await db.query('DELETE FROM cart_items WHERE customer_id = $1 AND sku = $2', [req.customer.id, clean(req.params.sku, 64)]);
  res.json({ data: await loadCart(req) });
}));

// Empty the cart (Clear all, or after the inquiry is sent).
router.delete('/', asyncRoute(async (req, res) => {
  await db.query('DELETE FROM cart_items WHERE customer_id = $1', [req.customer.id]);
  res.json({ data: await loadCart(req) });
}));

// Bring a browser's cart into the account (right after signing in, or to
// re-send changes that couldn't reach the server). Nothing is removed; an
// item already in the account keeps the larger quantity.   body: { items }
router.post('/merge', asyncRoute(async (req, res) => {
  const items = (Array.isArray((req.body || {}).items) ? req.body.items : []).map(cleanItem).filter((i) => i.sku);
  await db.transaction(async (client) => {
    for (const it of items.slice(0, MAX_ITEMS)) await upsert(client, req.customer.id, it, 'max', MAX_ITEMS);
  });
  res.json({ data: await loadCart(req) });
}));

// Older pages (still open in a tab from before this change) send their
// whole cart here after every change. It used to replace the account's
// cart, which let one device wipe another's; it now only adds/updates what
// it's given and never deletes — removals go through DELETE /items/:sku.
router.put('/', asyncRoute(async (req, res) => {
  const items = (Array.isArray((req.body || {}).items) ? req.body.items : []).map(cleanItem).filter((i) => i.sku).slice(0, MAX_ITEMS);
  await db.transaction(async (client) => {
    for (const it of items) await upsert(client, req.customer.id, it, 'set', MAX_ITEMS);
  });
  res.json({ data: { saved: true, count: items.length } });
}));

module.exports = router;
