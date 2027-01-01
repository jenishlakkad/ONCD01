// Inquiry channels on the website — one set of rules for the Inquiry Cart
// (utils/cartDrawer.js), each piece's Inquire dialog, the Contact page and
// the account Dashboard. Who may use each channel is set in Admin ›
// Settings › Inquiry Channels.
//
// GET /api/settings/public (utils/settings.js) sends
//   channels: [{ key, label, audience: 'all'|'approved', open }]
// — only the channels that are switched on and have a contact. `open` says
// whether THIS visitor may use it; one they can't use arrives without its
// number/address/ID, so it can only be shown locked.

export const CHANNEL_LABEL = { whatsapp: 'WhatsApp', email: 'Email', line: 'LINE' };
const ORDER = ['whatsapp', 'email', 'line'];
// The fixed rule from before channels could be chosen — for an answer (or a
// copy saved by an older page) without `channels`.
const LEGACY = { whatsapp: 'approved', email: 'all', line: 'approved' };

const str = (v) => String(v == null ? '' : v).trim();

// Opens a chat with the business's LINE account. A personal LINE ID needs
// line.me/ti/p/~ID; an official account (@ID) uses line.me/R/ti/p/@ID.
export function lineChatUrl(id) {
  const v = str(id).replace(/^~/, '');
  if (!v) return '';
  return v.startsWith('@') ? 'https://line.me/R/ti/p/' + encodeURIComponent(v) : 'https://line.me/ti/p/~' + encodeURIComponent(v);
}

// Has this visit got any settings yet (an answer, or a copy saved by an
// earlier page)? Until then nothing is drawn, rather than a wrong guess.
export function settingsKnown(settings) {
  const s = settings || {};
  return Array.isArray(s.channels) || Object.prototype.hasOwnProperty.call(s, 'priceMode');
}

// The contact the settings carry for a channel ('' when absent).
export function contactOf(settings, key) {
  const s = settings || {};
  if (key === 'whatsapp') return str(s.whatsapp);
  if (key === 'email') return str(s.inquiryEmail) || str(s.supportEmail);
  if (key === 'line') return str(s.lineId);
  return '';
}

// [{ key, label, audience, open, locked }] in the site's order.
//   approved   — what the page knows about the visitor; decides only for
//                answers without `channels`, and with `optimistic`.
//   optimistic — trust `approved` for approved-only channels (the cart's
//                first frame, before this visit's answer arrives).
export function channelStates(settings, { approved = false, optimistic = false } = {}) {
  const s = settings || {};
  let list;
  if (Array.isArray(s.channels)) {
    list = s.channels
      .filter((c) => c && CHANNEL_LABEL[c.key] && (c.audience === 'all' || c.audience === 'approved'))
      .map((c) => ({ key: c.key, audience: c.audience, open: c.open === true || (optimistic && !!approved && c.audience === 'approved') }));
  } else {
    list = ORDER.filter((k) => contactOf(s, k))
      .map((k) => ({ key: k, audience: LEGACY[k], open: LEGACY[k] === 'all' || !!approved }));
  }
  const seen = new Set();
  return list
    .filter((c) => !seen.has(c.key) && seen.add(c.key))
    .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))
    .map((c) => ({ ...c, label: CHANNEL_LABEL[c.key], locked: !c.open }));
}

// Usable ones first (in the site's order), then the locked ones.
export function openFirst(list) {
  return [...list].sort((a, b) => (a.locked === b.locked ? ORDER.indexOf(a.key) - ORDER.indexOf(b.key) : a.locked ? 1 : -1));
}

const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// The line under the channel buttons when some are locked; null when none
// are. { text, signIn, tail } — signIn: follow with "Sign in or register
// {tail}" (visitors who aren't signed in).
export function lockNote(list, customer) {
  const locked = list.filter((c) => c.locked);
  if (!locked.length) return null;
  const open = list.filter((c) => !c.locked);
  const signedIn = !!(customer && customer.id);
  const lockedNames = joinNames(locked.map((c) => c.label));
  const many = locked.length > 1;
  if (!open.length) {
    return signedIn
      ? { text: 'You can send inquiries once your trade account is approved — we’ll email you when it is.', signIn: false, tail: '' }
      : { text: 'Inquiries are for approved trade accounts.', signIn: true, tail: 'to send one.' };
  }
  const openNames = joinNames(open.map((c) => c.label));
  const openMany = open.length > 1;
  if (signedIn) {
    return { text: `${lockedNames} ${many ? 'open' : 'opens'} once your trade account is approved — we’ll email you. ${openNames} ${openMany ? 'work' : 'works'} right now.`, signIn: false, tail: '' };
  }
  return { text: `${lockedNames} ${many ? 'are' : 'is'} for approved trade accounts. ${openNames} ${openMany ? 'are' : 'is'} open to everyone.`, signIn: true, tail: `to unlock ${many ? 'them' : 'it'}.` };
}

// A plain "start a chat" link for a channel this visitor may use ('' if
// they can't): Contact page, Dashboard.
export function chatLink(settings, key, { approved = false } = {}) {
  const ch = channelStates(settings, { approved }).find((c) => c.key === key);
  if (!ch || ch.locked) return '';
  const contact = contactOf(settings, key);
  if (!contact) return '';
  if (key === 'whatsapp') {
    const digits = contact.replace(/[^\d]/g, '');
    return digits ? 'https://wa.me/' + digits : '';
  }
  if (key === 'email') return 'mailto:' + contact;
  if (key === 'line') return lineChatUrl(contact);
  return '';
}

// Buttons for a page's own "Inquire about this item" dialog.
// cart: utils/cart.js (channelLink, submitInquiry); items: what's asked about.
export function inquiryChoices(cart, settings, customer, message, items) {
  if (!settingsKnown(settings)) return { channels: [], note: '', signIn: false, signInTail: '', none: false };
  const approved = !!(customer && customer.status === 'approved');
  const list = openFirst(channelStates(settings, { approved }));
  const note = lockNote(list, customer);
  return {
    channels: list.map((c) => {
      const href = c.locked || !cart ? '#' : cart.channelLink(c.key, message, settings);
      const usable = !c.locked && href !== '#';
      return {
        key: c.key, label: c.label, locked: c.locked, href,
        target: c.key === 'email' ? '_self' : '_blank',
        cls: usable ? '' : 'inquire-disabled',
        ariaDisabled: usable ? undefined : 'true',
        title: c.locked ? `${c.label} is for approved trade accounts` : undefined,
        onClick: (e) => {
          if (!usable) { if (e) e.preventDefault(); return; }
          if (cart) cart.submitInquiry(items, c.key);
        },
      };
    }),
    note: note ? note.text : '',
    signIn: !!(note && note.signIn),
    signInTail: (note && note.tail) || '',
    none: !list.length,
  };
}
