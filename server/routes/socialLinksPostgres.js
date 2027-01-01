const express = require('express');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const socialLinks = require('../lib/socialLinks');
const { getViewer } = require('../lib/publicProducts');

// GET /api/social-links — the social links this visitor may see (Admin ›
// Social Media), for utils/socialLinks.js. Links set to "Approved users
// only" are included only for a signed-in, approved customer — the same
// rule as prices — so they never reach anyone else's browser.

const router = express.Router();

router.get('/', asyncRoute(async (req, res) => {
  // The answer depends on who's asking: never stored by shared caches.
  res.set('Cache-Control', 'private, no-cache');
  let settings;
  try {
    settings = await socialLinks.getSettings();
  } catch (_) {
    throw new ApiError(503, 'Social links are unavailable right now.');
  }
  let viewer = null;
  try { viewer = await getViewer(req); } catch (_) { viewer = null; } // unknown → treated as a guest
  res.json({ data: socialLinks.visibleTo(settings, viewer) });
}));

module.exports = router;
