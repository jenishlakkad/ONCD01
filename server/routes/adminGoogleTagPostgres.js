const express = require('express');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const googleTagManager = require('../lib/googleTagManager');
const metaPixel = require('../lib/metaPixel');

// Admin › Google Tag Manager. Same permission as SEO and Meta Pixel: they
// all decide what goes into the website's page <head>.

const router = express.Router();
router.use(requireAdmin);

async function view(state) {
  // The page warns against adding the Meta Pixel inside GTM while the
  // website already sends it (it would count every visit twice).
  const meta = await metaPixel.getSettings().catch(() => null);
  return {
    settings: state.settings,
    saved: state.saved,
    updatedAt: state.updatedAt,
    events: googleTagManager.EVENTS,
    defaultContainerId: googleTagManager.DEFAULT_CONTAINER_ID,
    metaPixelLive: metaPixel.isLive(meta),
  };
}

router.get('/', requirePermission('seo', 'view'), asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await view(await googleTagManager.getState({ fresh: true })) });
}));

router.put('/', requirePermission('seo', 'manage'), asyncRoute(async (req, res) => {
  const { settings, error } = googleTagManager.validate(req.body);
  if (error) throw new ApiError(400, error);
  const before = (await googleTagManager.getState({ fresh: true })).settings;
  const state = await googleTagManager.save(settings);

  const now = state.settings;
  let action = 'Updated Google Tag Manager settings';
  if (before.enabled !== now.enabled) action = now.enabled ? 'Turned Google Tag Manager on' : 'Turned Google Tag Manager off';
  else if (before.containerId !== now.containerId) action = 'Changed Google Tag Manager container';
  await writeAudit({
    actor: req.adminUser.full_name,
    action,
    target: now.containerId || 'Google Tag Manager',
    module: 'SEO',
  });
  res.json({ data: await view(state) });
}));

module.exports = router;
