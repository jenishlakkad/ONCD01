// Social media links — the settings behind Admin › Social Media and the
// list each visitor gets (GET /api/social-links), shown by
// utils/socialLinks.js in every storefront footer and on the Contact page.
//
// Who sees a link works like prices (lib/priceVisibility.js): "Everyone",
// or "Approved users only" — signed-in customers whose account is
// approved. The decision is made here, on the server, so a link meant for
// approved users never reaches anyone else's browser.
//
// Settings: reserved seo_pages row '_social_links' (lib/tagSettingsStore.js
// — no table of its own, so no database change was needed). Until an admin
// saves there is no row: the section is on, for everyone, with no links.

const crypto = require('crypto');
const { createStore } = require('./tagSettingsStore');

const ROW_KEY = '_social_links';
const MAX_LINKS = 30;
const MAX_LABEL = 40;
const MAX_URL = 500;
const AUDIENCES = ['all', 'approved'];

// handleUrl: where "@name" typed in the admin page leads ({h} = the name).
// domains: the addresses a link for this platform normally uses — the admin
// page warns (doesn't refuse) when a link is elsewhere, as short links and
// link-in-bio pages are fine. The icons are in utils/socialIcons.js.
const PLATFORMS = [
  { key: 'instagram', label: 'Instagram', domains: ['instagram.com', 'instagr.am'], handleUrl: 'https://www.instagram.com/{h}/', example: 'instagram.com/yourname or @yourname' },
  { key: 'facebook', label: 'Facebook', domains: ['facebook.com', 'fb.com', 'fb.me'], handleUrl: 'https://www.facebook.com/{h}', example: 'facebook.com/yourpage' },
  { key: 'x', label: 'X (Twitter)', domains: ['x.com', 'twitter.com'], handleUrl: 'https://x.com/{h}', example: 'x.com/yourname or @yourname' },
  { key: 'linkedin', label: 'LinkedIn', domains: ['linkedin.com', 'lnkd.in'], handleUrl: '', example: 'linkedin.com/company/yourcompany' },
  { key: 'youtube', label: 'YouTube', domains: ['youtube.com', 'youtu.be'], handleUrl: 'https://www.youtube.com/@{h}', example: 'youtube.com/@yourchannel or @yourchannel' },
  { key: 'tiktok', label: 'TikTok', domains: ['tiktok.com'], handleUrl: 'https://www.tiktok.com/@{h}', example: 'tiktok.com/@yourname or @yourname' },
  { key: 'pinterest', label: 'Pinterest', domains: ['pinterest.com', 'pin.it', 'pinterest.co.uk', 'pinterest.com.au', 'pinterest.ca', 'pinterest.jp'], handleUrl: 'https://www.pinterest.com/{h}/', example: 'pinterest.com/yourname or @yourname' },
  { key: 'threads', label: 'Threads', domains: ['threads.net', 'threads.com'], handleUrl: 'https://www.threads.net/@{h}', example: 'threads.net/@yourname or @yourname' },
  { key: 'whatsapp', label: 'WhatsApp', domains: ['whatsapp.com', 'wa.me'], handleUrl: '', example: 'whatsapp.com/channel/… or wa.me/85212345678' },
  { key: 'telegram', label: 'Telegram', domains: ['t.me', 'telegram.me', 'telegram.org'], handleUrl: 'https://t.me/{h}', example: 't.me/yourname or @yourname' },
  { key: 'wechat', label: 'WeChat', domains: ['weixin.qq.com', 'wechat.com', 'qq.com'], handleUrl: '', example: 'your WeChat link, e.g. weixin.qq.com/…' },
  { key: 'xiaohongshu', label: 'Xiaohongshu (RED)', domains: ['xiaohongshu.com', 'xhslink.com'], handleUrl: '', example: 'xiaohongshu.com/user/profile/…' },
  { key: 'weibo', label: 'Weibo', domains: ['weibo.com', 'weibo.cn'], handleUrl: 'https://weibo.com/{h}', example: 'weibo.com/yourname' },
  { key: 'line', label: 'LINE', domains: ['line.me', 'lin.ee'], handleUrl: 'https://line.me/R/ti/p/@{h}', example: 'line.me/R/ti/p/@yourid or @yourid' },
  { key: 'snapchat', label: 'Snapchat', domains: ['snapchat.com'], handleUrl: 'https://www.snapchat.com/add/{h}', example: 'snapchat.com/add/yourname or @yourname' },
  { key: 'other', label: 'Other link', domains: [], handleUrl: '', example: 'any web address, e.g. yourblog.com' },
];
const PLATFORM = Object.fromEntries(PLATFORMS.map((p) => [p.key, p]));

// ── Cleaning what an admin typed ─────────────────────────────────────
// "@name" → the platform's profile address; "instagram.com/x" → https://…
// Returns the address, '' for nothing typed, or null if it can't be a web
// address. Only http(s) — never javascript:, data:, mailto: and the like
// (email and phone belong in Admin › Settings).
function cleanUrl(platform, input) {
  let s = String(input == null ? '' : input).trim();
  if (!s) return '';
  const p = PLATFORM[platform] || PLATFORM.other;
  const handle = /^@([A-Za-z0-9._-]{1,64})$/.exec(s);
  if (handle) return p.handleUrl ? p.handleUrl.replace('{h}', handle[1]) : null;
  if (/^\/\//.test(s)) s = 'https:' + s;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:/]+\.[^:/]+:\d/.test(s)) return null; // mailto:, javascript:, …
    s = 'https://' + s;
  }
  let u;
  try { u = new URL(s); } catch (_) { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/i.test(u.hostname)) return null;
  const href = u.href;
  return href.length > MAX_URL ? null : href;
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./i, ''); } catch (_) { return ''; }
}

function cleanLabel(v) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
}

function newId() {
  return 'l' + crypto.randomBytes(6).toString('hex');
}
const ID_RE = /^[a-z0-9]{4,24}$/i;

// What visitors see as the link's name: the admin's own name for it, else
// the platform's (for "Other link", the website's address).
function displayLabel(link) {
  if (link.label) return link.label;
  if (link.platform === 'other') return hostOf(link.url) || 'Website';
  return (PLATFORM[link.platform] || PLATFORM.other).label;
}

function defaults() {
  return { enabled: true, audience: 'all', placements: { footer: true, contact: true }, links: [] };
}

// Anything stored is reduced to exactly this shape. A stored link that
// can't be shown (no valid address) is dropped rather than shown broken.
function normalize(raw) {
  const d = defaults();
  const r = raw && typeof raw === 'object' ? raw : {};
  const pl = r.placements && typeof r.placements === 'object' ? r.placements : {};
  const links = [];
  const seenIds = new Set();
  for (const x of Array.isArray(r.links) ? r.links : []) {
    if (!x || typeof x !== 'object' || links.length >= MAX_LINKS) continue;
    const platform = PLATFORM[x.platform] ? x.platform : 'other';
    const url = cleanUrl(platform, x.url);
    if (!url) continue;
    let id = typeof x.id === 'string' && ID_RE.test(x.id) ? x.id : newId();
    if (seenIds.has(id)) id = newId();
    seenIds.add(id);
    links.push({
      id,
      platform,
      label: cleanLabel(x.label),
      url,
      enabled: x.enabled !== false,
      audience: AUDIENCES.includes(x.audience) ? x.audience : 'all',
    });
  }
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    // 'each' = every link has its own setting; otherwise one rule for all.
    audience: ['all', 'approved', 'each'].includes(r.audience) ? r.audience : d.audience,
    placements: {
      footer: typeof pl.footer === 'boolean' ? pl.footer : d.placements.footer,
      contact: typeof pl.contact === 'boolean' ? pl.contact : d.placements.contact,
    },
    links,
  };
}

const store = createStore({ key: ROW_KEY, label: 'Social media links (Admin › Social Media)', normalize });

// ── Saving (Admin › Social Media) ────────────────────────────────────
// Returns { settings } or { error, index } — index = the link to point at.
function validate(body) {
  const b = body && typeof body === 'object' ? body : {};
  const list = Array.isArray(b.links) ? b.links : [];
  if (list.length > MAX_LINKS) return { error: `You can add up to ${MAX_LINKS} links.` };
  const links = [];
  const byUrl = new Map();
  for (let i = 0; i < list.length; i++) {
    const x = list[i] && typeof list[i] === 'object' ? list[i] : {};
    const platform = PLATFORM[x.platform] ? x.platform : 'other';
    const name = `Link ${i + 1} (${cleanLabel(x.label) || PLATFORM[platform].label})`;
    const raw = String(x.url == null ? '' : x.url).trim();
    if (!raw) return { error: `${name}: enter the link address.`, index: i };
    const url = cleanUrl(platform, raw);
    if (!url) {
      if (/^@/.test(raw) && !PLATFORM[platform].handleUrl) return { error: `${name}: enter the full link address — an @name isn’t enough for ${PLATFORM[platform].label}.`, index: i };
      return { error: `${name}: that isn’t a web address. It should look like ${PLATFORM[platform].example}.`, index: i };
    }
    if (byUrl.has(url)) return { error: `${name} is the same address as link ${byUrl.get(url) + 1}.`, index: i };
    byUrl.set(url, i);
    links.push({
      id: typeof x.id === 'string' && ID_RE.test(x.id) ? x.id : newId(),
      platform,
      label: cleanLabel(x.label),
      url,
      enabled: x.enabled !== false,
      audience: x.audience === 'approved' ? 'approved' : 'all',
    });
  }
  const pl = b.placements && typeof b.placements === 'object' ? b.placements : {};
  return {
    settings: {
      enabled: b.enabled !== false,
      audience: ['all', 'approved', 'each'].includes(b.audience) ? b.audience : 'all',
      placements: { footer: pl.footer !== false, contact: pl.contact !== false },
      links,
    },
  };
}

// ── What a visitor gets ──────────────────────────────────────────────
function audienceOf(settings, link) {
  return settings.audience === 'each' ? link.audience : settings.audience;
}
function isApproved(viewer) {
  return !!(viewer && viewer.type === 'customer' && viewer.status === 'approved');
}

// viewer: null (guest) or { type: 'customer', status } (lib/publicProducts.js
// getViewer). Approved-only links are left out unless the viewer is an
// approved customer; `members` marks the ones they see because of it.
function visibleTo(settings, viewer) {
  const placements = { ...settings.placements };
  if (!settings.enabled) return { links: [], placements };
  const approved = isApproved(viewer);
  const links = settings.links
    .filter((l) => l.enabled)
    .filter((l) => audienceOf(settings, l) === 'all' || approved)
    .map((l) => ({ platform: l.platform, label: displayLabel(l), url: l.url, members: audienceOf(settings, l) === 'approved' }));
  return { links, placements };
}

// The addresses anyone may see — for search engines (lib/siteTags.js puts
// them in the home page's structured data as the business's profiles).
function publicProfileUrls(settings) {
  const v = visibleTo(settings, null);
  if (!v.placements.footer && !v.placements.contact) return []; // not on the website at all
  return v.links.filter((l) => l.platform !== 'other').map((l) => l.url);
}

// ── Audit summary ────────────────────────────────────────────────────
const AUD_LABEL = { all: 'everyone', approved: 'approved users only', each: 'chosen per link' };
function describeChanges(before, after) {
  const parts = [];
  if (before.enabled !== after.enabled) parts.push(after.enabled ? 'Section on' : 'Section off');
  if (before.audience !== after.audience) parts.push(`Shown to ${AUD_LABEL[after.audience]}`);
  if (before.placements.footer !== after.placements.footer) parts.push(after.placements.footer ? 'Added to footer' : 'Removed from footer');
  if (before.placements.contact !== after.placements.contact) parts.push(after.placements.contact ? 'Added to Contact page' : 'Removed from Contact page');
  const old = new Map(before.links.map((l) => [l.id, l]));
  const now = new Map(after.links.map((l) => [l.id, l]));
  for (const l of after.links) if (!old.has(l.id)) parts.push(`Added ${displayLabel(l)}`);
  for (const l of before.links) if (!now.has(l.id)) parts.push(`Removed ${displayLabel(l)}`);
  for (const l of after.links) {
    const o = old.get(l.id);
    if (!o) continue;
    const name = displayLabel(l);
    if (o.enabled !== l.enabled) parts.push(`${l.enabled ? 'Turned on' : 'Turned off'} ${name}`);
    if (o.url !== l.url) parts.push(`Changed ${name} address`);
    if (o.label !== l.label) parts.push(`Renamed ${displayLabel(o)} to ${name}`);
    if (o.platform !== l.platform) parts.push(`${name} is now ${PLATFORM[l.platform].label}`);
    if (o.audience !== l.audience && after.audience === 'each') parts.push(`${name}: ${AUD_LABEL[l.audience]}`);
  }
  const keptOld = before.links.filter((l) => now.has(l.id)).map((l) => l.id).join();
  const keptNew = after.links.filter((l) => old.has(l.id)).map((l) => l.id).join();
  if (keptOld !== keptNew) parts.push('Reordered');
  return parts;
}

module.exports = {
  ROW_KEY,
  MAX_LINKS,
  PLATFORMS,
  getState: store.getState,
  getSettings: store.getSettings,
  save: store.save,
  validate,
  cleanUrl,
  displayLabel,
  visibleTo,
  publicProfileUrls,
  describeChanges,
};
