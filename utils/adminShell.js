// Shared admin chrome, loaded as a classic <script> in every Admin page's
// <head> (before support.js renders anything):
//
//  • Sidebar: grouped sections (Customers / Catalog / Website / System),
//    a "Menu" toggle on phones instead of a wall of links, and links to
//    pages the signed-in role can't open are hidden (see
//    window.oncdAdminApplyPerms, called by utils/adminAuth.js).
//  • <oncd-help page="…">: the "How this page works" button + drawer. The
//    guide text lives in utils/adminHelpContent.js (loaded on first open).
//
// Everything here works on <html> classes/attributes or inside its own
// shadow root, so it never fights the page's React rendering.
(function () {
  if (window.__oncdAdminShell) return;
  window.__oncdAdminShell = true;

  // Which permission module each sidebar link needs (server/routes —
  // requirePermission). "exclusive" needs both products and users.
  const MODULES = ['dashboard', 'contact', 'users', 'exclusive', 'products', 'categories', 'producttypes', 'homepage', 'about', 'seo', 'settings', 'roles', 'audit'];
  const SECTIONS = {
    customers: ['contact', 'users', 'exclusive'],
    catalog: ['products', 'categories', 'producttypes'],
    website: ['homepage', 'about', 'settings', 'seo'], // Social Media is under Settings' permission
    system: ['settings', 'roles', 'audit'],
  };

  const css = `
  .adm-shell > aside .side-sec{display:flex;flex-direction:column;gap:2px;margin-top:14px;}
  .adm-shell > aside .side-h{font-size:10px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:rgba(248,244,244,.38);padding:4px 16px 6px;}
  .adm-shell > aside .side-sec .side-item{padding:9px 16px;}
  .adm-menu-btn{display:none;}
  ${MODULES.map((m) => `html[data-adm-deny~="${m}"] .adm-shell > aside [data-perm="${m}"]`).join(',')}{display:none !important;}
  ${Object.keys(SECTIONS).map((s) => `html[data-adm-hide-sec~="${s}"] .adm-shell > aside [data-sec="${s}"]`).join(',')}{display:none !important;}
  @media (max-width:1023px){
    .adm-shell > aside{flex-direction:row !important;flex-wrap:wrap;align-items:center;}
    .adm-shell > aside > div:first-child{width:auto !important;flex:1;padding:0 !important;}
    .adm-menu-btn{display:inline-flex;align-items:center;gap:8px;background:rgba(248,244,244,.08);border:1px solid rgba(248,244,244,.16);color:#f8f4f4;border-radius:999px;padding:7px 14px;font:inherit;font-size:13px;cursor:pointer;}
    .adm-menu-btn .cur{opacity:.7;max-width:46vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .adm-shell > aside > .side-item,.adm-shell > aside > .side-sec,.adm-shell > aside > .adm-back{display:none !important;}
    html.adm-nav-open .adm-shell > aside{max-height:100vh;overflow-y:auto;align-content:flex-start;}
    html.adm-nav-open .adm-shell > aside > .side-item{display:flex !important;width:100%;margin-top:10px;padding:10px 14px;font-size:14px;}
    html.adm-nav-open .adm-shell > aside > .side-sec{display:flex !important;width:100%;margin-top:6px;}
    html.adm-nav-open .adm-shell > aside > .side-sec .side-item{padding:10px 14px;font-size:14px;}
    html.adm-nav-open .adm-shell > aside > .adm-back{display:block !important;width:100%;}
    ${MODULES.map((m) => `html.adm-nav-open[data-adm-deny~="${m}"] .adm-shell > aside [data-perm="${m}"]`).join(',')}{display:none !important;}
    ${Object.keys(SECTIONS).map((s) => `html.adm-nav-open[data-adm-hide-sec~="${s}"] .adm-shell > aside [data-sec="${s}"]`).join(',')}{display:none !important;}
  }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // Phone menu: one delegated listener, state on <html>.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.adm-menu-btn');
    if (btn) {
      const open = document.documentElement.classList.toggle('adm-nav-open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }
    if (e.target.closest && e.target.closest('.adm-shell > aside a')) document.documentElement.classList.remove('adm-nav-open');
  });
  // The menu button shows the current page's name.
  const fillCurrent = () => {
    const cur = document.querySelector('.adm-shell > aside .side-item.active');
    const slot = document.querySelector('.adm-menu-btn .cur');
    if (cur && slot && !slot.textContent) slot.textContent = cur.childNodes[0] ? cur.childNodes[0].textContent.trim() : cur.textContent.trim();
  };
  new MutationObserver(fillCurrent).observe(document.documentElement, { childList: true, subtree: true });

  // perms: { module: 'none' | 'view' | 'manage' } from /api/admin/auth/me.
  window.oncdAdminApplyPerms = function (perms) {
    if (!perms || typeof perms !== 'object') return;
    const can = (m) => perms[m] === 'view' || perms[m] === 'manage';
    const deny = MODULES.filter((m) => (m === 'exclusive' ? !(can('products') && can('users')) : !can(m)));
    const hideSec = Object.keys(SECTIONS).filter((s) => SECTIONS[s].every((m) => deny.includes(m)));
    document.documentElement.setAttribute('data-adm-deny', deny.join(' '));
    document.documentElement.setAttribute('data-adm-hide-sec', hideSec.join(' '));
  };

  // ── <oncd-help page="…"> ────────────────────────────────────────────
  const SEEN_KEY = 'oncd_admin_help_seen_v1';
  const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}'); } catch { return {}; } };
  const markSeen = (page) => { try { const s = seen(); s[page] = 1; localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch {} };
  let contentPromise = null;
  const loadContent = () => (contentPromise = contentPromise || import('./adminHelpContent.js').then((m) => m.HELP));

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Guide text is ours (adminHelpContent.js); **bold**, *italic* and
  // [label](href) are the only markup it uses.
  const inline = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');

  const SHADOW_CSS = `
  :host{display:inline-flex;}
  .q{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--color-accent-300,#d8c48f);background:var(--color-bg,#fff);color:var(--color-accent-800,#6b5320);border-radius:999px;padding:6px 13px 6px 8px;font:inherit;font-size:12.5px;cursor:pointer;position:relative;white-space:nowrap;transition:background .15s,border-color .15s;}
  .q:hover{background:var(--color-accent-100,#f6efdc);border-color:var(--color-accent,#a8823a);}
  .q .i{width:20px;height:20px;border-radius:50%;background:var(--color-accent,#a8823a);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;font-family:Georgia,serif;}
  .q .dot{position:absolute;top:-2px;right:-2px;width:9px;height:9px;border-radius:50%;background:#c0392b;box-shadow:0 0 0 2px var(--color-bg,#fff);}
  .scrim{position:fixed;inset:0;background:rgba(20,16,12,.38);opacity:0;pointer-events:none;transition:opacity .25s;z-index:1000;}
  .panel{position:fixed;top:0;right:0;height:100%;width:min(460px,100%);background:var(--color-bg,#fbf8f2);color:var(--color-text,#201d18);box-shadow:-18px 0 48px rgba(0,0,0,.18);transform:translateX(102%);visibility:hidden;transition:transform .3s cubic-bezier(.2,.7,.2,1),visibility 0s linear .3s;z-index:1001;display:flex;flex-direction:column;font-size:14px;line-height:1.55;}
  .wrap.open .scrim{opacity:1;pointer-events:auto;}
  .wrap.open .panel{transform:none;visibility:visible;transition:transform .3s cubic-bezier(.2,.7,.2,1);}
  .head{padding:22px 24px 16px;border-bottom:1px solid var(--color-divider,#e7e0d2);display:flex;gap:12px;align-items:flex-start;}
  .head .k{font-size:10.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--color-accent-700,#8a6a2a);}
  .head h2{font-family:var(--font-heading,Georgia,serif);font-size:23px;margin:4px 0 0;font-weight:600;line-height:1.2;}
  .x{margin-left:auto;background:none;border:1px solid var(--color-divider,#e7e0d2);border-radius:50%;width:34px;height:34px;flex:none;cursor:pointer;color:inherit;font-size:18px;line-height:1;}
  .x:hover{border-color:var(--color-accent,#a8823a);}
  .body{padding:18px 24px 40px;overflow-y:auto;flex:1;}
  .intro{font-size:14.5px;margin:0 0 6px;}
  details{border:1px solid var(--color-divider,#e7e0d2);border-radius:12px;margin-top:12px;background:color-mix(in srgb, var(--color-bg,#fff) 70%, #fff);}
  details[open]{border-color:var(--color-accent-300,#d8c48f);}
  summary{cursor:pointer;list-style:none;padding:12px 14px;font-weight:600;display:flex;align-items:center;gap:10px;}
  summary::-webkit-details-marker{display:none;}
  summary::after{content:'+';margin-left:auto;font-weight:400;font-size:18px;opacity:.55;}
  details[open] summary::after{content:'–';}
  .sec{padding:0 14px 12px;}
  .sec p{margin:0 0 8px;}
  ol,ul{margin:0;padding-left:20px;}
  li{margin:0 0 7px;}
  .tip{background:var(--color-accent-100,#f6efdc);border-radius:10px;padding:10px 12px;margin-top:12px;font-size:13px;}
  .rel{margin-top:18px;font-size:13px;}
  .rel b{display:block;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--color-accent-700,#8a6a2a);margin-bottom:6px;}
  .rel a{display:inline-block;margin:0 6px 6px 0;padding:5px 11px;border:1px solid var(--color-divider,#e7e0d2);border-radius:999px;color:inherit;text-decoration:none;font-size:12.5px;}
  .rel a:hover{border-color:var(--color-accent,#a8823a);}
  a{color:var(--color-accent-700,#8a6a2a);}
  .ico{width:26px;height:26px;border-radius:8px;background:var(--color-accent-100,#f6efdc);color:var(--color-accent-800,#6b5320);display:inline-flex;align-items:center;justify-content:center;font-size:13px;flex:none;}
  @media (max-width:640px){.q .lbl{display:none;} .q{padding:6px;} .panel{width:100%;}}
  `;

  class OncdHelp extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const page = this.getAttribute('page') || '';
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${SHADOW_CSS}</style>
        <button class="q" type="button" aria-haspopup="dialog" title="How this page works"><span class="i">?</span><span class="lbl">How this page works</span>${seen()[page] ? '' : '<span class="dot" aria-hidden="true"></span>'}</button>
        <div class="wrap"><div class="scrim" part="scrim"></div>
        <section class="panel" role="dialog" aria-modal="true" aria-label="How this page works" tabindex="-1" aria-hidden="true"><div class="head"><div><div class="k">Guide</div><h2>Loading…</h2></div><button class="x" type="button" aria-label="Close guide">×</button></div><div class="body"></div></section></div>`;
      const btn = root.querySelector('.q');
      btn.addEventListener('click', () => this.open());
      root.querySelector('.scrim').addEventListener('click', () => this.close());
      root.querySelector('.x').addEventListener('click', () => this.close());
      this._onKey = (e) => { if (e.key === 'Escape' && this.isOpen) this.close(); };
      document.addEventListener('keydown', this._onKey);
      if (new URLSearchParams(location.search).get('help') === '1') this.open();
    }
    disconnectedCallback() { document.removeEventListener('keydown', this._onKey); }
    // Open state lives inside the shadow root: the page's React render owns
    // this element's attributes and strips any it didn't set on re-render.
    get isOpen() { return !!(this.shadowRoot && this.shadowRoot.querySelector('.wrap.open')); }
    setOpen(on) {
      const root = this.shadowRoot;
      root.querySelector('.wrap').classList.toggle('open', on);
      root.querySelector('.panel').setAttribute('aria-hidden', on ? 'false' : 'true');
      root.querySelector('.q').setAttribute('aria-expanded', on ? 'true' : 'false');
    }
    async open() {
      const page = this.getAttribute('page') || '';
      const root = this.shadowRoot;
      this.setOpen(true);
      markSeen(page);
      const dot = root.querySelector('.dot'); if (dot) dot.remove();
      root.querySelector('.panel').focus();
      if (this._filled) return;
      try {
        const HELP = await loadContent();
        this.fill(HELP[page] || { title: 'Guide', intro: 'No guide for this page yet.' });
      } catch {
        root.querySelector('.body').innerHTML = '<p>Couldn\'t load the guide — check your connection and try again.</p>';
      }
    }
    close() {
      if (!this.isOpen) return;
      this.setOpen(false);
      try { this.shadowRoot.querySelector('.q').focus({ preventScroll: true }); } catch {}
    }
    fill(h) {
      const root = this.shadowRoot;
      root.querySelector('h2').textContent = h.title;
      const parts = [];
      if (h.intro) parts.push(`<p class="intro">${inline(h.intro)}</p>`);
      (h.sections || []).forEach((s, i) => {
        const list = s.steps ? `<ol>${s.steps.map((x) => `<li>${inline(x)}</li>`).join('')}</ol>`
          : s.items ? `<ul>${s.items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>` : '';
        const text = s.text ? `<p>${inline(s.text)}</p>` : '';
        parts.push(`<details${i < (h.openCount || 1) ? ' open' : ''}><summary><span class="ico">${esc(s.icon || '•')}</span>${esc(s.h)}</summary><div class="sec">${text}${list}</div></details>`);
      });
      if (h.tip) parts.push(`<div class="tip">${inline(h.tip)}</div>`);
      if (h.related && h.related.length) parts.push(`<div class="rel"><b>Related pages</b>${h.related.map(([l, href]) => `<a href="${esc(href)}">${esc(l)} →</a>`).join('')}</div>`);
      root.querySelector('.body').innerHTML = parts.join('');
      this._filled = true;
    }
  }
  if (!customElements.get('oncd-help')) customElements.define('oncd-help', OncdHelp);
})();
