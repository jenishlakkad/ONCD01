// Public site settings (site identity + inquiry contact channels), admin-managed
// via AdminSettings.dc.html. Used so contact buttons/links always reflect the
// current WhatsApp/email/LINE values instead of hardcoded ones.
//
// The answer depends on the visitor: a channel for approved accounts only
// (Admin › Settings › Inquiry Channels) comes with its number/ID only for
// them. So the copy kept for the next page's first paint is split:
//   localStorage   — what ANY visitor may see (it outlives the session)
//   sessionStorage — an approved account's own view; this tab only, and
//                    dropped at sign-out (utils/customerAuth.js)
// Pages read them synchronously in their state initializers.
export const GUEST_KEY = 'oncd_public_settings_v1';
export const MEMBER_KEY = 'oncd_public_settings_member_v1';
const DEFAULTS = { siteName: 'ONCD', supportEmail: '', whatsapp: '', inquiryEmail: '', lineId: '', skypeId: '', priceMode: 'approved' };

// The same answer as a guest would get it.
function guestView(data) {
  const d = { ...(data || {}) };
  delete d.cached;
  if (Array.isArray(d.channels)) {
    d.channels = d.channels.map((c) => ({ ...c, open: c.audience === 'all' }));
    const pub = (k) => d.channels.some((c) => c.key === k && c.open);
    if (!pub('whatsapp')) d.whatsapp = null;
    if (!pub('email')) d.inquiryEmail = null;
    if (!pub('line')) d.lineId = null;
  } else {
    // An answer from before channels could be chosen: WhatsApp and LINE
    // were for approved accounts.
    d.whatsapp = null; d.lineId = null;
  }
  d.skypeId = null;
  return d;
}
const hasMore = (data) => !!data && (!!data.skypeId || (Array.isArray(data.channels) && data.channels.some((c) => c.open && c.audience !== 'all')));

const hint = () => { try { return localStorage.getItem('aurum_session_hint') === '1'; } catch { return false; } };

// The last answer kept on this device (member copy only while signed in), or null.
export function readCachedPublicSettings() {
  try {
    const member = hint() ? sessionStorage.getItem(MEMBER_KEY) : null;
    const parsed = JSON.parse(member || localStorage.getItem(GUEST_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { return null; }
}

export function forgetMemberSettings() {
  try { sessionStorage.removeItem(MEMBER_KEY); } catch {}
}

export async function fetchPublicSettings() {
  try {
    const res = await fetch('/api/settings/public', { credentials: 'same-origin' });
    const json = await res.json();
    if (!res.ok) throw new Error();
    const data = json.data || {};
    try { localStorage.setItem(GUEST_KEY, JSON.stringify(guestView(data))); } catch {}
    try {
      if (hasMore(data)) sessionStorage.setItem(MEMBER_KEY, JSON.stringify(data));
      else sessionStorage.removeItem(MEMBER_KEY);
    } catch {}
    return data;
  } catch {
    return readCachedPublicSettings() || { ...DEFAULTS };
  }
}
