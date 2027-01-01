const express = require('express');
const db = require('../db/postgres');
const publicCache = require('../lib/publicCache');
const { loadTypeVisibility, hrefAllowed } = require('../lib/productTypeVisibility');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const { toPublicMediaUrl } = require('../lib/mediaUrl');
const { PUBLIC_FROM, publicWhere, loadPriceContext, serializePublicRows } = require('../lib/publicProducts');
const { isMemberId, sessionCustomerId, onlyExclusiveSql, collectionLabels } = require('../lib/exclusive');
const { PICKERS, PICKER_KEYS, loadCatalog, buildSource, matchTable, applyOrder } = require('../lib/shopTiles');
const { getMergedSections, isExpired, stripHidden } = require('../lib/homepageSections');

const router = express.Router();

// Per-visitor answers (signed-in state, prices, the Exclusive Collection):
// never stored by a shared cache.
router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

// The members-only section (lib/exclusive.js). It is removed from every
// answer a non-member gets — not merely switched off — so nothing in the
// homepage data hints that it exists.
const MEMBER_SECTION = 'exclusive';

const PRODUCT_TYPES = ['diamond', 'jewelry', 'gemstone'];
// Sections that only ever show one catalog, and sections whose admin
// settings can narrow them to one catalog (settings.type).
const TYPE_SECTIONS = { shapePicker: 'diamond', jewelryPicker: 'jewelry', gemPicker: 'gemstone', gemHighlights: 'gemstone' };
const SINGLE_TYPE_FILTER_SECTIONS = ['featured', 'favorites'];
// Home grids are at most 5 columns wide (see Home.dc.html's column logic),
// so `rows` settings translate to at most rows * 5 products.
const MAX_COLUMNS = 5;
const HAS_MEDIA = 'EXISTS (SELECT 1 FROM product_media m WHERE m.product_id = p.id)';
const NEWSLETTER_SUBJECT = 'Newsletter subscription';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Cards only ever show the first image (and first video on hover), so the
// homepage doesn't ship every photo of every product.
function trimMedia(product) {
  const media = product.media || [];
  const image = media.find((m) => m.kind === 'image');
  const video = media.find((m) => m.kind === 'video');
  return { ...product, media: [image, video].filter(Boolean) };
}

// Serializes the rows of several lists in one enrichment pass (3 batch
// queries total, not 3 per list), returning a sku -> product dictionary.
async function serializeAll(req, rowLists, priceContext) {
  const byId = new Map();
  for (const rows of rowLists) for (const r of rows) byId.set(String(r.id), r);
  const products = await serializePublicRows(req, [...byId.values()], priceContext);
  const bySku = {};
  for (const p of products) bySku[p.sku] = trimMedia(p);
  return bySku;
}

router.get('/', asyncRoute(async (req, res) => {
  // Independent reads, run together — each is a full network round trip to
  // the database, so running them one after another multiplied page latency.
  const [slides, { sections: mergedSections }, blockRows, collections, whyUs, vis, member] = await Promise.all([
    publicCache.all(
      `SELECT id, title, kicker, sub, cta, href, image_url AS "imageUrl", sort_order AS "sortOrder"
       FROM homepage_slides WHERE enabled = true ORDER BY sort_order`
    ),
    getMergedSections(),
    publicCache.all(`SELECT key, kicker, title, body, cta, href, image_url AS "imageUrl" FROM content_blocks WHERE page = 'home' ORDER BY sort_order`),
    publicCache.all(`SELECT key, title, description, href, image_url AS "imageUrl" FROM homepage_collections ORDER BY sort_order`),
    publicCache.all(`SELECT title, description FROM why_us_bullets WHERE page = 'home' AND enabled = true ORDER BY sort_order`),
    loadTypeVisibility(),
    isMemberId(sessionCustomerId(req)),
  ]);
  // Hidden settings (e.g. which stone previews each shape) stay server-side.
  const allSections = (member ? mergedSections : mergedSections.filter((s) => s.key !== MEMBER_SECTION)).map(stripHidden);
  // Nothing on the homepage may lead into a catalog switched off in
  // Admin > Product Types: slides, blocks, collection cards and section
  // buttons pointing at one are dropped, and sections that only ever show
  // one catalog are switched off with it.
  const allowed = (href) => hrefAllowed(href, vis);
  const sectionList = allSections.map((s) => {
    const onlyType = TYPE_SECTIONS[s.key];
    const filterType = s.settings && s.settings.type;
    const typeOff = (onlyType && vis[onlyType] === false)
      || (SINGLE_TYPE_FILTER_SECTIONS.includes(s.key) && filterType && filterType !== 'all' && vis[filterType] === false);
    // An offer whose end date has passed hides itself.
    const out = typeOff || isExpired(s.settings) ? { ...s, enabled: false } : s;
    return out.ctaHref && !allowed(out.ctaHref) ? { ...out, ctaHref: '', ctaLabel: '' } : out;
  });
  // Legacy key -> enabled map, kept alongside the richer sectionList.
  const sections = {};
  for (const s of sectionList) sections[s.key] = s.enabled;
  const blocks = {};
  for (const r of blockRows) if (allowed(r.href)) blocks[r.key] = { ...r, imageUrl: toPublicMediaUrl(r.imageUrl) };

  res.json({
    data: {
      slides: slides.filter((s) => allowed(s.href)).map((s) => ({ ...s, id: Number(s.id), imageUrl: toPublicMediaUrl(s.imageUrl) })),
      sections,
      sectionList,
      blocks,
      collections: collections.filter((c) => vis[c.key] !== false && allowed(c.href)).map((c) => ({ ...c, imageUrl: toPublicMediaUrl(c.imageUrl) })),
      productTypes: vis,
      whyUs,
    },
  });
}));

// Every product list the homepage needs, built server-side from each
// section's admin settings — a few KB instead of downloading the whole
// catalog to the browser. Disabled sections are skipped entirely.
router.get('/feed', asyncRoute(async (req, res) => {
  const [{ sections }, visibleWhere, exclusiveWhere, member] = await Promise.all([
    getMergedSections(), publicWhere(req), onlyExclusiveSql(req), isMemberId(sessionCustomerId(req)),
  ]);
  // Every list and count below sees exactly what THIS visitor may see.
  const PUBLIC_WHERE = visibleWhere;
  const cfg = {};
  for (const s of sections) cfg[s.key] = s;
  const on = (key) => cfg[key] && cfg[key].enabled;
  // Only needed at serialization time, so it loads alongside the lists
  // below instead of adding its own round trip in front of them.
  const priceContextP = loadPriceContext(req);

  // Collection counts and "new since your last visit" come from this one
  // grouped query.
  const sinceDate = req.query.since ? new Date(String(req.query.since)) : null;
  const hasSince = !!sinceDate && !Number.isNaN(sinceDate.getTime());
  // A first visit's counts are the same for everyone (remembered); "new
  // since your last visit" depends on that visitor's last visit.
  const countsP = (hasSince ? db.all : publicCache.all)(
    `SELECT p.type, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE p.created_at > $1)::int AS n_since
     ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} GROUP BY p.type`,
    [hasSince ? sinceDate.toISOString() : '9999-12-31T00:00:00Z']
  );

  // All product lists in ONE query (UNION ALL of per-list subqueries,
  // tagged with list_name/list_pos): each extra parallel query can force the
  // pool to open a fresh database connection, which costs far more than the
  // queries themselves.
  const params = [];
  const P = (value) => { params.push(value); return '$' + params.length; };
  // "Photos first" ranks products that have a photo ahead of those that
  // don't, instead of filtering the photo-less ones out: a filter emptied
  // whole sections (and the Gemstones tab) whenever a product type had no
  // photos uploaded yet.
  const photoFirst = (on) => (on ? `(CASE WHEN ${HAS_MEDIA} THEN 0 ELSE 1 END), ` : '');
  const ctes = [];
  const parts = [];
  if (on('featured')) {
    const s = cfg.featured.settings;
    // Starring a product bumps updated_at, so the latest pick leads.
    parts.push(`(SELECT p.*, 'featured'::text AS list_name,
        ROW_NUMBER() OVER (ORDER BY ${photoFirst(s.photosOnly)}p.updated_at DESC NULLS LAST, p.created_at DESC, p.id DESC)::int AS list_pos
      ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.featured = TRUE${s.type !== 'all' ? ` AND p.type = ${P(s.type)}` : ''}
      ORDER BY list_pos LIMIT ${P(s.limit)})`);
  }
  if (on('newArrivals')) {
    const s = cfg.newArrivals.settings;
    parts.push(`(SELECT * FROM (SELECT p.*, 'arrivals'::text AS list_name,
        ROW_NUMBER() OVER (PARTITION BY p.type ORDER BY ${photoFirst(s.photosOnly)}p.created_at DESC, p.id DESC)::int AS list_pos
      ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE}) per_type WHERE per_type.list_pos <= ${P(s.rows * MAX_COLUMNS)})`);
  }
  // Ranked by distinct inquiries inside the chosen window, then all-time
  // inquiries — only products that were genuinely requested at least once
  // can ever appear here (inner join on the request counts).
  if (on('favorites')) {
    const s = cfg.favorites.settings;
    ctes.push(`all_time AS (
        SELECT ii.product_id, COUNT(DISTINCT ii.inquiry_id)::int AS n_all
        FROM inquiry_items ii WHERE ii.product_id IS NOT NULL GROUP BY ii.product_id
      ), in_window AS (
        SELECT ii.product_id, COUNT(DISTINCT ii.inquiry_id)::int AS n_window
        FROM inquiry_items ii JOIN inquiries i ON i.id = ii.inquiry_id
        WHERE ii.product_id IS NOT NULL AND i.created_at >= NOW() - make_interval(days => ${P(s.days)}::int)
        GROUP BY ii.product_id
      )`);
    parts.push(`(SELECT p.*, 'requested'::text AS list_name,
        ROW_NUMBER() OVER (ORDER BY ${photoFirst(s.photosOnly)}COALESCE(w.n_window, 0) DESC, a.n_all DESC, p.created_at DESC, p.id DESC)::int AS list_pos
      FROM all_time a JOIN products p ON p.id = a.product_id JOIN product_types pt ON pt.key = p.type
      LEFT JOIN in_window w ON w.product_id = p.id
      WHERE ${PUBLIC_WHERE}${s.type !== 'all' ? ` AND p.type = ${P(s.type)}` : ''}
      ORDER BY list_pos LIMIT ${P(s.limit)})`);
  }
  if (on('gemHighlights')) {
    const s = cfg.gemHighlights.settings;
    parts.push(`(SELECT p.*, 'gems'::text AS list_name,
        ROW_NUMBER() OVER (ORDER BY ${photoFirst(s.photosOnly)}p.created_at DESC, p.id DESC)::int AS list_pos
      ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.type = 'gemstone'
      ORDER BY list_pos LIMIT ${P(s.rows * MAX_COLUMNS)})`);
  }
  // "Shop by" rows (lib/shopTiles.js): Shop Diamonds by Shape, Shop Jewelry
  // by Type, Shop Gemstones by Stone. EVERY enabled entry of the row's
  // source, in its admin order (or the order set in Admin > Homepage).
  // Each tile shows the piece the admin picked for it when this visitor may
  // see it, otherwise the newest visible piece in it with a photo
  // (preferring pieces carrying the tile's own value over merged ones); the
  // storefront draws an icon when there's none. Counts include merged values.
  const pickers = PICKER_KEYS.filter((k) => on(k));
  const sources = {};
  if (pickers.length) {
    const catalog = await loadCatalog();
    for (const k of pickers) sources[k] = buildSource(k, cfg[k].settings.source, catalog);
  }
  const cparams = [];
  const CP = (value) => { cparams.push(value); return '$' + cparams.length; };
  const countParts = [];
  const pickSkus = new Set();
  const pickMediaIds = new Set();
  for (const k of pickers) {
    const productType = PICKERS[k].productType;
    const src = sources[k];
    const m = matchTable(src, P);
    if (m) {
      parts.push(`(SELECT DISTINCT ON (m.pos) p.*, ${P('tile:' + k)}::text AS list_name, m.pos::int AS list_pos
        ${PUBLIC_FROM} JOIN ${m.table} ON ${m.on}
        WHERE ${PUBLIC_WHERE} AND p.type = '${productType}' AND ${HAS_MEDIA}
        ORDER BY m.pos, m.own DESC, p.created_at DESC, p.id DESC)`);
      const cm = matchTable(src, CP);
      countParts.push(`(SELECT ${CP(k)}::text AS picker, m.pos::int AS pos, COUNT(DISTINCT p.id)::int AS n
        ${PUBLIC_FROM} JOIN ${cm.table} ON ${cm.on}
        WHERE ${PUBLIC_WHERE} AND p.type = '${productType}' GROUP BY m.pos)`);
    }
    for (const t of Object.values(cfg[k].settings.tiles || {})) {
      if (t.sku && !t.hidden) { pickSkus.add(t.sku); if (t.mediaId) pickMediaIds.add(String(t.mediaId)); }
    }
  }
  if (pickSkus.size) {
    parts.push(`(SELECT p.*, 'tilepick'::text AS list_name, 0 AS list_pos
      ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.sku = ANY(${P([...pickSkus])}))`);
  }
  const tileCountsP = countParts.length ? publicCache.all(countParts.join(' UNION ALL '), cparams) : Promise.resolve([]);
  const pickMediaP = pickMediaIds.size
    ? publicCache.all(`SELECT id, product_id, kind, url, sort_order AS "sortOrder", crop FROM product_media WHERE id = ANY($1::bigint[]) AND kind = 'image'`, [[...pickMediaIds]])
    : Promise.resolve([]);
  // Members only: the newest Exclusive Collection pieces (the condition is
  // empty for everyone else, and the key is left out of their answer).
  if (member && on(MEMBER_SECTION)) {
    const s = cfg[MEMBER_SECTION].settings;
    parts.push(`(SELECT p.*, 'exclusive'::text AS list_name,
        ROW_NUMBER() OVER (ORDER BY ${photoFirst(s.photosOnly)}p.created_at DESC, p.id DESC)::int AS list_pos
      ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE}${exclusiveWhere}
      ORDER BY list_pos LIMIT ${P(s.rows * MAX_COLUMNS)})`);
  }
  const memberCountsP = member
    ? db.all(`SELECT p.type, COUNT(*)::int AS n ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE}${exclusiveWhere} GROUP BY p.type`)
    : Promise.resolve(null);
  // The lists are the same for everyone who may see the same pieces (that
  // condition is part of the query): remembered briefly (lib/publicCache.js).
  const listsP = parts.length
    ? publicCache.all(`${ctes.length ? 'WITH ' + ctes.join(', ') + ' ' : ''}${parts.join(' UNION ALL ')}`, params)
    : Promise.resolve([]);

  const [countRows, listRows, priceContext, memberCounts, tileCounts, pickMedia] = await Promise.all([countsP, listsP, priceContextP, memberCountsP, tileCountsP, pickMediaP]);
  const list = (name) => listRows.filter((r) => r.list_name === name);
  const byPos = (a, b) => a.list_pos - b.list_pos;
  const featuredRows = list('featured').sort(byPos);
  const arrivalRows = list('arrivals').sort((a, b) => (new Date(b.created_at) - new Date(a.created_at)) || (Number(b.id) - Number(a.id)));
  const requestedRows = list('requested').sort(byPos);
  const gemRows = list('gems').sort(byPos);
  const exclusiveRows = list('exclusive').sort(byPos);
  const tilePicks = list('tilepick');
  const tileReps = listRows.filter((r) => String(r.list_name).startsWith('tile:'));

  const products = await serializeAll(req, [featuredRows, arrivalRows, requestedRows, gemRows, exclusiveRows, tileReps, tilePicks], priceContext);

  const byType = { diamond: 0, jewelry: 0, gemstone: 0 };
  const newSince = hasSince ? { total: 0, byType: { diamond: 0, jewelry: 0, gemstone: 0 } } : null;
  for (const r of countRows) {
    byType[r.type] = (byType[r.type] || 0) + r.n;
    if (newSince) { newSince.byType[r.type] = (newSince.byType[r.type] || 0) + r.n_since; newSince.total += r.n_since; }
  }

  const arrivalsPerType = on('newArrivals') ? cfg.newArrivals.settings.rows * MAX_COLUMNS : 0;
  const newArrivals = { all: arrivalRows.slice(0, arrivalsPerType).map((r) => r.sku) };
  for (const t of PRODUCT_TYPES) newArrivals[t] = arrivalRows.filter((r) => r.type === t).map((r) => r.sku);

  const pickBySku = new Map(tilePicks.map((r) => [r.sku, r]));
  const mediaById = new Map(pickMedia.map((m) => [Number(m.id), m]));
  const tileRows = {};
  for (const k of pickers) {
    const st = cfg[k].settings;
    const src = sources[k];
    const reps = new Map(tileReps.filter((r) => r.list_name === 'tile:' + k).map((r) => [r.list_pos, r]));
    const counts = new Map(tileCounts.filter((r) => r.picker === k).map((r) => [r.pos, r.n]));
    const hideEmpty = (k === 'shapePicker' ? st.emptyShapes : st.emptyTiles) === 'hide';
    const tiles = src.tiles.map((tile, pos) => {
      const t = (st.tiles || {})[tile.key] || {};
      if (t.hidden) return null;
      const count = counts.get(pos) || 0;
      if (!count && hideEmpty) return null;
      // The admin's pick only counts when it is this row's kind of product.
      const pickedRow = t.sku ? pickBySku.get(t.sku) : null;
      const picked = pickedRow && pickedRow.type === PICKERS[k].productType ? pickedRow : null;
      const rep = picked || reps.get(pos) || null;
      // The admin's chosen photo of the chosen piece, when it still belongs to it.
      const m = picked && t.mediaId ? mediaById.get(t.mediaId) : null;
      const media = m && Number(m.product_id) === Number(picked.id)
        ? [{ id: Number(m.id), kind: 'image', url: toPublicMediaUrl(m.url), sortOrder: m.sortOrder, crop: m.crop ? JSON.parse(m.crop) : null }]
        : null;
      return { key: tile.key, name: tile.name, ...(tile.group ? { group: tile.group } : {}), count, sku: rep ? rep.sku : null, ...(media ? { media } : {}) };
    }).filter(Boolean);
    tileRows[k] = { source: src.source, param: src.param, tiles: applyOrder(tiles, st.order) };
  }
  // Shapes keep their original shape ({ name, count, sku, media? }).
  const shapeTiles = tileRows.shapePicker ? tileRows.shapePicker.tiles.map(({ key, ...t }) => t) : [];

  // Only a member's answer has this key at all.
  let exclusive;
  if (memberCounts) {
    const byTypeX = { diamond: 0, jewelry: 0, gemstone: 0 };
    for (const r of memberCounts) byTypeX[r.type] = r.n;
    const labels = await collectionLabels();
    exclusive = {
      skus: exclusiveRows.map((r) => r.sku),
      counts: { ...byTypeX, total: byTypeX.diamond + byTypeX.jewelry + byTypeX.gemstone },
      href: labels.href,
    };
  }

  res.json({
    data: {
      products,
      featured: featuredRows.map((r) => r.sku),
      newArrivals,
      mostRequested: requestedRows.map((r) => r.sku),
      gemHighlights: gemRows.map((r) => r.sku),
      shapeTiles, jewelryTiles: tileRows.jewelryPicker || null, gemTiles: tileRows.gemPicker || null,
      counts: { byType },
      newSince,
      ...(exclusive ? { exclusive } : {}),
    },
  });
}));

// --- Personal modules: Recently Viewed + Recommended for You ---

function skuList(value, max) {
  const raw = Array.isArray(value) ? value : (value ? [value] : []);
  return [...new Set(raw.map((v) => String(v).trim().slice(0, 80)).filter(Boolean))].slice(0, max);
}

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const same = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();

// How alike a candidate is to one seed product. Shape/category/stone are
// what buyers actually browse by, so they dominate; finer attributes only
// break ties. Zero means "nothing in common beyond the product type".
function similarity(seed, c) {
  if (seed.type !== c.type) return 0;
  let score = 0;
  if (c.type === 'diamond') {
    if (same(seed.shape, c.shape)) score += 3;
    if (same(seed.color, c.color)) score += 1;
    const sw = num(seed.weight_carat); const cw = num(c.weight_carat);
    if (sw && cw && Math.abs(sw - cw) / sw <= 0.25) score += 1;
  } else if (c.type === 'jewelry') {
    if (seed.subcategory_id && same(seed.subcategory_id, c.subcategory_id)) score += 3;
    if (seed.category_id && same(seed.category_id, c.category_id)) score += 2;
    if (same(seed.metal, c.metal)) score += 1;
    if (same(seed.stone_name, c.stone_name)) score += 1;
  } else {
    if (same(seed.stone_name, c.stone_name)) score += 3;
    if (same(seed.color, c.color)) score += 1;
    if (same(seed.shape, c.shape)) score += 1;
  }
  return score;
}

// viewed / cart / saved are SKU lists the browser already holds (recently
// viewed lives in localStorage, the cart too, saved items come from the
// customer's own saved-items call) — nothing here is stored server-side.
router.get('/personal', asyncRoute(async (req, res) => {
  const viewed = skuList(req.query.viewed, 12);
  const cart = skuList(req.query.cart, 12);
  const saved = skuList(req.query.saved, 12);
  const seedSkus = [...new Set([...viewed, ...cart, ...saved])];
  if (!seedSkus.length) return res.json({ data: { products: {}, recentlyViewed: [], recommended: [] } });

  const PUBLIC_WHERE = await publicWhere(req);
  const [{ sections }, seedRows, priceContext] = await Promise.all([
    getMergedSections(),
    db.all(`SELECT p.* ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.sku = ANY($1)`, [seedSkus]),
    loadPriceContext(req),
  ]);
  const cfg = {};
  for (const s of sections) cfg[s.key] = s;
  const seedBySku = new Map(seedRows.map((r) => [r.sku, r]));

  let recommendedRows = [];
  const recommended = [];
  if (cfg.recommended && cfg.recommended.enabled && seedRows.length) {
    const limit = cfg.recommended.settings.rows * MAX_COLUMNS;
    // Most recently viewed counts most; cart and saved items are strong
    // signals regardless of when they were added.
    const seeds = seedSkus.filter((s) => seedBySku.has(s)).map((sku) => {
      const vi = viewed.indexOf(sku);
      const weight = cart.includes(sku) || saved.includes(sku) ? 1 : Math.pow(0.85, Math.max(0, vi));
      return { row: seedBySku.get(sku), weight };
    });
    const types = [...new Set(seeds.map((s) => s.row.type))];
    // Full rows up front (a few hundred at most) so the picks below don't
    // need a second round trip to load what they'll display.
    const candidates = await db.all(
      `SELECT p.* ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.type = ANY($1) AND NOT (p.sku = ANY($2)) AND ${HAS_MEDIA}`,
      [types, seedSkus]
    );
    const scored = candidates.map((c) => {
      let best = 0; let basedOn = null;
      for (const s of seeds) {
        const score = similarity(s.row, c) * s.weight;
        if (score > best) { best = score; basedOn = s.row.sku; }
      }
      return { c, score: best, basedOn };
    });
    // Each candidate belongs to the seed it most resembles; seeds then take
    // turns (most recent first) so one heavily-matched item — jewelry
    // categories score higher than diamond shapes — can't crowd out the rest.
    const groups = new Map();
    for (const x of scored) {
      if (x.score < 2) continue;
      if (!groups.has(x.basedOn)) groups.set(x.basedOn, []);
      groups.get(x.basedOn).push(x);
    }
    for (const g of groups.values()) g.sort((a, b) => (b.score - a.score) || (new Date(b.c.created_at) - new Date(a.c.created_at)));
    const seedOrder = seeds.map((s) => s.row.sku).filter((sku) => groups.has(sku));
    const similar = [];
    for (let round = 0; similar.length < limit; round++) {
      const before = similar.length;
      for (const sku of seedOrder) {
        const pick = groups.get(sku)[round];
        if (pick && similar.length < limit) similar.push(pick);
      }
      if (similar.length === before) break;
    }
    // Not enough close matches: top up with the newest pieces of the same
    // product types, labeled as such rather than passed off as "similar".
    const picked = new Set(similar.map((x) => x.c.sku));
    const topUp = scored.filter((x) => !picked.has(x.c.sku))
      .sort((a, b) => new Date(b.c.created_at) - new Date(a.c.created_at))
      .slice(0, Math.max(0, limit - similar.length));
    for (const x of similar) recommended.push({ sku: x.c.sku, basedOn: x.basedOn, reason: 'similar' });
    for (const x of topUp) recommended.push({ sku: x.c.sku, basedOn: null, reason: 'new' });
    recommendedRows = [...similar, ...topUp].map((x) => x.c);
  }

  const products = await serializeAll(req, [seedRows, recommendedRows], priceContext);
  const recentLimit = cfg.recentlyViewed ? cfg.recentlyViewed.settings.limit : 10;
  res.json({
    data: {
      products,
      recentlyViewed: viewed.filter((sku) => products[sku]).slice(0, recentLimit),
      recommended: recommended.filter((r) => products[r.sku]),
    },
  });
}));

// --- Newsletter signup ---
// Lands in the existing Contact Messages inbox (no extra table needed);
// a repeat signup for the same address is accepted but not duplicated.
const signupHits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (signupHits.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  recent.push(now);
  signupHits.set(ip, recent);
  if (signupHits.size > 5000) signupHits.clear();
  return recent.length > 5;
}

router.post('/newsletter', asyncRoute(async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase().slice(0, 254);
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'Please enter a valid email address.');
  // app.js doesn't set 'trust proxy', so behind a hosting proxy req.ip can
  // be the proxy itself for every visitor — keying on it would rate-limit
  // everyone together. The forwarded client address avoids that; it can be
  // spoofed, but the worst case is the same as the unlimited contact form.
  const clientIp = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
  if (rateLimited(clientIp)) throw new ApiError(429, 'Too many signups from this connection. Please try again later.');

  const existing = await db.get(
    'SELECT id FROM contact_messages WHERE subject = $1 AND lower(email) = $2 LIMIT 1',
    [NEWSLETTER_SUBJECT, email]
  );
  if (!existing) {
    const customerId = req.session && req.session.customerId ? req.session.customerId : null;
    const customer = customerId ? await db.get('SELECT full_name FROM customers WHERE id = $1', [customerId]) : null;
    await db.query(
      `INSERT INTO contact_messages (customer_id, full_name, email, phone, subject, message, status)
       VALUES ($1, $2, $3, '', $4, $5, 'new')`,
      [customerId, (customer && customer.full_name) || 'Newsletter subscriber', email, NEWSLETTER_SUBJECT,
        'Subscribed to the newsletter from the homepage signup form.']
    );
  }
  res.status(existing ? 200 : 201).json({ data: { subscribed: true, alreadySubscribed: !!existing } });
}));

module.exports = router;
