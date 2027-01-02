const path = require('path');
const express = require('express');
const session = require('express-session');
const env = require('./config/env');
const PostgresSessionStore = require('./middleware/postgresSession');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();

// Behind a hosting proxy (Render sets RENDER; TRUST_PROXY=1 for any other
// host): use the visitor's real IP (per-visitor rate limits) and the real
// protocol (secure cookies, correct https:// links in emails).
const behindProxy = !!(process.env.RENDER || process.env.TRUST_PROXY || env.nodeEnv === 'production');
if (behindProxy) app.set('trust proxy', 1);

app.use(express.json({ limit: '2mb' }));
app.use(
  session({
    store: new PostgresSessionStore(),
    secret: env.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      sameSite: 'lax',
      // HTTPS-only on the live site; plain http keeps working locally.
      secure: behindProxy ? 'auto' : false,
    },
  })
);

// The storefront's remembered database reads (lib/publicCache.js) are
// forgotten the moment anything is saved in the admin panel.
app.use('/api/admin', require('./lib/publicCache').clearAfterAdminChange);

app.use('/api/auth', require('./routes/authPostgres'));
app.use('/api/admin/auth', require('./routes/adminAuthPostgres'));
app.use('/api/products', require('./routes/productsPostgres'));
app.use('/api/categories', require('./routes/categoriesPostgres'));
app.use('/api/attributes', require('./routes/attributesPostgres'));
app.use('/api', require('./routes/productTypesPostgres'));
app.use('/api/homepage', require('./routes/homepagePostgres'));
app.use('/api/about', require('./routes/aboutPostgres'));
app.use('/api/seo', require('./routes/seoPostgres'));
app.use('/api/settings', require('./routes/settingsPostgres'));
app.use('/api/social-links', require('./routes/socialLinksPostgres'));
app.use('/api/inquiries', require('./routes/inquiriesPostgres'));
app.use('/api/cart', require('./routes/cartPostgres'));
app.use('/api/saved-items', require('./routes/savedItemsPostgres'));
app.use('/api/account', require('./routes/accountPostgres'));
app.use('/api/contact', require('./routes/contactPostgres'));
app.use('/api/exclusive', require('./routes/exclusivePostgres'));
app.use('/api/admin/products', require('./routes/adminProductsPostgres'));
app.use('/api/admin/offers', require('./routes/adminOffersPostgres'));
app.use('/api/admin/catalog-order', require('./routes/adminCatalogOrderPostgres'));
app.use('/api/admin/exclusive', require('./routes/adminExclusivePostgres'));
app.use('/api/admin/product-badges', require('./routes/adminProductBadgesPostgres'));
app.use('/api/admin/categories', require('./routes/adminCategoriesPostgres'));
app.use('/api/admin/attributes', require('./routes/adminAttributesPostgres'));
app.use('/api/admin', require('./routes/adminProductTypesPostgres'));
app.use('/api/admin/customers', require('./routes/adminUsersPostgres'));
app.use('/api/admin/homepage', require('./routes/adminHomepagePostgres'));
app.use('/api/admin/about', require('./routes/adminAboutPostgres'));
app.use('/api/admin/seo', require('./routes/adminSeoPostgres'));
app.use('/api/admin/meta-pixel', require('./routes/adminMetaPixelPostgres'));
app.use('/api/admin/google-tag', require('./routes/adminGoogleTagPostgres'));
app.use('/api/admin/settings', require('./routes/adminSettingsPostgres'));
app.use('/api/admin/social-links', require('./routes/adminSocialLinksPostgres'));
app.use('/api/admin/roles', require('./routes/adminRolesPostgres'));
app.use('/api/admin/audit', require('./routes/adminAuditPostgres'));
app.use('/api/admin/dashboard', require('./routes/adminDashboardPostgres'));
app.use('/api/admin/contact', require('./routes/adminContactPostgres'));
app.use('/api/admin/inquiries', require('./routes/adminInquiriesPostgres'));

// The page templates are plain HTML, so the browser sees <img src="{{ x }}">
// before the page code fills in the real address and requests that literal
// text. Answer those with an empty 204 instead of a 404 error.
app.get(/%7B%7B|\{\{/, (req, res) => res.set('Cache-Control', 'public, max-age=86400').status(204).end());

app.use('/uploads', express.static(env.uploadsDir));
// Every upload is stored in R2. A file that isn't on this server's disk —
// Render's disk is wiped on each deploy, hover previews only ever live in
// R2, old links in emails or saved carts — is served from R2 instead.
app.get('/uploads/*', (req, res, next) => {
  const key = decodeURIComponent(req.path.replace(/^\/uploads\//, ''));
  if (!key || key.includes('..')) return next();
  try {
    const url = require('./services/r2Storage').getPublicUrl(key);
    res.set('Cache-Control', 'public, max-age=86400');
    return res.redirect(302, url);
  } catch (_) {
    return next();
  }
});
// Only the website's own public files are served from the project folder.
// That folder also holds the server code, logs, .git and old data files —
// none of which may ever be downloadable — so instead of serving everything
// in it, anything not on this list is a 404.
const PUBLIC_FILE = new RegExp([
  '^/[A-Za-z0-9_-]+\\.dc\\.html$',
  '^/(index|404)\\.html$',
  '^/(robots\\.txt|favicon\\.svg|favicon-32\\.png|apple-touch-icon\\.png)$',
  '^/(support|product-media|video-frame)\\.js$',
  '^/utils/[A-Za-z0-9_-]+\\.js$',
  '^/vendor/[A-Za-z0-9_.-]+\\.js$',
  '^/_ds/[A-Za-z0-9_./-]+\\.(css|woff2?|ttf|otf|svg|png|jpe?g|webp|gif)$',
].join('|'));
// The home page's address is the site itself ("/", served by lib/pages.js).
// Its old addresses — /Home.dc.html (links, bookmarks, search results, sent
// emails) and /index.html — move there permanently, keeping any ?query
// (e.g. ?cart=open), so search engines carry the home page's standing over.
app.get(['/Home.dc.html', '/index.html'], (req, res) => {
  const q = req.originalUrl.indexOf('?');
  res.redirect(301, '/' + (q === -1 ? '' : req.originalUrl.slice(q)));
});
// The Exclusive Collection page (lib/exclusive.js) exists only for members.
// A signed-in customer who isn't one gets the ordinary "page not found",
// exactly like any address that doesn't exist; a signed-out visitor is
// asked to sign in first (so a member's bookmark keeps working).
{
  const exclusive = require('./lib/exclusive');
  app.get('/' + exclusive.PAGE, async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const id = exclusive.sessionCustomerId(req);
    if (!id) return res.redirect(302, '/Login.dc.html?next=' + encodeURIComponent(exclusive.PAGE));
    try {
      if (await exclusive.isMemberId(id)) return next();
    } catch (err) { return next(err); }
    return res.status(404).sendFile(path.join(env.rootDir, '404.html'));
  });
}
app.get('/favicon.ico', (req, res) => res.redirect(301, '/favicon-32.png'));
// Pages (lib/pages.js): versioned file addresses (lib/assets.js), and on
// storefront pages the marketing tags switched on in the admin panel (Meta
// Pixel, Google Tag Manager — lib/siteTags.js) and instant page loads.
const assets = require('./lib/assets').createAssets(env.rootDir);
app.use(require('./lib/pages').pageMiddleware(env.rootDir, assets));
const servePublic = express.static(env.rootDir, { dotfiles: 'deny', index: false });
// A site file asked for with its current version (?v=…) never changes:
// the browser may keep it for a year without asking again.
const serveImmutable = express.static(env.rootDir, { dotfiles: 'deny', index: false, maxAge: '365d', immutable: true });
const versionedFile = assets.versionedFiles(serveImmutable);
app.use((req, res, next) => {
  if ((req.method === 'GET' || req.method === 'HEAD') && PUBLIC_FILE.test(req.path) && !req.path.includes('..')) {
    return versionedFile(req, res, () => servePublic(req, res, next));
  }
  return next();
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
// Any other address: the friendly "page not found" page.
app.use((req, res) => res.status(404).sendFile(require('path').join(env.rootDir, '404.html')));
app.use(errorHandler);

module.exports = app;
