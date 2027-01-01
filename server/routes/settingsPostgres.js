const express = require('express');
const db = require('../db/postgres');
const publicCache = require('../lib/publicCache');
const { asyncRoute } = require('../middleware/errorHandler');
const inquiryChannels = require('../lib/inquiryChannels');
const { getViewer } = require('../lib/publicProducts');

// GET /api/settings/public — the site's name, support email, price mode and
// inquiry channels, for every storefront page (utils/settings.js). Only
// these fields ever leave site_settings.
//
// The inquiry channels follow Admin › Settings › Inquiry Channels: a
// WhatsApp number, inquiry email or LINE ID is included only when this
// visitor may use that channel (lib/inquiryChannels.js) — like prices, so
// a channel for approved accounts never reaches anyone else's browser.

const router = express.Router();

router.get('/public', asyncRoute(async (req, res) => {
  // The answer depends on who's asking: never stored by shared caches.
  res.set('Cache-Control', 'private, no-cache');
  const [s, audiences, viewer] = await Promise.all([
    publicCache.get('SELECT * FROM site_settings WHERE id = 1').then((r) => r || {}),
    inquiryChannels.getAudiences(),
    getViewer(req).catch(() => null), // unknown → treated as a guest
  ]);
  res.json({
    data: {
      siteName: s.site_name || null,
      supportEmail: s.support_email || null,
      priceMode: s.price_mode || 'approved',
      ...inquiryChannels.publicView(s, audiences, viewer),
    },
  });
}));

module.exports = router;
