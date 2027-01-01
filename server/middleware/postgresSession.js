const session = require('express-session');
const db = require('../db/postgres');

// Explicitly schema-qualified: Supabase's built-in `auth` schema also has
// its own, unrelated `auth.sessions` table (part of Supabase Auth/GoTrue,
// which this app doesn't use). Qualifying every query as `public.sessions`
// removes any doubt about which table is being read/written, even though
// the default search_path would already resolve plain `sessions` correctly.
const TABLE = 'public.sessions';
const TOUCH_INTERVAL_MS = 10 * 60 * 1000;
// Every request from a signed-in visitor (and every admin request) starts by
// loading the session â€” a database round trip in front of everything else
// the request does. Sessions only ever change through this store (set /
// destroy below keep the copy current), so a recently loaded one is
// answered from memory for this long.
const READ_CACHE_MS = 30 * 1000;
const READ_CACHE_MAX = 5000;

// PostgreSQL counterpart to server/middleware/session.js (SQLite). NOT wired
// into app.js yet — this class exists so it can be exercised/tested on its
// own before any cutover decision is made.
class PostgresSessionStore extends session.Store {
  constructor() {
    super();
    this._lastTouch = new Map();
    this._recent = new Map(); // sid -> { at, data (JSON text), expires }
    // Bumped on every write of a session: a read that was already under way
    // when the session changed (e.g. at sign-in) is never kept.
    this._writeSeq = 0;
    // pg has no prepared-statement-object equivalent to better-sqlite3's
    // db.prepare() — queries are plain parameterized strings sent per call
    // over the pool created in server/db/postgres.js. Same 15-minute
    // best-effort prune cadence and .unref() behavior as the SQLite version.
    this._pruneTimer = setInterval(() => {
      db.query(`DELETE FROM ${TABLE} WHERE expires < $1`, [Date.now()]).catch(() => { /* ignore */ });
    }, 15 * 60 * 1000);
    this._pruneTimer.unref();
  }

  get(sid, cb) {
    const hit = this._recent.get(sid);
    if (hit && Date.now() - hit.at < READ_CACHE_MS && hit.expires >= Date.now()) {
      // A fresh object every time: requests never share one.
      let data = null;
      try { data = JSON.parse(hit.data); } catch (_) { data = null; }
      if (data) return cb(null, data);
    }
    const seq = this._writeSeq;
    db.get(`SELECT data, expires FROM ${TABLE} WHERE sid = $1`, [sid])
      .then((row) => {
        if (!row) { this._recent.delete(sid); return cb(null, null); }
        // pg returns BIGINT columns as strings, not numbers (to avoid silent
        // precision loss) — Number(...) makes the comparison and any future
        // arithmetic unambiguous instead of relying on implicit coercion.
        if (Number(row.expires) < Date.now()) {
          this._recent.delete(sid);
          return db.query(`DELETE FROM ${TABLE} WHERE sid = $1`, [sid])
            .then(() => cb(null, null))
            .catch((err) => cb(err));
        }
        if (seq === this._writeSeq) this._remember(sid, row.data, Number(row.expires));
        cb(null, JSON.parse(row.data));
      })
      .catch((err) => cb(err));
  }

  set(sid, sessionData, cb) {
    const maxAge = sessionData.cookie && sessionData.cookie.maxAge ? sessionData.cookie.maxAge : 24 * 60 * 60 * 1000;
    const expires = Date.now() + maxAge;
    const text = JSON.stringify(sessionData);
    // Dropped first, so no request can read the old version while the new
    // one is being written.
    this._writeSeq++;
    this._recent.delete(sid);
    db.query(
      `INSERT INTO ${TABLE} (sid, data, expires) VALUES ($1, $2, $3)
       ON CONFLICT (sid) DO UPDATE SET data = excluded.data, expires = excluded.expires`,
      [sid, text, expires]
    )
      .then(() => { this._writeSeq++; this._rememberTouch(sid, Date.now()); this._remember(sid, text, expires); cb && cb(null); })
      .catch((err) => cb && cb(err));
  }

  destroy(sid, cb) {
    this._lastTouch.delete(sid);
    this._writeSeq++;
    this._recent.delete(sid);
    db.query(`DELETE FROM ${TABLE} WHERE sid = $1`, [sid])
      .then(() => cb && cb(null))
      .catch((err) => cb && cb(err));
  }

  // express-session calls touch() on every request that didn't modify the
  // session, and holds the response open until it completes — one extra
  // database round trip on every API call. Sessions last 7 days, so sliding
  // the expiry more often than every few minutes buys nothing: a recent
  // touch (or save) answers immediately instead.
  touch(sid, sessionData, cb) {
    const now = Date.now();
    if (now - (this._lastTouch.get(sid) || 0) < TOUCH_INTERVAL_MS) return cb && cb(null);
    const maxAge = sessionData.cookie && sessionData.cookie.maxAge ? sessionData.cookie.maxAge : 24 * 60 * 60 * 1000;
    db.query(`UPDATE ${TABLE} SET expires = $1 WHERE sid = $2`, [now + maxAge, sid])
      .then(() => { this._rememberTouch(sid, now); cb && cb(null); })
      .catch((err) => cb && cb(err));
  }

  _remember(sid, data, expires) {
    if (this._recent.size > READ_CACHE_MAX) this._recent.clear();
    this._recent.set(sid, { at: Date.now(), data: typeof data === 'string' ? data : JSON.stringify(data), expires });
  }

  _rememberTouch(sid, at) {
    if (this._lastTouch.size > 10000) this._lastTouch.clear();
    this._lastTouch.set(sid, at);
  }
}

module.exports = PostgresSessionStore;
