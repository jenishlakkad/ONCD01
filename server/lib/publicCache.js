// A short-lived memory of the storefront's database reads.
//
// Every storefront page asks for the same public data (the catalog, its
// photos, categories, the homepage lists…), and every one of those reads
// is a network round trip to the database (~150 ms each, several in a row
// per request). The answers only change when someone edits the catalog, so
// they are kept here and shared:
//
//  • anything saved in the admin panel (every successful POST / PUT /
//    PATCH / DELETE under /api/admin — see server/app.js) empties the whole
//    memory at once, so an admin's change shows on the very next page load;
//  • otherwise nothing is kept longer than TTL_MS — that covers changes
//    made outside this server (another server on the same database, scripts);
//  • only what the DATABASE says is kept. Who is asking is never part of
//    it: prices are still hidden per visitor, the Exclusive Collection still
//    filtered per visitor (their own condition is part of the query, so it
//    is part of the key), and offers still judged against the current time,
//    on every request.
//
// Rows come back shared between requests: callers copy, never change them
// (applyPriceVisibility / serializeProduct always build new objects).

const crypto = require('crypto');
const db = require('../db/postgres');

const TTL_MS = 60 * 1000;
const MAX_ENTRIES = 500;

const entries = new Map(); // key -> { at, promise }
let generation = 0;

// The value for `key`, loading it (once, however many requests ask at the
// same moment) when it isn't held or is too old. A failed load is not kept.
function cached(key, load, ttlMs = TTL_MS) {
  const now = Date.now();
  const hit = entries.get(key);
  if (hit && now - hit.at < ttlMs) return hit.promise;
  const entry = { at: now, promise: null };
  entry.promise = Promise.resolve().then(load);
  entry.promise.catch(() => { if (entries.get(key) === entry) entries.delete(key); });
  entries.delete(key); // re-inserted last: the map's order is oldest first
  entries.set(key, entry);
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
  return entry.promise;
}

const keyOf = (kind, sql, params) => kind + ':' + crypto.createHash('sha1')
  .update(sql).update('\u0000').update(JSON.stringify(params || [])).digest('base64');

// db.all / db.get, remembered.
function all(sql, params) { return cached(keyOf('all', sql, params), () => db.all(sql, params)); }
function get(sql, params) { return cached(keyOf('get', sql, params), () => db.get(sql, params)); }

// Forget everything (a change was saved). A load already under way keeps
// answering the requests that were waiting for it, but is not kept.
function clear() {
  generation++;
  entries.clear();
}

// Express middleware for /api/admin: after any change that succeeded, clear.
function clearAfterAdminChange(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => { if (res.statusCode < 400) clear(); });
  }
  next();
}

function stats() { return { entries: entries.size, generation }; }

module.exports = { cached, all, get, clear, clearAfterAdminChange, stats, TTL_MS };
