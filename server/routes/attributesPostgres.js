const express = require('express');
const db = require('../db/postgres');
const publicCache = require('../lib/publicCache');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const { aliasesByAttribute } = require('../lib/attributeAliases');
const { ALL_TYPES, PRODUCT_TYPES, attrTypeOf, effectiveType } = require('../lib/attributeScopes');

// PostgreSQL counterpart to server/routes/attributes.js (SQLite).
// Read-only, no writes.
//
// ?type=shape                 the Diamonds list (as always)
// ?type=shape&for=gemstone    the list that applies to gemstones: their own
//                             "gemstone:shape" list once it exists, else the
//                             Diamonds one (lib/attributeScopes.js)
// ?type=gemstone:shape        that exact list
// (no type)                   every list, each row tagged with attributeType

const router = express.Router();

// NOTE: `AS attributeType` must be double-quoted, same reasoning as
// categoriesPostgres.js — Postgres would otherwise fold it to `attributetype`.
router.get('/', asyncRoute(async (req, res) => {
  const { type } = req.query;
  const forType = req.query.for ? String(req.query.for) : '';
  if (type && !ALL_TYPES.includes(type)) throw new ApiError(400, 'Invalid attribute type.');
  if (forType && !PRODUCT_TYPES.includes(forType)) throw new ApiError(400, 'Invalid product type.');
  const listType = type && forType && !String(type).includes(':') ? await effectiveType(attrTypeOf(forType, type)) : type;
  const rows = listType
    ? await publicCache.all(
        'SELECT id, attribute_type AS "attributeType", name FROM product_attributes WHERE attribute_type = $1 AND enabled = TRUE ORDER BY sort_order, name',
        [listType]
      )
    : await publicCache.all(
        'SELECT id, attribute_type AS "attributeType", name FROM product_attributes WHERE enabled = TRUE ORDER BY attribute_type, sort_order, name'
      );
  // product_attributes.id is BIGINT -> pg returns it as a string; Number(...)
  // keeps the response shape identical to the SQLite version.
  // Merged into this entry (lib/attributeAliases.js), which the storefront
  // filters match as this entry: `aliases` = whole values, `aliasIds` =
  // individually picked products.
  const aliases = await aliasesByAttribute();
  res.json({
    data: rows.map((r) => {
      const a = aliases.get(Number(r.id)) || { values: [], ids: [] };
      return { ...r, id: Number(r.id), aliases: a.values, aliasIds: a.ids };
    }),
  });
}));

module.exports = router;
