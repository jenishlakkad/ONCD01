// Inquiry channels — Admin › Settings › Inquiry Channels.
//
// WhatsApp, Email and LINE are the ways a customer sends an inquiry: from
// the Inquiry Cart, a piece's Inquire button and the Contact page. The
// contact details live in site_settings (whatsapp_number; inquiry_email, or
// support_email when that's empty; line_id). Who may use each channel is
// kept as JSON in the reserved seo_pages row '_inquiry_channels' (no schema
// change — see lib/tagSettingsStore.js):
//
//   { "whatsapp": "approved", "email": "all", "line": "approved" }
//
//   all       everyone
//   approved  signed-in customers whose account is approved — the same rule
//             as prices. Everyone else sees the channel locked, with a
//             prompt to sign in or register.
//   off       not offered anywhere
//
// With no row yet, the defaults are exactly the rule the website had before
// this could be changed.
//
// A channel's contact detail reaches a browser only when that visitor may
// use the channel: a number hidden by the page is still in the page.

const { createStore } = require('./tagSettingsStore');

const CHANNELS = [
  { key: 'whatsapp', label: 'WhatsApp', field: 'whatsappNumber', what: 'WhatsApp number' },
  { key: 'email', label: 'Email', field: 'inquiryEmail', what: 'inquiry email' },
  { key: 'line', label: 'LINE', field: 'lineId', what: 'LINE ID' },
];
const KEYS = CHANNELS.map((c) => c.key);
const LABEL = Object.fromEntries(CHANNELS.map((c) => [c.key, c.label]));
const AUDIENCES = ['all', 'approved', 'off'];
const AUDIENCE_LABEL = { all: 'Everyone', approved: 'Approved users only', off: 'Off' };
const DEFAULTS = Object.freeze({ whatsapp: 'approved', email: 'all', line: 'approved' });

function normalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const k of KEYS) out[k] = AUDIENCES.includes(src[k]) ? src[k] : DEFAULTS[k];
  return out;
}

const store = createStore({ key: '_inquiry_channels', label: 'Inquiry channels (Admin › Settings)', normalize });

// Never throws: if the row can't be read, the defaults (the old fixed rule).
async function getAudiences() {
  try { return await store.getSettings(); } catch (_) { return normalize(null); }
}

const clean = (v) => (v == null ? '' : String(v).trim());

// The contact behind each channel, from a site_settings row.
function contactsOf(row) {
  const s = row || {};
  return {
    whatsapp: clean(s.whatsapp_number),
    email: clean(s.inquiry_email) || clean(s.support_email),
    line: clean(s.line_id),
  };
}

const isApproved = (viewer) => !!viewer && viewer.status === 'approved';
const canUse = (audience, viewer) => audience === 'all' || (audience === 'approved' && isApproved(viewer));

// Channels that are switched on AND have a contact — the ones the website
// offers at all.
function offered(row, audiences) {
  const contacts = contactsOf(row);
  const aud = normalize(audiences);
  return KEYS.filter((k) => aud[k] !== 'off' && contacts[k]);
}

// The contact fields of GET /api/settings/public for this visitor, plus
// `channels`: [{ key, label, audience, open }] — what to offer, and whether
// THIS visitor may use it. A channel they can't use comes without its
// contact, so the page can only show it locked.
function publicView(row, audiences, viewer) {
  const s = row || {};
  const aud = normalize(audiences);
  const channels = offered(s, aud).map((key) => ({ key, label: LABEL[key], audience: aud[key], open: canUse(aud[key], viewer) }));
  const open = (k) => channels.some((c) => c.key === k && c.open);
  return {
    whatsapp: open('whatsapp') ? clean(s.whatsapp_number) : null,
    // Empty inquiry_email: the page uses the (public) support address.
    inquiryEmail: open('email') ? clean(s.inquiry_email) || null : null,
    lineId: open('line') ? clean(s.line_id) : null,
    // Skype isn't offered on the website any more; approved accounts only, as before.
    skypeId: isApproved(viewer) ? clean(s.skype_id) || null : null,
    channels,
  };
}

// May this visitor send an inquiry by `channel`? → null, or the reason not.
function refusal(channel, audiences, viewer) {
  if (channel === 'skype') {
    return isApproved(viewer) ? null : 'Skype inquiries are reserved for approved trade accounts.';
  }
  const audience = normalize(audiences)[channel];
  if (!audience) return 'Invalid channel.';
  if (audience === 'off') return `${LABEL[channel]} isn’t offered for inquiries right now. Please choose another way to send it.`;
  if (!canUse(audience, viewer)) return `${LABEL[channel]} inquiries are for approved trade accounts. Please sign in, or choose another way to send it.`;
  return null;
}

// ── Admin › Settings: checking what's typed ────────────────────────────────
const EMAIL_RE = /^[^\s@<>()[\]",;:\\]+@[^\s@<>()[\]",;:\\]+\.[^\s@<>()[\]",;:\\]{2,}$/;
const LINE_RE = /^[@~]?[A-Za-z0-9._-]{2,40}$/;

// "https://line.me/R/ti/p/@oncd", "line.me/ti/p/~oncd.hk" or "%40oncd"
// pasted in place of the ID → the ID.
function tidyLineId(v) {
  let s = clean(v);
  const m = /(?:^|\/\/|\.)line\.me\/(?:R\/)?ti\/p\/([^/?#\s]+)/i.exec(s);
  if (m) s = m[1];
  try { s = decodeURIComponent(s); } catch (_) { /* keep as typed */ }
  return s.trim();
}

function whatsappProblem(v) {
  if (!v) return null;
  if (v.length > 32 || !/^\+?[\d\s().-]+$/.test(v)) return 'WhatsApp number: use digits only, starting with + and your country code — e.g. +852 5123 4567.';
  const digits = v.replace(/\D/g, '');
  if (digits.startsWith('0')) return 'WhatsApp number: start with + and your country code instead of 0 — e.g. +852 5123 4567.';
  if (digits.length < 8 || digits.length > 15) return 'WhatsApp number: it should have 8 to 15 digits, counting the country code.';
  return null;
}
function emailProblem(v, what) {
  if (!v) return null;
  if (v.length > 254 || !EMAIL_RE.test(v)) return `${what}: that isn’t an email address — it should look like sales@yourcompany.com.`;
  return null;
}
function lineProblem(v) {
  if (!v) return null;
  if (!LINE_RE.test(v)) return 'LINE ID: letters, numbers, dots, dashes and underscores only — e.g. @oncd (an official account) or oncd.hk.';
  return null;
}

// The Settings form → { values } or { error, field }.
// values: { siteName, supportEmail, whatsappNumber, inquiryEmail, lineId, skypeId, channels? }
function validateForm(body) {
  const b = body && typeof body === 'object' ? body : {};
  const values = {
    siteName: clean(b.siteName),
    supportEmail: clean(b.supportEmail),
    whatsappNumber: clean(b.whatsappNumber),
    inquiryEmail: clean(b.inquiryEmail),
    lineId: tidyLineId(b.lineId),
    skypeId: clean(b.skypeId),
  };
  if (values.siteName.length > 80) return { error: 'Site Name: keep it to 80 characters or fewer.', field: 'siteName' };
  let problem = emailProblem(values.supportEmail, 'Support Email');
  if (problem) return { error: problem, field: 'supportEmail' };
  if ((problem = whatsappProblem(values.whatsappNumber))) return { error: problem, field: 'whatsappNumber' };
  if ((problem = emailProblem(values.inquiryEmail, 'Email for Inquiries'))) return { error: problem, field: 'inquiryEmail' };
  if ((problem = lineProblem(values.lineId))) return { error: problem, field: 'lineId' };
  if (values.skypeId.length > 64) return { error: 'Skype ID is too long.', field: 'skypeId' };

  if (b.channels !== undefined) {
    const ch = b.channels;
    if (!ch || typeof ch !== 'object') return { error: 'Choose who can use each inquiry channel.', field: 'channels' };
    for (const { key, label } of CHANNELS) {
      if (!AUDIENCES.includes(ch[key])) return { error: `${label}: choose Everyone, Approved users only or Off.`, field: `channel-${key}` };
    }
    values.channels = normalize(ch);
  }
  return { values };
}

// A customer must always have some way to reach the desk.
function noChannelError(row, audiences) {
  if (offered(row, audiences).length) return null;
  return {
    error: 'Customers need at least one way to send you an inquiry. Set a channel to Everyone or Approved users only, with its contact filled in.',
    field: 'channels',
  };
}

// Audit trail parts for the channels' audiences.
function describeAudienceChanges(before, after) {
  const a = normalize(before), b = normalize(after);
  return CHANNELS.filter(({ key }) => a[key] !== b[key])
    .map(({ key, label }) => `${label}: ${AUDIENCE_LABEL[a[key]]} → ${AUDIENCE_LABEL[b[key]]}`);
}

module.exports = {
  CHANNELS, KEYS, LABEL, AUDIENCES, AUDIENCE_LABEL, DEFAULTS,
  normalize, store, getAudiences, contactsOf, offered, publicView, refusal, canUse, isApproved,
  validateForm, noChannelError, describeAudienceChanges, tidyLineId,
};
