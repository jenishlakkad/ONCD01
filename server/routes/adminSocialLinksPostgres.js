const express = require('express');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const socialLinks = require('../lib/socialLinks');

// Admin › Social Media. Part of the Settings permission (site details,
// inquiry channels, prices — and now the social links).

const router = express.Router();
router.use(requireAdmin);

function view(state) {
  return {
    settings: state.settings,
    saved: state.saved,
    updatedAt: state.updatedAt,
    platforms: socialLinks.PLATFORMS,
    maxLinks: socialLinks.MAX_LINKS,
  };
}

const sameTime = (a, b) => {
  const x = a ? new Date(a).getTime() : null;
  const y = b ? new Date(b).getTime() : null;
  return x === y;
};

router.get('/', requirePermission('settings', 'view'), asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: view(await socialLinks.getState({ fresh: true })) });
}));

router.put('/', requirePermission('settings', 'manage'), asyncRoute(async (req, res) => {
  const { settings, error, index } = socialLinks.validate(req.body);
  if (error) return res.status(400).json({ error, index: index === undefined ? null : index });

  const current = await socialLinks.getState({ fresh: true });
  // Two admins editing at once: the second save would silently undo the
  // first. The page sends the version it loaded; a different one on the
  // server means someone saved in between.
  const base = req.body && Object.prototype.hasOwnProperty.call(req.body, 'baseUpdatedAt') ? req.body.baseUpdatedAt : undefined;
  if (base !== undefined && current.saved && !sameTime(base, current.updatedAt)) {
    throw new ApiError(409, 'Someone else saved the social links a moment ago. Reload the page to see their changes, then make yours again.');
  }

  const before = current.settings;
  const state = await socialLinks.save(settings);
  const changes = socialLinks.describeChanges(before, state.settings);
  if (changes.length) {
    let action = 'Updated social media links';
    if (before.enabled !== state.settings.enabled) action = state.settings.enabled ? 'Turned social media links on' : 'Turned social media links off';
    let target = changes.join(' · ');
    if (target.length > 240) target = target.slice(0, 237) + '…';
    await writeAudit({ actor: req.adminUser.full_name, action, target, module: 'Settings' });
  }
  res.json({ data: view(state) });
}));

module.exports = router;
