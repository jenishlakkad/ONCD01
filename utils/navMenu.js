// Header menu behaviour shared by every storefront page: the hamburger menu
// (phones/tablets) and the signed-in account menu. Loaded as
// <script type="module"> in each page's <head>.
//
// The markup and open/closed state stay with each page (React renders the
// nav; `accountMenuOpen` lives in the page's state). This file only adds what
// plain markup can't do, through document-level listeners, so it keeps
// working however often React re-renders the header:
//   • Esc closes the account menu (focus goes back to its button), then the
//     hamburger menu.
//   • The hamburger (a <label> for a hidden checkbox, made focusable in the
//     markup) opens with Enter/Space and reports open/closed.
//   • The opened phone menu never grows past the bottom of the screen
//     (--nav-top feeds its max-height in _ds/…/styles.css), and opening the
//     account section scrolls its links into view inside the menu.
//   • Closing the hamburger menu also folds the account section, so the
//     next open starts tidy.
//   • Desktop: tabbing out of the account dropdown closes it.

const PHONE = window.matchMedia('(max-width:1023px)');
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');

const navCheck = () => document.getElementById('navCheck');
const panel = () => document.querySelector('.um-panel');

// The account menu's open state belongs to the page's React component; its
// own close handler sits on the backdrop, which is in the DOM (hidden on
// phones) whenever the menu is open.
function closeAccount(returnFocus) {
  const backdrop = document.querySelector('.um-backdrop');
  if (!backdrop) return false;
  backdrop.click();
  if (returnFocus) {
    const btn = document.querySelector('.um-btn');
    if (btn) btn.focus();
  }
  return true;
}

// ── Hamburger: open/closed state for assistive tech ─────────────────────
// role="button" tabindex="0" aria-expanded="false" are in each page's markup;
// this keeps aria-expanded in step with the checkbox.
function syncBurger() {
  const burger = document.querySelector('.nav-burger');
  const check = navCheck();
  if (burger && check) burger.setAttribute('aria-expanded', check.checked ? 'true' : 'false');
}

function setNavTop() {
  const nav = document.querySelector('nav.nav');
  if (!nav) return;
  nav.style.setProperty('--nav-top', Math.max(0, Math.round(nav.getBoundingClientRect().top)) + 'px');
}

document.addEventListener('change', (e) => {
  if (!e.target || e.target.id !== 'navCheck') return;
  syncBurger();
  if (e.target.checked) {
    setNavTop();
  } else {
    closeAccount(false);
    const nav = document.querySelector('nav.nav');
    if (nav) nav.scrollTop = 0;
  }
});

window.addEventListener('resize', () => { const c = navCheck(); if (c && c.checked) setNavTop(); });

document.addEventListener('keydown', (e) => {
  // Enter / Space on the focused hamburger toggles the menu.
  if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('nav-burger')) {
    e.preventDefault();
    const c = navCheck();
    if (c) c.click();
    return;
  }
  if (e.key !== 'Escape') return;
  if (panel()) { e.preventDefault(); closeAccount(true); return; }
  const c = navCheck();
  if (c && c.checked) {
    e.preventDefault();
    c.click();
    const burger = document.querySelector('.nav-burger');
    if (burger) burger.focus();
  }
});

// ── Account section opened inside the phone menu: keep it in view ───────
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest && e.target.closest('.um-btn');
  if (!btn || !PHONE.matches) return;
  let tries = 0;
  const reveal = () => {
    const p = panel();
    if (!p) { if (++tries < 20) requestAnimationFrame(reveal); return; }
    const nav = btn.closest('nav.nav');
    if (!nav || nav.scrollHeight <= nav.clientHeight) return;
    const navBox = nav.getBoundingClientRect();
    const bar = document.querySelector('.nav-burger');
    const barBottom = bar ? bar.getBoundingClientRect().bottom : navBox.top;
    const btnBox = btn.getBoundingClientRect();
    const pBox = p.getBoundingClientRect();
    // Scroll just enough to show the last link, but never push the account
    // row itself up under the pinned top bar.
    const needed = pBox.bottom + 12 - navBox.bottom;
    const room = btnBox.top - barBottom - 8;
    const delta = Math.min(needed, room);
    if (delta > 0) nav.scrollBy({ top: delta, behavior: REDUCED.matches ? 'auto' : 'smooth' });
  };
  requestAnimationFrame(reveal);
}, true); // capture: the page's toggle handler stops the click from bubbling

// ── Desktop: focus leaving the account dropdown closes it ───────────────
document.addEventListener('focusout', (e) => {
  if (PHONE.matches) return;
  const menu = e.target && e.target.closest && e.target.closest('.um');
  if (!menu || !panel()) return;
  const next = e.relatedTarget;
  if (next && menu.contains(next)) return;
  if (!next) return; // clicks on non-focusable areas are handled by the backdrop
  closeAccount(false);
});
