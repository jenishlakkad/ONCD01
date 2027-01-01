const express = require('express');
const db = require('../db/postgres');
const { asyncRoute, ApiError } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');
const { writeAudit } = require('../lib/auditPostgres');
const inquiryChannels = require('../lib/inquiryChannels');
const emailTemplates = require('../lib/emailTemplates');

// Admin › Settings: site identity, inquiry channels (the contacts in
// site_settings, who may use each one in lib/inquiryChannels.js), price
// visibility.

const router = express.Router();
router.use(requireAdmin, requirePermission('settings', 'manage'));

const VALID_PRICE_MODES = ['show', 'hide', 'contact', 'approved'];
const PRICE_LABELS = { show: 'Show Prices to Everyone', hide: 'Hide Prices Entirely', contact: 'Contact for Price', approved: 'Show Prices Only to Approved Users' };

const iso = (d) => (d ? new Date(d).toISOString() : '');

// What the page edits, plus `version`: changes whenever either store is
// saved, so a save based on an older copy can be refused.
async function load() {
  const [s, ch] = await Promise.all([
    db.get('SELECT * FROM site_settings WHERE id = 1').then((r) => r || {}),
    inquiryChannels.store.getState({ fresh: true }),
  ]);
  return {
    row: s,
    data: {
      siteName: s.site_name || '', supportEmail: s.support_email || '',
      whatsappNumber: s.whatsapp_number || '', inquiryEmail: s.inquiry_email || '',
      lineId: s.line_id || '', skypeId: s.skype_id || '', priceMode: s.price_mode || 'approved',
      channels: ch.settings,
      version: `${iso(s.updated_at)}|${iso(ch.updatedAt)}`,
    },
  };
}

router.get('/', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { data } = await load();
  // The old "Prices" master switch (feature_flags.prices) used to live on
  // Product Types. It still overrides every mode below when it's off, so
  // Settings shows it and can switch it back on.
  const flag = await db.get("SELECT enabled FROM feature_flags WHERE key = 'prices'").catch(() => null);
  res.json({ data: { ...data, pricesMasterOff: !!flag && flag.enabled === false } });
}));

// "Changed WhatsApp number", "Added LINE ID", "Removed inquiry email"…
function contactChange(what, before, after) {
  if ((before || '') === (after || '')) return null;
  if (!before) return `Added ${what}`;
  if (!after) return `Removed ${what}`;
  return `Changed ${what}`;
}

router.put('/', asyncRoute(async (req, res) => {
  const b = req.body || {};
  const priceMode = b.priceMode || 'approved';
  if (!VALID_PRICE_MODES.includes(priceMode)) {
    throw new ApiError(400, `Invalid price mode. Use one of: ${VALID_PRICE_MODES.join(', ')}.`);
  }
  const { values, error, field } = inquiryChannels.validateForm(b);
  if (error) return res.status(400).json({ error, field });

  const current = await load();
  // Two admins editing at once: the second save would silently undo the
  // first. The page sends the version it loaded.
  if (typeof b.baseVersion === 'string' && b.baseVersion !== current.data.version) {
    throw new ApiError(409, 'Someone else saved the settings a moment ago. Reload the page to see their changes, then make yours again.');
  }
  // A page loaded before channels could be chosen doesn't send them: the
  // saved choices stay.
  const channels = values.channels || current.data.channels;
  const nextRow = {
    support_email: values.supportEmail, whatsapp_number: values.whatsappNumber,
    inquiry_email: values.inquiryEmail, line_id: values.lineId,
  };
  const none = inquiryChannels.noChannelError(nextRow, channels);
  if (none) return res.status(400).json(none);

  const before = current.data;
  const channelChanges = inquiryChannels.describeAudienceChanges(before.channels, channels);
  await db.transaction(async (client) => {
    await client.query(
      `UPDATE site_settings SET site_name = $1, support_email = $2, whatsapp_number = $3, inquiry_email = $4, line_id = $5, skype_id = $6, price_mode = $7, updated_at = NOW() WHERE id = 1`,
      [values.siteName || null, values.supportEmail || null, values.whatsappNumber || null, values.inquiryEmail || null, values.lineId || null, values.skypeId || null, priceMode]
    );
    if (values.channels) await inquiryChannels.store.saveWith(client, channels);
  });
  await inquiryChannels.store.reload();
  if (emailTemplates.clearBrandCache) emailTemplates.clearBrandCache();

  // One audit entry naming what changed (nothing changed → none).
  const parts = [
    before.siteName !== values.siteName ? 'Changed site name' : null,
    contactChange('support email', before.supportEmail, values.supportEmail),
    contactChange('WhatsApp number', before.whatsappNumber, values.whatsappNumber),
    contactChange('inquiry email', before.inquiryEmail, values.inquiryEmail),
    contactChange('LINE ID', before.lineId, values.lineId),
    ...channelChanges,
  ].filter(Boolean);
  const priceChanged = before.priceMode !== priceMode;
  if (priceChanged && !parts.length) {
    await writeAudit({ actor: req.adminUser.full_name, action: 'Updated price visibility', target: PRICE_LABELS[priceMode] || priceMode, module: 'Settings' });
  } else if (parts.length || priceChanged) {
    if (priceChanged) parts.push(`Prices: ${PRICE_LABELS[priceMode] || priceMode}`);
    const onlyChannels = channelChanges.length && parts.length === channelChanges.length;
    let target = parts.join(' · ');
    if (target.length > 240) target = target.slice(0, 237) + '…';
    await writeAudit({ actor: req.adminUser.full_name, action: onlyChannels ? 'Updated inquiry channels' : 'Updated settings', target, module: 'Settings' });
  }

  const { data } = await load();
  res.json({ data: { updated: true, ...data } });
}));

router.post('/prices-master-on', asyncRoute(async (req, res) => {
  await db.query("UPDATE feature_flags SET enabled = TRUE WHERE key = 'prices'");
  await writeAudit({ actor: req.adminUser.full_name, action: 'Turned prices back on', target: 'Old prices master switch', module: 'Settings' });
  res.json({ data: { pricesMasterOff: false } });
}));

module.exports = router;
