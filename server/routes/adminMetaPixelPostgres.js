const express = require('express');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const metaPixel = require('../lib/metaPixel');

// Admin › Meta Pixel. Same permission as SEO: both decide what goes into
// the website's page <head>.

const router = express.Router();
router.use(requireAdmin);

function view(state) {
  return {
    settings: state.settings,
    saved: state.saved,
    updatedAt: state.updatedAt,
    events: metaPixel.EVENTS,
    defaultPixelId: metaPixel.DEFAULT_PIXEL_ID,
    defaultDomainVerification: metaPixel.DEFAULT_DOMAIN_VERIFICATION,
  };
}

router.get('/', requirePermission('seo', 'view'), asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: view(await metaPixel.getState({ fresh: true })) });
}));

router.put('/', requirePermission('seo', 'manage'), asyncRoute(async (req, res) => {
  const { settings, error } = metaPixel.validate(req.body);
  if (error) throw new ApiError(400, error);
  const before = (await metaPixel.getState({ fresh: true })).settings;
  // Sent without a verification code (an admin page opened before the
  // setting existed): keep the saved one.
  if (settings.domainVerification === undefined) settings.domainVerification = before.domainVerification;
  const state = await metaPixel.save(settings);

  const now = state.settings;
  let action = 'Updated Meta Pixel settings';
  if (before.enabled !== now.enabled) action = now.enabled ? 'Turned Meta Pixel on' : 'Turned Meta Pixel off';
  else if (before.pixelId !== now.pixelId) action = 'Changed Meta Pixel ID';
  else if (before.domainVerification !== now.domainVerification) {
    action = now.domainVerification ? 'Changed Meta domain verification' : 'Removed Meta domain verification';
  }
  await writeAudit({
    actor: req.adminUser.full_name,
    action,
    target: /domain verification/.test(action)
      ? (now.domainVerification ? `Home page code ${now.domainVerification}` : 'Home page')
      : (now.pixelId ? `Pixel ${now.pixelId}` : 'Meta Pixel'),
    module: 'SEO',
  });
  res.json({ data: view(state) });
}));

module.exports = router;
