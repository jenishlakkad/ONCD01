// Admin › Dashboard insights: everything the dashboard draws, for one period.
// Read-only. Days are counted in the site's own time zone (Hong Kong — the
// same clock the Sales & Discounts page uses), so "today" and each chart bar
// mean the same thing to every admin wherever they sit.
//
// Periods compare against the one just before them (30 days vs the 30 days
// before), so every number on the page can carry a fair "up/down" delta.

const db = require('../db/postgres');
const { getMessagingSchema } = require('./messaging');
const { loadLivePromotions, resolveOffer } = require('./offers');

const TZ = 'Asia/Hong_Kong';
const RANGES = {
  '7d': { unit: 'day', count: 7, label: 'last 7 days', prevLabel: 'previous 7 days' },
  '30d': { unit: 'day', count: 30, label: 'last 30 days', prevLabel: 'previous 30 days' },
  '90d': { unit: 'week', count: 13, label: 'last 13 weeks', prevLabel: 'previous 13 weeks' },
  '12m': { unit: 'month', count: 12, label: 'last 12 months', prevLabel: 'previous 12 months' },
};
const PRODUCT_PAGE = { diamond: 'DiamondProduct.dc.html', jewelry: 'JewelryProduct.dc.html', gemstone: 'GemstoneProduct.dc.html' };

// ── Calendar dates as 'YYYY-MM-DD' (no time, no zone) ────────────────────
const ymd = (d) => d.toISOString().slice(0, 10);
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const addMonths = (s, n) => { const d = parse(s); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return ymd(d); };
function siteToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function bucketStart(unit, s) {
  if (unit === 'week') { const d = parse(s); const back = (d.getUTCDay() + 6) % 7; return addDays(s, -back); } // Monday
  if (unit === 'month') return s.slice(0, 8) + '01';
  return s;
}
const step = (unit, s, n) => (unit === 'month' ? addMonths(s, n) : addDays(s, unit === 'week' ? 7 * n : n));

// The bars of the current period and the same number before it.
function buildBuckets(rangeKey, today) {
  const r = RANGES[rangeKey];
  const last = bucketStart(r.unit, today);
  const first = step(r.unit, last, -(r.count - 1));
  const prevFirst = step(r.unit, first, -r.count);
  const make = (from) => Array.from({ length: r.count }, (_, i) => {
    const start = step(r.unit, from, i);
    return { start, end: step(r.unit, start, 1) };
  });
  return { ...r, key: rangeKey, today, first, prevFirst, current: make(first), previous: make(prevFirst) };
}

// Sum a { 'YYYY-MM-DD': n } map over each bucket.
function fold(byDay, buckets) {
  return buckets.map((b) => {
    let n = 0;
    for (let d = b.start; d < b.end; d = addDays(d, 1)) n += byDay[d] || 0;
    return n;
  });
}

// ── Countries: free text at sign-up ("USA", "india ", "U.K.") → one name ──
const COUNTRY_ALIASES = {
  usa: 'US', us: 'US', 'u.s.': 'US', 'u.s.a.': 'US', america: 'US', 'united states of america': 'US',
  uk: 'GB', 'u.k.': 'GB', england: 'GB', scotland: 'GB', wales: 'GB', britain: 'GB', 'great britain': 'GB',
  uae: 'AE', 'u.a.e.': 'AE', dubai: 'AE', 'abu dhabi': 'AE', hk: 'HK', 'hong kong': 'HK', 'hong kong sar': 'HK', 'hong kong sar china': 'HK',
  macau: 'MO', macao: 'MO',
  korea: 'KR', 'south korea': 'KR', russia: 'RU', vietnam: 'VN', 'czech republic': 'CZ', holland: 'NL', turkey: 'TR',
};
// How a few regions read best to this business (ICU says "Hong Kong SAR China").
const NAME_OVERRIDES = { HK: 'Hong Kong', MO: 'Macau', US: 'United States', GB: 'United Kingdom' };
let regionIndex = null;
function countryOf(raw) {
  const text = String(raw || '').trim();
  if (!text) return { code: '', name: 'Not given' };
  if (!regionIndex) {
    regionIndex = new Map();
    try {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        const name = dn.of(code);
        if (name && name !== code) regionIndex.set(name.toLowerCase(), code);
      }
    } catch { /* no ICU data: fall back to the aliases + the raw text */ }
  }
  const key = text.toLowerCase().replace(/\s+/g, ' ');
  const code = COUNTRY_ALIASES[key] || regionIndex.get(key) || (/^[a-z]{2}$/.test(key) && regionIndex.size ? key.toUpperCase() : '');
  let name = text;
  if (code) { try { name = NAME_OVERRIDES[code] || new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || text; } catch { /* keep text */ } }
  return { code, name };
}

const MILESTONES = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
function milestone(value) {
  const next = MILESTONES.find((m) => m > value) || Math.ceil((value + 1) / 100000) * 100000;
  const prev = [...MILESTONES].reverse().find((m) => m <= value) || 0;
  return { value, prev, next, toGo: next - value };
}

function productTitle(p, fallback) {
  if (!p) return fallback || '';
  if (p.title) return p.title;
  if (p.type === 'diamond' && (p.weight_carat || p.shape)) return `${p.weight_carat ? p.weight_carat + 'ct ' : ''}${p.shape || 'Diamond'}`.trim();
  if (p.type === 'gemstone' && p.stone_name) return `${p.weight_carat ? p.weight_carat + 'ct ' : ''}${p.stone_name}`.trim();
  return fallback || p.sku;
}

async function computeInsights(rangeKey, now = new Date()) {
  const R = buildBuckets(rangeKey, siteToday(now));
  const schema = await getMessagingSchema();
  const refCol = schema.inquiryRefs ? 'i.ref' : 'NULL';
  // A local calendar date → the instant its day starts in the site's zone.
  const SINCE = (p) => `(${p}::date::timestamp AT TIME ZONE '${TZ}')`;
  const DAY = (col) => `to_char((${col} AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD')`;

  const [daily, statusRows, inqItems, savedRows, countryRows, catalogRows, totalsRow, activityRows, pendingRows, promos] = await Promise.all([
    db.all(
      `SELECT 'inquiries' AS k, ${DAY('created_at')} AS d, COUNT(*)::int AS n FROM inquiries WHERE created_at >= ${SINCE('$1')} GROUP BY 2
       UNION ALL
       SELECT 'pieces', ${DAY('i.created_at')}, COALESCE(SUM(GREATEST(COALESCE(ii.qty, 1), 1)), 0)::int
         FROM inquiry_items ii JOIN inquiries i ON i.id = ii.inquiry_id WHERE i.created_at >= ${SINCE('$1')} GROUP BY 2
       UNION ALL
       SELECT 'signups', ${DAY('created_at')}, COUNT(*)::int FROM customers WHERE created_at >= ${SINCE('$1')} GROUP BY 2
       UNION ALL
       SELECT 'saves', ${DAY('created_at')}, COUNT(*)::int FROM saved_items WHERE created_at >= ${SINCE('$1')} GROUP BY 2`,
      [R.prevFirst]
    ),
    db.all(`SELECT status, channel, COUNT(*)::int AS n FROM inquiries WHERE created_at >= ${SINCE('$1')} GROUP BY 1, 2`, [R.first]),
    db.all(
      `SELECT ii.product_id, UPPER(ii.sku) AS sku, MAX(ii.name) AS name,
              COUNT(DISTINCT ii.inquiry_id)::int AS inquiries, SUM(GREATEST(COALESCE(ii.qty, 1), 1))::int AS pieces
         FROM inquiry_items ii JOIN inquiries i ON i.id = ii.inquiry_id
        WHERE i.created_at >= ${SINCE('$1')}
        GROUP BY ii.product_id, UPPER(ii.sku)`,
      [R.first]
    ),
    db.all(
      `SELECT UPPER(sku) AS sku, MAX(name) AS name, MAX(product_type) AS type, COUNT(*)::int AS saves
         FROM saved_items WHERE created_at >= ${SINCE('$1')} GROUP BY UPPER(sku)`,
      [R.first]
    ),
    db.all(
      `SELECT country, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE created_at >= ${SINCE('$1')})::int AS fresh
         FROM customers WHERE status IS DISTINCT FROM 'rejected' GROUP BY country`,
      [R.first]
    ),
    db.all(
      `SELECT p.*,
              EXISTS (SELECT 1 FROM product_media m WHERE m.product_id = p.id AND m.kind = 'image') AS has_image,
              EXISTS (SELECT 1 FROM product_media m WHERE m.product_id = p.id AND m.kind = 'video') AS has_video
         FROM products p`
    ),
    db.get(
      `SELECT (SELECT COUNT(*) FROM inquiries)::int AS inquiries,
              (SELECT COUNT(*) FROM customers WHERE status = 'approved')::int AS customers,
              (SELECT COUNT(*) FROM saved_items)::int AS saves,
              (SELECT MIN(created_at) FROM inquiries) AS first_inquiry,
              (SELECT COUNT(*) FROM inquiries WHERE created_at >= ${SINCE('$1')})::int AS inquiries_today,
              (SELECT COUNT(*) FROM customers WHERE created_at >= ${SINCE('$1')})::int AS signups_today,
              (SELECT COUNT(*) FROM saved_items WHERE created_at >= ${SINCE('$1')})::int AS saves_today,
              (SELECT COUNT(*) FROM inquiries WHERE status = 'pending')::int AS awaiting_reply,
              (SELECT COUNT(*) FROM customers WHERE status = 'pending')::int AS pending_approvals,
              (SELECT json_build_object('d', to_char(d, 'YYYY-MM-DD'), 'n', n) FROM (
                 SELECT (created_at AT TIME ZONE '${TZ}')::date AS d, COUNT(*)::int AS n
                   FROM inquiries GROUP BY 1 ORDER BY 2 DESC, 1 DESC LIMIT 1) best) AS best_day,
              (SELECT json_agg(json_build_object('dow', dow, 'n', n)) FROM (
                 SELECT EXTRACT(ISODOW FROM created_at AT TIME ZONE '${TZ}')::int AS dow, COUNT(*)::int AS n
                   FROM inquiries GROUP BY 1) w) AS weekdays`,
      [R.today]
    ),
    db.all(
      `(SELECT 'inquiry' AS kind, i.id::text AS id, i.created_at AS at, COALESCE(c.full_name, i.guest_name, 'Guest') AS who,
               ${refCol} AS a, i.channel AS b, (SELECT COUNT(*) FROM inquiry_items x WHERE x.inquiry_id = i.id)::text AS c, i.status AS d
          FROM inquiries i LEFT JOIN customers c ON c.id = i.customer_id ORDER BY i.created_at DESC LIMIT 12)
       UNION ALL
       (SELECT 'signup', id::text, created_at, full_name, country, company_name, status, NULL FROM customers ORDER BY created_at DESC LIMIT 8)
       UNION ALL
       (SELECT 'contact', id::text, created_at, full_name, subject, NULL, status, NULL FROM contact_messages ORDER BY created_at DESC LIMIT 8)
       UNION ALL
       (SELECT 'save', s.id::text, s.created_at, COALESCE(c.full_name, 'A customer'), s.name, s.sku, s.product_type, NULL
          FROM saved_items s LEFT JOIN customers c ON c.id = s.customer_id ORDER BY s.created_at DESC LIMIT 8)
       UNION ALL
       (SELECT 'reply', m.id::text, m.created_at, m.author_name, ${refCol}, m.inquiry_id::text, NULL, NULL
          FROM inquiry_messages m JOIN inquiries i ON i.id = m.inquiry_id WHERE m.sender = 'customer' ORDER BY m.created_at DESC LIMIT 8)
       UNION ALL
       (SELECT 'admin', a.id::text, a.created_at, a.actor, a.action, a.target, a.module, NULL FROM audit_log a ORDER BY a.id DESC LIMIT 80)`
    ),
    db.all(
      `SELECT id, full_name AS name, company_name AS company, country, created_at
         FROM customers WHERE status = 'pending' ORDER BY created_at DESC LIMIT 6`
    ),
    loadLivePromotions().catch(() => []),
  ]);

  // ── Time series + KPIs ────────────────────────────────────────────────
  const byKey = { inquiries: {}, pieces: {}, signups: {}, saves: {} };
  for (const r of daily) byKey[r.k][r.d] = Number(r.n) || 0;
  const kpi = (k) => {
    const cur = fold(byKey[k], R.current);
    const prev = fold(byKey[k], R.previous);
    return { value: cur.reduce((a, b) => a + b, 0), prev: prev.reduce((a, b) => a + b, 0), series: cur };
  };
  const kpis = { inquiries: kpi('inquiries'), pieces: kpi('pieces'), signups: kpi('signups'), saves: kpi('saves') };

  // ── Inquiry status + channels (current period) ────────────────────────
  const status = { pending: 0, replied: 0, closed: 0 };
  const channels = {};
  for (const r of statusRows) {
    const n = Number(r.n) || 0;
    status[r.status in status ? r.status : 'closed'] += n;
    const ch = r.channel || 'other';
    channels[ch] = (channels[ch] || 0) + n;
  }

  // ── Most wanted: inquiries first, then wishlist saves ─────────────────
  const ids = [...new Set(inqItems.map((r) => r.product_id).filter((x) => x != null).map(Number))];
  const skus = [...new Set([...inqItems.map((r) => r.sku), ...savedRows.map((r) => r.sku)].filter(Boolean))];
  const prodRows = ids.length || skus.length
    ? await db.all(
      `SELECT p.id, UPPER(p.sku) AS usku, p.sku, p.type, p.title, p.status, p.weight_carat, p.shape, p.stone_name,
              (SELECT url FROM product_media m WHERE m.product_id = p.id AND m.kind = 'image' ORDER BY m.sort_order, m.id LIMIT 1) AS image
         FROM products p WHERE p.id = ANY($1::bigint[]) OR UPPER(p.sku) = ANY($2::text[])`,
      [ids, skus]
    )
    : [];
  const byId = new Map(prodRows.map((p) => [Number(p.id), p]));
  const bySku = new Map(prodRows.map((p) => [p.usku, p]));
  const wanted = new Map();
  const entry = (p, sku, name, type) => {
    const key = p ? 'p' + p.id : 's' + sku;
    if (!wanted.has(key)) wanted.set(key, { p, sku: p ? p.sku : sku, name, type: p ? p.type : type, inquiries: 0, pieces: 0, saves: 0 });
    return wanted.get(key);
  };
  for (const r of inqItems) {
    const p = (r.product_id != null && byId.get(Number(r.product_id))) || bySku.get(r.sku) || null;
    const e = entry(p, r.sku, r.name, null);
    e.inquiries += Number(r.inquiries) || 0;
    e.pieces += Number(r.pieces) || 0;
  }
  for (const r of savedRows) {
    const e = entry(bySku.get(r.sku) || null, r.sku, r.name, r.type);
    e.saves += Number(r.saves) || 0;
  }
  const { toPublicMediaUrl } = require('./mediaUrl');
  const topProducts = [...wanted.values()]
    .sort((a, b) => (b.inquiries - a.inquiries) || (b.saves - a.saves) || (b.pieces - a.pieces))
    .slice(0, 5)
    .map((e) => ({
      sku: e.sku || '',
      title: productTitle(e.p, e.name || e.sku),
      type: e.type || '',
      live: !!e.p && e.p.status === 'active',
      image: e.p && e.p.image ? toPublicMediaUrl(e.p.image) : '',
      href: e.p && e.p.status === 'active' && PRODUCT_PAGE[e.p.type] ? `${PRODUCT_PAGE[e.p.type]}?sku=${encodeURIComponent(e.p.sku)}` : '',
      inquiries: e.inquiries, pieces: e.pieces, saves: e.saves,
    }));

  // ── Countries ─────────────────────────────────────────────────────────
  const countryMap = new Map();
  for (const r of countryRows) {
    const c = countryOf(r.country);
    const key = c.code || c.name.toLowerCase();
    const cur = countryMap.get(key) || { code: c.code, name: c.name, customers: 0, fresh: 0 };
    cur.customers += Number(r.n) || 0;
    cur.fresh += Number(r.fresh) || 0;
    countryMap.set(key, cur);
  }
  const countries = [...countryMap.values()].sort((a, b) => (b.customers - a.customers) || a.name.localeCompare(b.name));

  // ── Catalog health (live products) ────────────────────────────────────
  const types = { diamond: 0, jewelry: 0, gemstone: 0 };
  let live = 0, hidden = 0, withMedia = 0, withPrice = 0, withCategory = 0, onSale = 0, exclusive = 0, featured = 0;
  for (const p of catalogRows) {
    if (p.status !== 'active') { hidden++; continue; }
    live++;
    if (p.type in types) types[p.type]++;
    if (p.has_image || p.has_video) withMedia++;
    if (Number(p.total_price) > 0 || Number(p.price_per_carat) > 0) withPrice++;
    if (p.exclusive) exclusive++;
    if (p.featured) featured++;
    if (p.category_id != null) withCategory++;
    try { if (resolveOffer(p, promos, now)) onSale++; } catch { /* offers not set up */ }
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 100);
  const checks = [
    { key: 'media', label: 'have a photo or video', pct: pct(withMedia, live), missing: live - withMedia },
    { key: 'price', label: 'have a price', pct: pct(withPrice, live), missing: live - withPrice },
  ];
  // (No certificate check: Loose Diamonds have none by design.)
  checks.push({ key: 'category', label: 'sit in a category', pct: pct(withCategory, live), missing: live - withCategory });
  const catalog = {
    live, hidden, total: catalogRows.length, types, onSale, exclusive, featured, checks,
    score: checks.length ? Math.round(checks.reduce((a, c) => a + c.pct, 0) / checks.length) : 100,
  };

  // ── Records + milestones ──────────────────────────────────────────────
  const t = totalsRow || {};
  const weekdays = Array.isArray(t.weekdays) ? t.weekdays : [];
  const busiest = weekdays.slice().sort((a, b) => b.n - a.n)[0] || null;
  const records = {
    bestDay: t.best_day && t.best_day.n ? t.best_day : null,
    busiestWeekday: busiest && busiest.n ? { dow: busiest.dow, n: busiest.n, total: weekdays.reduce((a, w) => a + w.n, 0) } : null,
    firstInquiry: t.first_inquiry || null,
  };
  const milestones = {
    inquiries: milestone(Number(t.inquiries) || 0),
    customers: milestone(Number(t.customers) || 0),
    saves: milestone(Number(t.saves) || 0),
    products: milestone(live),
  };
  const today = {
    inquiries: Number(t.inquiries_today) || 0, signups: Number(t.signups_today) || 0, saves: Number(t.saves_today) || 0,
    awaitingReply: Number(t.awaiting_reply) || 0, pendingApprovals: Number(t.pending_approvals) || 0,
  };

  // ── Activity: newest first; a run of the same admin action is one line ─
  const rows = activityRows.map((r) => ({ ...r, at: r.at ? new Date(r.at).toISOString() : null })).filter((r) => r.at);
  const admin = rows.filter((r) => r.kind === 'admin').sort((x, y) => (x.at < y.at ? 1 : -1));
  const grouped = [];
  for (const r of admin) {
    const g = grouped[grouped.length - 1];
    if (g && g.who === r.who && g.a === r.a && g.c === r.c && (Date.parse(g.oldest) - Date.parse(r.at)) <= 30 * 60 * 1000) {
      g.count++; g.oldest = r.at; continue;
    }
    grouped.push({ ...r, count: 1, oldest: r.at });
  }
  const activity = [...rows.filter((r) => r.kind !== 'admin'), ...grouped]
    .sort((x, y) => (x.at < y.at ? 1 : -1))
    .slice(0, 14)
    .map((r) => ({ kind: r.kind, id: Number(r.id) || r.id, at: r.at, who: r.who || '', a: r.a || '', b: r.b || '', c: r.c || '', count: r.count || 1 }));
  const latestInquiries = rows.filter((r) => r.kind === 'inquiry').sort((x, y) => (x.at < y.at ? 1 : -1)).slice(0, 6)
    .map((r) => ({ id: Number(r.id), at: r.at, customer: r.who, ref: r.a || '', channel: r.b || '', items: Number(r.c) || 0, status: r.d || '' }));

  return {
    range: {
      key: R.key, unit: R.unit, label: R.label, prevLabel: R.prevLabel, today: R.today,
      buckets: R.current.map((b) => ({ start: b.start, end: addDays(b.end, -1) })),
    },
    today, kpis, status, channels, topProducts, countries, catalog, records, milestones, activity, latestInquiries,
    pending: pendingRows.map((r) => ({ id: Number(r.id), name: r.name || '', company: r.company || '', country: r.country || '', at: r.created_at })),
    generatedAt: now.toISOString(),
  };
}

// A short per-period cache: the page refreshes itself every minute, and
// several admins may have it open at once.
const CACHE_MS = 15 * 1000;
const cache = new Map();
async function getInsights(rangeKey) {
  const key = RANGES[rangeKey] ? rangeKey : '30d';
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = await computeInsights(key);
  cache.set(key, { at: Date.now(), data });
  return data;
}

module.exports = { getInsights, computeInsights, buildBuckets, countryOf, milestone, RANGES, TZ };
