// Versioned site files: browsers keep the site's scripts and stylesheet for
// a year, yet a deploy that changes a file reaches every visitor at once.
//
// Each file gets a version — a short hash of its contents — and every page
// is sent with its file addresses carrying it (./support.js?v=3f9c…). A
// request with the current version is answered as `immutable` for a year,
// so moving between pages needs no request at all for those files. A
// changed file has a new hash, hence a new address, so nobody can be left
// on old code. (Without ?v, or with an outdated one, files are served as
// before: the browser re-checks them every time.)
//
// Pages also load helper modules from their script (import('./utils/cart.js')).
// Those can't carry ?v in the page's own code, so each page gets an import
// map that points every module at its versioned address, plus
// <link rel="modulepreload"> for the modules it uses: the browser fetches
// them all at once while the page starts, instead of discovering them one
// import after another.
//
// React is served from this site (vendor/, the exact files the runtime's
// integrity hashes in support.js name) and loaded straight from the page,
// instead of support.js fetching it from unpkg.com after it has run — one
// less website to connect to, and no wait.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// The files that get a version (their URL path).
const ASSET_PATH = /^\/(?:(?:support|product-media|video-frame)\.js|utils\/[A-Za-z0-9_-]+\.js|vendor\/[A-Za-z0-9_.-]+\.js|_ds\/[A-Za-z0-9_./-]+\.css)$/;
const REACT_FILES = ['/vendor/react.production.min.js', '/vendor/react-dom.production.min.js'];
// How often the file list is looked at again (a deploy restarts the server;
// this only matters while editing files locally).
const RECHECK_MS = 3000;

function createAssets(rootDir) {
  const table = new Map(); // url path -> { mtimeMs, size, hash }
  let checkedAt = 0;
  let stamp = '';

  function listFiles() {
    const out = [];
    const add = (dir, re, prefix) => {
      let names = [];
      try { names = fs.readdirSync(path.join(rootDir, dir)); } catch (_) { return; }
      for (const n of names) if (re.test(n)) out.push(prefix + n);
    };
    add('.', /^(support|product-media|video-frame)\.js$/, '/');
    add('utils', /^[A-Za-z0-9_-]+\.js$/, '/utils/');
    add('vendor', /^[A-Za-z0-9_.-]+\.js$/, '/vendor/');
    let dsDirs = [];
    try { dsDirs = fs.readdirSync(path.join(rootDir, '_ds')); } catch (_) { dsDirs = []; }
    for (const d of dsDirs) if (/^[A-Za-z0-9_.-]+$/.test(d)) add(path.join('_ds', d), /^[A-Za-z0-9_.-]+\.css$/, `/_ds/${d}/`);
    return out;
  }

  // Re-hashes a file when it changed; false when it no longer exists.
  function check(urlPath) {
    let st;
    try { st = fs.statSync(path.join(rootDir, urlPath.slice(1))); } catch (_) { st = null; }
    if (!st || !st.isFile()) { table.delete(urlPath); return false; }
    const hit = table.get(urlPath);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return true;
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(rootDir, urlPath.slice(1)))).digest('hex').slice(0, 12);
    table.set(urlPath, { mtimeMs: st.mtimeMs, size: st.size, hash });
    return true;
  }

  function refresh(force) {
    if (!force && Date.now() - checkedAt < RECHECK_MS) return;
    checkedAt = Date.now();
    const files = listFiles();
    const seen = new Set(files);
    for (const f of files) check(f);
    for (const k of [...table.keys()]) if (!seen.has(k)) table.delete(k);
    stamp = [...table.entries()].map(([k, v]) => k + v.hash).join('|');
  }

  function versionOf(urlPath) {
    refresh(false);
    const hit = table.get(urlPath);
    return hit ? hit.hash : null;
  }

  // ── Pages ──────────────────────────────────────────────────────────
  // Module graph: which modules each util file imports statically.
  const STATIC_IMPORT = /(?:^|[\s;])import\s+(?:[^'";]*?\sfrom\s*)?['"]\.\/([A-Za-z0-9_-]+\.js)['"]/g;
  function staticDeps(utilName) {
    let src = '';
    try { src = fs.readFileSync(path.join(rootDir, 'utils', utilName), 'utf8'); } catch (_) { return []; }
    const deps = [];
    for (const m of src.matchAll(STATIC_IMPORT)) deps.push(m[1]);
    return deps;
  }
  // The modules a page loads: what its script imports, the module scripts
  // it includes, and everything those import in turn. (Imports a util only
  // makes on demand — the cart drawer, the admin help text — are left to
  // load when they're needed.)
  function pageModules(html) {
    const wanted = new Set();
    const queue = [];
    const want = (name) => { if (!wanted.has(name) && table.has('/utils/' + name)) { wanted.add(name); queue.push(name); } };
    for (const m of html.matchAll(/import\(\s*['"]\.\/utils\/([A-Za-z0-9_-]+\.js)['"]\s*\)/g)) want(m[1]);
    for (const m of html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="(?:\.\/|\/)?utils\/([A-Za-z0-9_-]+\.js)"/g)) want(m[1]);
    while (queue.length) for (const d of staticDeps(queue.shift())) want(d);
    return [...wanted];
  }

  const v = (urlPath) => `${urlPath}?v=${table.get(urlPath).hash}`;

  function buildPage(html) {
    // 1. Every address of a versioned file, as written (./x.js, /x.js, x.js).
    let out = html.replace(/(\s(?:src|href)=")(\.\/|\/)?([A-Za-z0-9_./-]+\.(?:js|css))"/g, (m, attr, prefix, p) => {
      const key = '/' + p;
      return ASSET_PATH.test(key) && table.has(key) ? `${attr}${prefix || ''}${p}?v=${table.get(key).hash}"` : m;
    });
    // 2. React from this site, right before the runtime that needs it.
    if (REACT_FILES.every((f) => table.has(f))) {
      out = out.replace(/<script src="(?:\.\/|\/)?support\.js(?:\?v=[0-9a-f]+)?"><\/script>/, (tag) =>
        REACT_FILES.map((f) => `<script src="${v(f)}"></script>`).join('') + tag);
    }
    // 3. The import map, first thing in <head> (it must come before any
    //    module loads), and the module preloads at the end of <head> — after
    //    the page's own scripts, which the browser should ask for first.
    const imports = {};
    for (const k of table.keys()) if (k.startsWith('/utils/')) imports[k] = v(k);
    const m = /<head(?:\s[^>]*)?>/i.exec(out);
    if (!m) return out;
    out = out.slice(0, m.index + m[0].length) + `\n<script type="importmap">${JSON.stringify({ imports })}</script>\n` + out.slice(m.index + m[0].length);
    const preload = pageModules(html).map((n) => `<link rel="modulepreload" href="${v('/utils/' + n)}">`).join('');
    const close = out.search(/<\/head\s*>/i);
    if (preload && close !== -1) out = out.slice(0, close) + preload + '\n' + out.slice(close);
    return out;
  }

  const pageCache = new Map(); // page path -> { key, html }
  // `raw` is the page file as read, `fileKey` identifies that version of it.
  function preparePage(pagePath, raw, fileKey) {
    refresh(false);
    const key = fileKey + '#' + stamp;
    const hit = pageCache.get(pagePath);
    if (hit && hit.key === key) return hit.html;
    const html = buildPage(raw);
    pageCache.set(pagePath, { key, html });
    return html;
  }

  // ── Serving the files ──────────────────────────────────────────────
  // The current version → cached for a year. Anything else falls through
  // to the normal file server (re-checked on every use, as before).
  function versionedFiles(serveImmutable) {
    return function versionedFile(req, res, next) {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.query.v || !ASSET_PATH.test(req.path)) return next();
      // Looked at again right now, so a file edited a moment ago is never
      // served as a year-long copy of its old version.
      if (!check(req.path)) return next();
      if (String(req.query.v) !== table.get(req.path).hash) return next();
      return serveImmutable(req, res, next);
    };
  }

  return { versionOf, preparePage, versionedFiles, pageModules, ASSET_PATH };
}

module.exports = { createAssets, ASSET_PATH };
