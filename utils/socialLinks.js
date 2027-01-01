// <oncd-social variant="footer|contact"> — the social links from Admin ›
// Social Media, in every storefront footer and on the Contact page.
// Loaded as <script type="module"> in each page's <head>.
//
// The server decides which links this visitor gets (GET /api/social-links:
// "Approved users only" links come back only for an approved customer). A
// copy of the links everyone may see is kept for the next page's first
// paint; links meant for approved users are never stored in the browser.
//
// Renders inside its own shadow root, so the page's React rendering never
// touches it, and it takes no space at all when there's nothing to show.

import { socialIconSvg } from './socialIcons.js';

const CACHE_KEY = 'oncd_social_links_v1';
const EMPTY = { links: [], placements: { footer: true, contact: true } };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only well-formed http(s) links get through, whatever arrives.
function sanitize(data) {
  const d = data && typeof data === 'object' ? data : {};
  const links = (Array.isArray(d.links) ? d.links : [])
    .filter((l) => l && typeof l.url === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(l.url))
    .map((l) => ({ platform: String(l.platform || 'other'), label: String(l.label || ''), url: l.url, members: !!l.members }));
  const p = d.placements && typeof d.placements === 'object' ? d.placements : {};
  return { links, placements: { footer: p.footer !== false, contact: p.contact !== false } };
}

function readCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    return c ? sanitize(c) : null;
  } catch { return null; }
}
function writeCache(d) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ links: d.links.filter((l) => !l.members), placements: d.placements })); } catch {}
}

// One request per page, shared by every <oncd-social> on it.
let pending = null;
function load() {
  if (!pending) {
    pending = fetch('/api/social-links', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { const d = sanitize(j && j.data); writeCache(d); return d; })
      .catch(() => readCache() || EMPTY);
  }
  return pending;
}

const CSS = `
:host{display:block}
.row{display:flex;flex-wrap:wrap;gap:10px;}
a{display:inline-flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;color:inherit;text-decoration:none;border-radius:999px;transition:border-color .2s,color .2s,background-color .2s;-webkit-tap-highlight-color:transparent;}
a:focus-visible{outline:2px solid var(--color-accent,#a8823a);outline-offset:2px;}
svg{display:block;flex:none;}
/* footer: round icon buttons on the dark footer */
.footer{margin-top:20px;}
.footer a{height:38px;min-width:38px;padding:0 12px;border:1px solid rgba(248,244,244,.2);font-size:12.5px;}
.footer a.only-icon{width:38px;padding:0;}
.footer a:hover,.footer a:focus-visible{border-color:var(--color-accent-400,#c9a45c);color:#f8f4f4;background-color:rgba(248,244,244,.06);}
/* contact page: labelled pills, like the "message us" buttons above */
.contact .hr{height:1px;background:var(--color-divider,#e7e0d2);margin:24px 0;}
.contact .k{font-size:13px;opacity:.6;margin:0 0 10px;}
.contact a{min-height:40px;padding:8px 15px 8px 12px;border:1px solid var(--color-divider,#e7e0d2);font-size:13.5px;line-height:1.25;}
.contact a:hover,.contact a:focus-visible{border-color:var(--color-accent,#a8823a);color:var(--color-accent-700,#8a6a2a);}
.contact .m{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--color-accent-700,#8a6a2a);background:var(--color-accent-100,#f6efdc);border-radius:999px;padding:3px 7px;margin-left:2px;}
@media (pointer:coarse){ .footer a{height:44px;min-width:44px;} .footer a.only-icon{width:44px;} .contact a{min-height:44px;} }
`;

class OncdSocial extends HTMLElement {
  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    const cached = readCache();
    if (cached) this.render(cached);
    load().then((d) => { if (this.isConnected) this.render(d); });
  }

  render(data) {
    const variant = this.getAttribute('variant') === 'contact' ? 'contact' : 'footer';
    const links = data.placements[variant] === false ? [] : data.links;
    const sig = JSON.stringify([variant, links]);
    if (sig === this._sig) return;
    this._sig = sig;
    const root = this.shadowRoot;
    if (!links.length) { root.innerHTML = ''; return; }

    const items = links.map((l) => {
      const named = l.platform === 'other';
      const note = l.members ? ' — for approved accounts' : '';
      const aria = `${l.label}${note} (opens in a new tab)`;
      if (variant === 'footer') {
        return `<a href="${esc(l.url)}" target="_blank" rel="noopener" class="${named ? '' : 'only-icon'}" title="${esc(l.label + note)}" aria-label="${esc(aria)}">${socialIconSvg(l.platform, 17)}${named ? `<span>${esc(l.label)}</span>` : ''}</a>`;
      }
      return `<a href="${esc(l.url)}" target="_blank" rel="noopener" aria-label="${esc(aria)}">${socialIconSvg(l.platform, 18)}<span>${esc(l.label)}</span>${l.members ? '<span class="m" aria-hidden="true">Approved accounts</span>' : ''}</a>`;
    }).join('');

    root.innerHTML = variant === 'footer'
      ? `<style>${CSS}</style><div class="row footer">${items}</div>`
      : `<style>${CSS}</style><div class="contact"><div class="hr"></div><p class="k">Follow us</p><div class="row">${items}</div></div>`;
  }
}

if (window.customElements && !customElements.get('oncd-social')) customElements.define('oncd-social', OncdSocial);
