/* ONCD diamond loader.
 *
 * Loaded as a plain <script> in every page's <head>, BEFORE support.js, so
 * it is on screen from the very first paint. It provides two things:
 *
 * 1. The page-start overlay. Pages render in the browser (React + the
 *    template compiler download first), so until now the screen sat blank
 *    for a second or two on every visit. The overlay covers that time, and
 *    stays until the page has rendered AND its first /api/ requests have
 *    finished, so visitors never see "No products" / "No users yet" flash
 *    before the real data arrives. Details:
 *      - the diamond only fades in after 250ms, so fast loads show no
 *        loader at all (no flicker);
 *      - it never waits more than 6s once the page has rendered (in-page
 *        loaders take over from there);
 *      - if the page hasn't rendered after 12s (e.g. a blocked script or
 *        a dead connection) it offers a Reload button instead of spinning
 *        forever.
 *
 * 2. <oncd-loader>, the same diamond as a reusable element for in-page
 *    loading states:
 *      <oncd-loader label="Loading diamonds"></oncd-loader>
 *      <oncd-loader size="16" layout="inline"></oncd-loader>  (in a line of text)
 *      <oncd-loader static size="44"></oncd-loader>           (no motion: error / empty states)
 *    Attributes: size (px, default 48), label (text under the diamond,
 *    also read out to screen readers), layout ("block" default | "inline"),
 *    static (no animation), tone="light" (white cut lines, for use on
 *    a gold/dark button).
 *
 * 3. <oncd-logo>, the ONCD wordmark (see LOGO_* below):
 *      <oncd-logo></oncd-logo>              (gold O, letters in the text colour)
 *      <oncd-logo tone="light"></oncd-logo> (light gold O, for dark backgrounds)
 *    It is 1.25em tall, so it follows the font-size of where it sits.
 *
 * Respects prefers-reduced-motion: the diamond then only glows softly.
 */
(function () {
  'use strict';

  var GOLD = '#9c7a2e';      // --color-accent
  var GOLD_LIGHT = '#e0c583'; // --color-accent-300
  var BG = '#faf8f4';        // --color-bg
  var INK = '#221f1c';       // --color-text

  // ── The diamond ───────────────────────────────────────────────────────
  // A brilliant cut seen from the side: table on top, crown, girdle, and
  // the pavilion narrowing to the culet. Eight facets light up one after
  // another (left to right, like light moving through the stone), a soft
  // highlight sweeps across, and two small glints twinkle.
  var OUTLINE = 'M18 12H46L58 26L32 54L6 26Z';
  var LINES = 'M6 26H58M18 12L25 26L32 12L39 26L46 12M15 26L32 54L25 26M39 26L32 54L49 26';
  // Every facet, with its resting tone (t: light crown, deeper pavilion,
  // alternating so the stone reads as cut, not flat) and its place in the
  // shimmer (o: light travels left to right through the stone).
  var FACETS = [
    { p: '6,26 18,12 25,26', t: 1, o: 0 },
    { p: '18,12 32,12 25,26', t: 0, o: 2 },
    { p: '25,26 32,12 39,26', t: 1, o: 4 },
    { p: '32,12 46,12 39,26', t: 0, o: 6 },
    { p: '39,26 46,12 58,26', t: 1, o: 8 },
    { p: '6,26 15,26 32,54', t: 2, o: 1 },
    { p: '15,26 25,26 32,54', t: 3, o: 3 },
    { p: '25,26 39,26 32,54', t: 2, o: 5 },
    { p: '39,26 49,26 32,54', t: 3, o: 7 },
    { p: '49,26 58,26 32,54', t: 2, o: 9 },
  ];
  var TONES = ['#f8f0dd', '#efdcb0', '#e6cd93', '#d6b672'];
  var SPARKLE = 'M0-5C.4-1.4 1.4-.4 5 0 1.4.4.4 1.4 0 5-.4 1.4-1.4.4-5 0-1.4-.4-.4-1.4 0-5Z';

  // ── The logo ──────────────────────────────────────────────────────────
  // "ONCD" in Cinzel capitals (outlined, so no font download), the O cut
  // as an oval brilliant: the facets sit inside the letter's own opening.
  // 100 units tall. The source files (every colour, print sizes, social
  // pictures) are in the brand/ folder, made from the same drawing.
  var LOGO_W = 501.1;
  var LOGO_O = 'M50.7 2.1Q65.5 2.1 76.5 8Q87.5 14 93.6 24.8Q99.7 35.6 99.7 50.1Q99.7 64.6 93.6 75.4Q87.5 86.2 76.5 92.1Q65.5 98 50.7 98Q36.2 98 25.2 92.1Q14.2 86.2 8.1 75.4Q2 64.6 2 50.1Q2 35.6 8.1 24.8Q14.2 14 25.2 8Q36.2 2.1 50.7 2.1M50.7 93.5Q61.4 93.5 69.2 88.1Q76.9 82.7 81.3 73Q85.6 63.2 85.6 50.1Q85.6 36.9 81.3 27.1Q76.9 17.4 69.2 12Q61.4 6.6 50.7 6.6Q40.3 6.6 32.5 12Q24.6 17.4 20.3 27.1Q15.9 36.9 15.9 50.1Q15.9 63.2 20.3 73Q24.6 82.7 32.5 88.1Q40.3 93.5 50.7 93.5';
  var LOGO_FACETS = 'M57.9 28.7L67.9 41.2L67.9 58.9L57.9 71.4L43.7 71.4L33.7 58.9L33.7 41.2L43.7 28.7ZM43.7 28.7L50.8 17M50.8 17L57.9 28.7M50.8 17L38.1 11.9M50.8 17L63.5 11.9M50.8 17L50.8 8.8M57.9 28.7L69.5 26.7M69.5 26.7L67.9 41.2M69.5 26.7L63.5 11.9M69.5 26.7L81.4 34.3M69.5 26.7L74.2 20.9M67.9 41.2L77.3 50.1M77.3 50.1L67.9 58.9M77.3 50.1L81.4 34.3M77.3 50.1L81.4 65.9M77.3 50.1L83.9 50.1M67.9 58.9L69.5 73.4M69.5 73.4L57.9 71.4M69.5 73.4L81.4 65.9M69.5 73.4L63.5 88.2M69.5 73.4L74.2 79.3M57.9 71.4L50.8 83.1M50.8 83.1L43.7 71.4M50.8 83.1L63.5 88.2M50.8 83.1L38.1 88.2M50.8 83.1L50.8 91.4M43.7 71.4L32.1 73.4M32.1 73.4L33.7 58.9M32.1 73.4L38.1 88.2M32.1 73.4L20.2 65.9M32.1 73.4L27.4 79.3M33.7 58.9L24.3 50.1M24.3 50.1L33.7 41.2M24.3 50.1L20.2 65.9M24.3 50.1L20.2 34.3M24.3 50.1L17.7 50.1M33.7 41.2L32.1 26.7M32.1 26.7L43.7 28.7M32.1 26.7L20.2 34.3M32.1 26.7L38.1 11.9M32.1 26.7L27.4 20.9';
  var LOGO_REST = 'M149.4 17L148.1 2L227.1 83.1L228.5 98L149.4 17M148.1 86.8L148.5 86.8L148.5 96.2L137.5 96.2L137.5 94.9Q137.5 94.9 138.7 94.9Q139.9 94.9 140.1 94.9Q143.3 94.9 145.7 92.5Q148.1 90.1 148.1 86.8M158 86.8L158.4 86.8Q158.4 90.1 160.7 92.5Q163.1 94.9 166.4 94.9Q166.5 94.9 167.7 94.9Q168.9 94.9 168.9 94.9L168.9 96.2L158 96.2L158 86.8M146.8 2L148.1 2L158.2 13.6L158.4 96.2L148.1 96.2L148.1 18.4Q148.1 11.5 147.4 6.7Q146.8 2 146.8 2M218.2 4L228.3 4L228.3 81.2Q228.3 85.6 228.7 89.5Q229 93.4 229.3 95.7Q229.6 98 229.6 98L228.5 98L218.2 86.3L218.2 4M227.9 4L238.9 4L238.9 5.3Q238.9 5.3 237.7 5.3Q236.5 5.3 236.5 5.3Q233.2 5.3 230.8 7.6Q228.5 9.9 228.3 13.3L227.9 13.3L227.9 4M207.5 5.3L207.5 4L218.4 4L218.4 13.3L218.2 13.3Q218.1 9.9 215.7 7.6Q213.4 5.3 210 5.3Q210 5.3 208.8 5.3Q207.6 5.3 207.5 5.3M363.5 57.7L364.6 57.7L363.9 79.1Q360.6 84.5 355.5 88.7Q350.5 93 343.3 95.5Q336.2 98 326.9 98Q312.4 97.9 301.3 92Q290.1 86.2 283.9 75.4Q277.7 64.7 277.7 49.9Q277.7 35.4 283.9 24.7Q290 14 301.1 8Q312.3 2.1 327.5 2.1Q337.5 2.1 345.6 4.5Q353.6 7 359.3 10.5L361.1 30.4L359.9 30.4Q356.8 18.3 348.2 12.5Q339.5 6.6 328.1 6.6Q316.7 6.6 308.6 11.9Q300.4 17.3 295.9 26.9Q291.4 36.6 291.4 49.8Q291.4 62.8 295.8 72.6Q300.3 82.3 308.2 87.8Q316.2 93.3 326.9 93.5Q336.5 93.5 344.1 90.1Q351.8 86.7 356.8 78.9Q361.8 71 363.5 57.7M420 4L450.7 4Q465.3 4 476.2 9.6Q487 15.3 493 25.7Q499.1 36.1 499.1 50.1Q499.1 64 493 74.4Q487 84.7 476.2 90.4Q465.3 96.2 450.7 96.2L421.5 96.2L421.3 91.7Q422.7 91.7 425.9 91.7Q429.1 91.7 433.3 91.7Q437.5 91.7 441.4 91.7Q445.2 91.7 447.7 91.7Q450.2 91.7 450.2 91.7Q460.9 91.7 468.8 86.6Q476.7 81.4 481 72.1Q485.4 62.7 485.4 50.1Q485.4 37.4 481 28.1Q476.7 18.7 468.8 13.6Q460.9 8.4 450.2 8.4Q450.2 8.4 447.6 8.4Q444.9 8.4 440.9 8.4Q436.9 8.4 432.6 8.4Q428.3 8.4 424.8 8.4Q421.3 8.4 420 8.4L420 4M415.2 4L427.4 4L427.4 96.2L415.2 96.2L415.2 4M415.2 86.6L415.5 86.6L415.5 96.2L405 96.2L405 94.9Q405 94.9 405.9 94.9Q406.7 94.9 406.7 94.9Q410.1 94.9 412.6 92.4Q415 90 415.2 86.6M415.5 4L415.5 13.6L415.2 13.6Q415.2 10.1 412.6 7.7Q410.1 5.3 406.7 5.3Q406.7 5.3 405.9 5.3Q405.1 5.3 405.1 5.3L405 4';
  // label: the accessible name ("ONCD"); none = decorative (aria-hidden).
  function logoSvg(cls, label) {
    var a11y = label ? 'role="img" aria-label="' + label + '"' : 'aria-hidden="true"';
    return '<svg class="' + cls + '" viewBox="0 0 ' + LOGO_W + ' 100" ' + a11y + ' focusable="false">' +
      '<path class="lo" d="' + LOGO_O + '"/><path class="lf" d="' + LOGO_FACETS + '"/><path class="lr" d="' + LOGO_REST + '"/></svg>';
  }
  // Colours read the site's tokens, with the brand values as fallback.
  var LOGO_CSS =
    '.lo{fill:var(--color-accent,' + GOLD + ')}' +
    '.lf{fill:none;stroke:var(--color-accent,' + GOLD + ');stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}' +
    '.lr{fill:currentColor}';

  var uid = 0;
  function diamondSvg(size) {
    var id = 'oncdDia' + (++uid);
    var tones = '';
    var flashes = '';
    for (var i = 0; i < FACETS.length; i++) {
      var f = FACETS[i];
      tones += '<polygon points="' + f.p + '" fill="' + TONES[f.t] + '"/>';
      flashes += '<polygon class="dl-facet" points="' + f.p + '" style="animation-delay:' + (f.o * 0.09).toFixed(2) + 's"/>';
    }
    var facets = tones + flashes;
    return (
      '<svg class="dl-svg" width="' + size + '" height="' + size + '" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
        '<defs>' +
          '<clipPath id="' + id + 'c"><path d="' + OUTLINE + '"/></clipPath>' +
          '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="1" y2="0">' +
            '<stop offset="0" stop-color="#fff" stop-opacity="0"/>' +
            '<stop offset=".5" stop-color="#fff" stop-opacity=".85"/>' +
            '<stop offset="1" stop-color="#fff" stop-opacity="0"/>' +
          '</linearGradient>' +
        '</defs>' +
        '<g class="dl-float">' +
          '<path class="dl-body" d="' + OUTLINE + '"/>' +
          facets +
          '<g clip-path="url(#' + id + 'c)"><rect class="dl-sweep" x="-30" y="0" width="22" height="64" fill="url(#' + id + 'g)" transform="skewX(-18)"/></g>' +
          '<path class="dl-lines" d="' + LINES + '"/>' +
          '<path class="dl-edge" d="' + OUTLINE + '"/>' +
          // Position on the <g>; the animation scales/rotates the <path>
          // inside (a CSS transform would replace an SVG transform attribute).
          '<g transform="translate(47 10)"><path class="dl-spark dl-spark-a" d="' + SPARKLE + '"/></g>' +
          '<g transform="translate(11 20) scale(.7)"><path class="dl-spark dl-spark-b" d="' + SPARKLE + '"/></g>' +
        '</g>' +
        '<ellipse class="dl-shadow" cx="32" cy="60" rx="13" ry="1.8"/>' +
      '</svg>'
    );
  }

  // Shared by the overlay (document) and the element (shadow DOM).
  // Colors read the site's tokens when present, with the brand values as
  // fallback (the overlay is on screen before the stylesheet loads).
  var DIAMOND_CSS =
    '.dl-svg{display:block;overflow:visible}' +
    '.dl-body{fill:' + GOLD_LIGHT + '}' +
    '.dl-facet{fill:#fff;opacity:0;animation:dl-facet 2.2s ease-in-out infinite}' +
    '.dl-lines{fill:none;stroke:var(--color-accent,' + GOLD + ');stroke-width:.7;stroke-linejoin:round;stroke-linecap:round;opacity:.75}' +
    '.dl-edge{fill:none;stroke:var(--color-accent,' + GOLD + ');stroke-width:1.35;stroke-linejoin:round}' +
    '.dl-sweep{animation:dl-sweep 2.6s cubic-bezier(.45,.05,.35,1) infinite}' +
    '.dl-spark{fill:var(--color-accent,' + GOLD + ');opacity:0;transform-box:fill-box;transform-origin:center}' +
    '.dl-spark-a{animation:dl-spark 2.6s ease-in-out .9s infinite}' +
    '.dl-spark-b{animation:dl-spark 2.6s ease-in-out 2.1s infinite}' +
    '.dl-float{animation:dl-float 2.6s ease-in-out infinite}' +
    '.dl-shadow{fill:var(--color-accent-900,#3c2f13);opacity:.12;transform-box:fill-box;transform-origin:center;animation:dl-shadow 2.6s ease-in-out infinite}' +
    '@keyframes dl-facet{0%,100%{opacity:0}28%{opacity:.78}52%{opacity:0}}' +
    '@keyframes dl-sweep{0%{transform:skewX(-18deg) translateX(0)}60%,100%{transform:skewX(-18deg) translateX(118px)}}' +
    '@keyframes dl-spark{0%,100%{opacity:0;transform:scale(.3) rotate(0)}12%{opacity:1;transform:scale(1) rotate(45deg)}26%{opacity:0;transform:scale(.3) rotate(90deg)}}' +
    '@keyframes dl-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}' +
    '@keyframes dl-shadow{0%,100%{transform:scaleX(1);opacity:.12}50%{transform:scaleX(.82);opacity:.07}}' +
    '.is-static .dl-facet,.is-static .dl-sweep,.is-static .dl-spark,.is-static .dl-float,.is-static .dl-shadow{animation:none}' +
    '.is-static .dl-facet{opacity:0}.is-static .dl-sweep{display:none}' +
    '@media (prefers-reduced-motion:reduce){' +
      '.dl-sweep,.dl-spark{display:none}.dl-float,.dl-shadow{animation:none}' +
      '.dl-facet{animation:dl-glow 2.4s ease-in-out infinite;animation-delay:0s!important}' +
      '@keyframes dl-glow{0%,100%{opacity:0}50%{opacity:.35}}' +
    '}';

  // ── 1. Page-start overlay ─────────────────────────────────────────────
  function startOverlay() {
    if (window.__oncdBootLoader) return;
    window.__oncdBootLoader = true;

    var style = document.createElement('style');
    style.textContent =
      '#oncd-boot{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
        'background:' + BG + ';transition:opacity .35s ease,visibility .35s;font-family:Georgia,"Times New Roman",serif}' +
      '#oncd-boot.is-done{opacity:0;visibility:hidden;pointer-events:none}' +
      '#oncd-boot .ob-inner{display:flex;flex-direction:column;align-items:center;gap:18px;opacity:0;' +
        'animation:ob-in .5s ease .25s forwards}' +
      '#oncd-boot .ob-logo{display:block;height:20px;width:auto;overflow:visible;color:' + INK + '}' +
      LOGO_CSS.replace(/(^|})\./g, '$1#oncd-boot .ob-logo .') +
      '#oncd-boot .ob-slow{display:none;flex-direction:column;align-items:center;gap:12px;margin-top:6px;' +
        'font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:' + INK + ';text-align:center;padding:0 24px}' +
      '#oncd-boot.is-slow .ob-slow{display:flex}' +
      '#oncd-boot .ob-slow span{opacity:.7}' +
      '#oncd-boot .ob-slow button{font:600 13px system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.04em;' +
        'padding:10px 22px;border-radius:999px;border:1px solid ' + GOLD + ';background:' + GOLD + ';color:#fff;cursor:pointer}' +
      '#oncd-boot .ob-slow button:hover{background:#7c5f22}' +
      '#oncd-boot .ob-slow button:focus-visible{outline:2px solid ' + GOLD + ';outline-offset:3px}' +
      '@keyframes ob-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}' +
      '@media (prefers-reduced-motion:reduce){#oncd-boot .ob-inner{animation:none;opacity:1}}' +
      DIAMOND_CSS; // dl-* class names are unique to the loader, so no scoping needed
    (document.head || document.documentElement).appendChild(style);

    var el = document.createElement('div');
    el.id = 'oncd-boot';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-label', 'Loading');
    el.innerHTML =
      '<div class="ob-inner">' + diamondSvg(64) +
        logoSvg('ob-logo') +
        '<div class="ob-slow"><span>This is taking longer than usual.</span>' +
        '<button type="button">Reload page</button></div>' +
      '</div>';
    el.querySelector('button').addEventListener('click', function () { location.reload(); });
    // <body> doesn't exist yet while <head> is parsing: show it straight
    // away on <html>, then move it into <body> once that exists.
    document.documentElement.appendChild(el);
    document.addEventListener('DOMContentLoaded', function () {
      if (el.parentNode && document.body) document.body.appendChild(el);
    });

    // Count the page's first /api/ requests so the overlay can wait for them.
    var pending = 0;
    var lastActivity = Date.now();
    var finished = false;
    var renderedAt = 0;
    var apiAfterRender = false;
    var nativeFetch = window.fetch;
    if (typeof nativeFetch === 'function') {
      window.fetch = function (input) {
        var p = nativeFetch.apply(window, arguments);
        if (finished) return p;
        var url = typeof input === 'string' ? input : (input && input.url) || String(input || '');
        if (url.indexOf('/api/') === -1) return p;
        pending++;
        lastActivity = Date.now();
        if (renderedAt) apiAfterRender = true;
        var done = function () { pending--; lastActivity = Date.now(); };
        p.then(done, done);
        return p;
      };
    }

    var startedAt = Date.now();
    var QUIET_MS = 220;     // no /api/ activity for this long = data is in
    // Upper bound for the post-render gap; it ends the moment the first
    // request starts. ~0.1s locally, ~0.9s on the live site (helper modules
    // come over the internet), so leave real headroom.
    var NO_API_GRACE_MS = 2500;
    var MAX_AFTER_RENDER = 6000;
    var SLOW_MS = 12000;

    function hasRendered() {
      var root = document.getElementById('dc-root');
      return !!(root && root.firstElementChild);
    }

    function finish() {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      el.classList.add('is-done');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 450);
    }

    var timer = setInterval(function () {
      var now = Date.now();
      if (!renderedAt) {
        if (hasRendered()) { renderedAt = now; lastActivity = Math.max(lastActivity, now); }
        else if (now - startedAt > SLOW_MS) el.classList.add('is-slow');
        return;
      }
      if (now - renderedAt > MAX_AFTER_RENDER) return finish();
      // Pages load their helper modules first and only then ask for data,
      // so right after the first render there is a short gap with no
      // request yet. Wait for the data requests to begin (or 2.5s if the
      // page makes none) before treating silence as "done".
      if (!apiAfterRender && now - renderedAt < NO_API_GRACE_MS) return;
      if (pending <= 0 && now - lastActivity >= QUIET_MS) finish();
    }, 50);

    // Coming back with the browser's Back button can restore a page from
    // memory without running scripts again: never leave the overlay up.
    window.addEventListener('pageshow', function (e) { if (e.persisted) finish(); });
  }

  // ── 2. <oncd-loader> element ──────────────────────────────────────────
  function defineElement() {
    if (!window.customElements || customElements.get('oncd-loader')) return;

    var ELEMENT_CSS =
      ':host{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;' +
        'padding:48px 16px;text-align:center;color:var(--color-text,' + INK + ')}' +
      ':host([layout="inline"]){display:inline-flex;vertical-align:-0.2em;padding:0;gap:6px;flex-direction:row}' +
      ':host([hidden]){display:none}' +
      '.label{font-size:11px;letter-spacing:.24em;text-transform:uppercase;opacity:.62;margin-right:-.24em}' +
      ':host([layout="inline"]) .label{font-size:inherit;letter-spacing:normal;text-transform:none;margin:0}' +
      '.label:empty{display:none}' +
      // On a gold button: white cut lines so the stone stays readable.
      ':host([tone="light"]) .dl-edge,:host([tone="light"]) .dl-lines{stroke:#fff}' +
      ':host([tone="light"]) .dl-shadow{display:none}' +
      DIAMOND_CSS;

    class OncdLoader extends HTMLElement {
      static get observedAttributes() { return ['size', 'label', 'static']; }
      connectedCallback() {
        if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
        this._render();
      }
      attributeChangedCallback() {
        if (this.shadowRoot) this._render();
      }
      _render() {
        var size = parseInt(this.getAttribute('size'), 10);
        if (!(size > 0)) size = 48;
        var label = this.getAttribute('label') || '';
        var isStatic = this.hasAttribute('static') && this.getAttribute('static') !== 'false';
        if (isStatic) {
          // Decorative (error / empty states): the text next to it says it all.
          this.removeAttribute('role');
          this.removeAttribute('aria-live');
          this.removeAttribute('aria-label');
          this.setAttribute('aria-hidden', 'true');
        } else {
          this.removeAttribute('aria-hidden');
          this.setAttribute('role', 'status');
          this.setAttribute('aria-live', 'polite');
          this.setAttribute('aria-label', label || 'Loading');
        }
        var key = size + '|' + label + '|' + isStatic;
        if (this._key === key) return; // nothing visible changed
        this._key = key;
        var safe = document.createElement('div');
        safe.textContent = label;
        this.shadowRoot.innerHTML =
          '<style>' + ELEMENT_CSS + '</style>' +
          '<div class="' + (isStatic ? 'is-static' : '') + '">' + diamondSvg(size) + '</div>' +
          '<div class="label">' + safe.innerHTML + '</div>';
      }
    }
    customElements.define('oncd-loader', OncdLoader);
  }

  // ── 3. <oncd-logo> element ────────────────────────────────────────────
  function defineLogo() {
    if (!window.customElements || customElements.get('oncd-logo')) return;
    var LOGO_ELEMENT_CSS =
      ':host{display:inline-block;vertical-align:middle;height:1.25em;aspect-ratio:' + LOGO_W + '/100;line-height:0;color:inherit}' +
      ':host([hidden]){display:none}' +
      'svg{display:block;width:100%;height:100%;overflow:visible}' +
      LOGO_CSS +
      ':host([tone="light"]) .lo{fill:var(--color-accent-300,' + GOLD_LIGHT + ')}' +
      ':host([tone="light"]) .lf{stroke:var(--color-accent-300,' + GOLD_LIGHT + ')}';
    class OncdLogo extends HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return;
        // The name lives on the inner <svg>: the page runtime resets the
        // element's own attributes to the template's. A link around it
        // (aria-label="ONCD home") names itself.
        this.attachShadow({ mode: 'open' }).innerHTML = '<style>' + LOGO_ELEMENT_CSS + '</style>' + logoSvg('logo', 'ONCD');
      }
    }
    customElements.define('oncd-logo', OncdLogo);
  }

  startOverlay();
  defineElement();
  defineLogo();
})();
