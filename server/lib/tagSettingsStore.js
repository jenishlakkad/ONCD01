// Storage for small admin settings with no table of their own: the marketing
// tags (lib/metaPixel.js, lib/googleTagManager.js), the social links
// (lib/socialLinks.js) and who may use each inquiry channel
// (lib/inquiryChannels.js).
//
// Each tag keeps its settings as JSON in one reserved seo_pages row
// (page_key starting with '_'). seo_pages already holds what goes into each
// page's <head>, and a row needs no schema change; the SEO page and the
// public SEO route skip '_' keys (routes/seoPostgres.js,
// routes/adminSeoPostgres.js). With no row yet, the tag's defaults apply.
//
// Every storefront page view needs the settings, so they're kept in memory
// and re-read every 30 seconds; a save refreshes them at once. A brief
// database hiccup keeps the last known settings rather than switching
// tracking on or off by accident.

const db = require('../db/postgres');

const TTL_MS = 30 * 1000;

// key: the reserved page_key; label: what the row's meta_title says;
// normalize(raw|null): the full settings shape (defaults when raw is null).
function createStore({ key, label, normalize }) {
  if (!/^_/.test(key)) throw new Error('Tag settings keys must start with "_"');
  let cache = null; // { at, value: { settings, saved, updatedAt } }
  let inflight = null;
  // Reads are numbered so a slow older read can't replace a newer answer.
  let readSeq = 0, cacheSeq = 0;

  async function readRow() {
    const row = await db.get('SELECT meta_description, updated_at FROM seo_pages WHERE page_key = $1', [key]);
    if (!row) return { settings: normalize(null), saved: false, updatedAt: null };
    let parsed = null;
    try { parsed = JSON.parse(row.meta_description || 'null'); } catch (_) { parsed = null; }
    return { settings: normalize(parsed), saved: true, updatedAt: row.updated_at || null };
  }

  function startRead() {
    const n = ++readSeq;
    return readRow().then((value) => {
      if (n >= cacheSeq) { cache = { at: Date.now(), value }; cacheSeq = n; }
      return value;
    });
  }

  // { settings, saved, updatedAt }. Throws only if the database can't be
  // reached and nothing has been read yet. `fresh` always reads anew — never
  // a read that began before a save.
  async function getState({ fresh = false } = {}) {
    if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.value;
    let pending;
    if (fresh) pending = startRead();
    else {
      if (!inflight) inflight = startRead().finally(() => { inflight = null; });
      pending = inflight;
    }
    try {
      return await pending;
    } catch (err) {
      if (cache) return cache.value;
      throw err;
    }
  }

  async function getSettings() {
    return (await getState()).settings;
  }

  const UPSERT = `INSERT INTO seo_pages (page_key, meta_title, meta_description, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (page_key) DO UPDATE SET meta_title = EXCLUDED.meta_title, meta_description = EXCLUDED.meta_description, updated_at = NOW()`;

  async function save(settings) {
    const clean = normalize(settings);
    await db.query(UPSERT, [key, label, JSON.stringify(clean)]);
    cache = null;
    return getState({ fresh: true });
  }

  // Inside the caller's transaction (db.transaction's client), so the row
  // commits together with the caller's other writes. Call reload() after
  // the commit.
  async function saveWith(client, settings) {
    const clean = normalize(settings);
    await client.query(UPSERT, [key, label, JSON.stringify(clean)]);
    cache = null;
    return clean;
  }

  function reload() {
    cache = null;
    return getState({ fresh: true });
  }

  return { getState, getSettings, save, saveWith, reload };
}

// JSON for inside an inline <script>: "<" can't end the tag early, and the
// two line separators JavaScript rejects in strings are escaped.
function scriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

module.exports = { createStore, scriptJson };
