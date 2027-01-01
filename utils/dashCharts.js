// Small, dependency-free chart pieces for Admin › Dashboard.
//
// The page template renders empty placeholder elements that carry their data
// in attributes; hydrate(root) (called after every render) draws into them.
// React never owns their children, so drawing here can't fight a re-render.
//
//   <div class="js-chart" data-chart='{"values":[..],"labels":[..],"tips":[..],"avg":1.4,"unit":"inquiry"}'>
//   <div class="js-spark" data-values="1,0,3,2">
//   <span class="js-count" data-value="42">
//   any element with data-tip="Strong value|secondary line" gets the shared tooltip
//
// Chart rules followed (dataviz guide): one series = one colour and no
// legend; columns ≤ 24px with a 4px rounded top and a square base; hairline
// solid grid; dashed reference line named at its end; the extreme labelled
// on its cap and nothing else; crosshair that snaps to the nearest column;
// same readout on keyboard focus; text in text inks, never the series colour.

const SVG = 'http://www.w3.org/2000/svg';
const INK = { text: '#221f1c', soft: '#6d685c', grid: '#ece6da', axis: '#c7c2b6', series: '#9c7a2e', wash: 'rgba(156,122,46,.12)', spark: '#cba85a' };
const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 1 });

function el(tag, attrs, parent) {
  const n = document.createElementNS(SVG, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

// ── Shared tooltip ───────────────────────────────────────────────────────
let tip = null;
function tipEl() {
  if (tip) return tip;
  tip = document.createElement('div');
  tip.className = 'dc-tip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  return tip;
}
// lines: [strong, ...secondary]; anchor: DOMRect-ish {left, top, width}
export function showTip(lines, anchor) {
  const t = tipEl();
  t.textContent = '';
  lines.filter((x) => x !== '' && x != null).forEach((line, i) => {
    const d = document.createElement('div');
    d.className = i === 0 ? 'dc-tip-v' : 'dc-tip-l';
    d.textContent = String(line);
    t.appendChild(d);
  });
  t.style.opacity = '1';
  const w = t.offsetWidth, h = t.offsetHeight;
  let x = anchor.left + (anchor.width || 0) / 2 - w / 2;
  let y = anchor.top - h - 10;
  if (y < 8) y = anchor.top + (anchor.height || 0) + 10;
  x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
  t.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
export function hideTip() { if (tip) tip.style.opacity = '0'; }

let tipsBound = false;
function bindTips() {
  if (tipsBound) return;
  tipsBound = true;
  const show = (e) => {
    const t = e.target.closest && e.target.closest('[data-tip]');
    if (!t) return;
    showTip(t.getAttribute('data-tip').split('|'), t.getBoundingClientRect());
  };
  const hide = (e) => { if (e.target.closest && e.target.closest('[data-tip]')) hideTip(); };
  document.addEventListener('pointerover', show);
  document.addEventListener('pointerout', hide);
  document.addEventListener('focusin', show);
  document.addEventListener('focusout', hide);
  window.addEventListener('scroll', hideTip, { passive: true, capture: true });
}

// ── Count-up numbers ─────────────────────────────────────────────────────
function countTo(node, value) {
  const to = Number(value) || 0;
  const from = typeof node.__shown === 'number' ? node.__shown : 0;
  node.__shown = to;
  cancelAnimationFrame(node.__raf);
  if (reduced() || from === to) { node.textContent = fmt(to); return; }
  const t0 = performance.now(), dur = Math.min(900, 380 + Math.abs(to - from) * 12);
  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    node.textContent = fmt(Math.round(from + (to - from) * e));
    if (p < 1) node.__raf = requestAnimationFrame(tick);
  };
  node.__raf = requestAnimationFrame(tick);
}

// ── Sparkline (de-emphasis hue, latest point in the accent) ──────────────
function sparkline(node, values) {
  node.textContent = '';
  const w = Math.max(60, node.clientWidth || 160), h = node.clientHeight || 34;
  const max = Math.max(1, ...values);
  const n = values.length;
  const svg = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, 'aria-hidden': 'true', focusable: 'false' }, node);
  if (!n) return;
  const x = (i) => (n === 1 ? w / 2 : 3 + (i * (w - 8)) / (n - 1));
  const y = (v) => h - 4 - (v / max) * (h - 10);
  const pts = values.map((v, i) => [x(i), y(v)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  el('path', { d: `${line} L${pts[n - 1][0].toFixed(1)} ${h} L${pts[0][0].toFixed(1)} ${h} Z`, fill: INK.wash }, svg);
  el('path', { d: line, fill: 'none', stroke: INK.spark, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
  const last = pts[n - 1];
  el('circle', { cx: last[0], cy: last[1], r: 4, fill: INK.series, stroke: '#fff', 'stroke-width': 2 }, svg);
}

// ── Column chart ─────────────────────────────────────────────────────────
function niceMax(v) {
  if (v <= 4) return 4;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) { if (m * mag >= v) return m * mag; }
  return 10 * mag;
}

function columnChart(node, spec) {
  node.textContent = '';
  const values = spec.values || [];
  const n = values.length;
  const W = Math.max(280, node.clientWidth || 600);
  // The average is named in its own right-hand gutter, so it never sits on a column.
  const PH = spec.height || 210, XB = 30, TOP = 22, L = 34, R = spec.avg > 0 ? 58 : 12;
  const H = TOP + PH + XB;
  const plotW = W - L - R;
  const max = Math.max(...values, spec.avg || 0, 0);
  const top = niceMax(max);
  const ticks = top <= 4 ? Array.from({ length: top + 1 }, (_, i) => i) : [0, top / 4, top / 2, (3 * top) / 4, top];
  const y = (v) => TOP + PH - (v / top) * PH;
  const band = plotW / Math.max(1, n);
  const bw = Math.max(2, Math.min(24, band - 2, band * 0.64));
  const cx = (i) => L + band * i + band / 2;

  const svg = el('svg', {
    width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'dc-chart', tabindex: '0', role: 'img',
    'aria-label': spec.summary || '',
  }, node);

  // grid + y ticks
  for (const t of ticks) {
    el('line', { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: t === 0 ? INK.axis : INK.grid, 'stroke-width': 1, 'shape-rendering': 'crispEdges' }, svg);
    const lab = el('text', { x: L - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'dc-tick' }, svg);
    lab.textContent = fmt(t);
  }

  // x labels: as many as fit (~64px each, at most six), always the last
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.min(6, Math.floor(plotW / 64)))));
  values.forEach((_, i) => {
    if (i % every !== 0 && i !== n - 1) return;
    if (i !== n - 1 && n - 1 - i < every * 0.6) return; // keep clear of the last label
    const t = el('text', { x: cx(i), y: TOP + PH + 20, 'text-anchor': 'middle', class: 'dc-tick' }, svg);
    t.textContent = (spec.labels || [])[i] || '';
  });

  // crosshair (under the columns)
  const cross = el('line', { x1: 0, x2: 0, y1: TOP - 6, y2: TOP + PH, stroke: INK.axis, 'stroke-width': 1, opacity: 0, 'shape-rendering': 'crispEdges' }, svg);

  // columns: 4px rounded data end, square at the baseline
  const bars = values.map((v, i) => {
    if (!(v > 0)) return null;
    const x0 = cx(i) - bw / 2, y0 = y(v), base = y(0);
    const r = Math.min(4, bw / 2, base - y0);
    const d = `M${x0} ${base} V${y0 + r} Q${x0} ${y0} ${x0 + r} ${y0} H${x0 + bw - r} Q${x0 + bw} ${y0} ${x0 + bw} ${y0 + r} V${base} Z`;
    const p = el('path', { d, fill: INK.series, class: 'dc-col' }, svg);
    if (!reduced()) { p.style.transformOrigin = `${cx(i)}px ${base}px`; p.style.animation = `dcGrow .6s cubic-bezier(.2,.8,.2,1) ${Math.min(i * 18, 360)}ms both`; }
    return p;
  });

  // the extreme, labelled on its cap
  if (max > 0) {
    const mi = values.indexOf(Math.max(...values));
    const t = el('text', { x: cx(mi), y: y(values[mi]) - 7, 'text-anchor': 'middle', class: 'dc-cap' }, svg);
    t.textContent = fmt(values[mi]);
  }

  // average: dashed reference line, named at its end
  if (spec.avg > 0) {
    const ay = y(spec.avg);
    el('line', { x1: L, x2: W - R, y1: ay, y2: ay, stroke: INK.soft, 'stroke-width': 1.5, 'stroke-dasharray': '6 4', class: 'dc-ref' }, svg);
    const t1 = el('text', { x: W - R + 8, y: ay - 2, class: 'dc-ref-l' }, svg);
    t1.textContent = spec.avgLabel || 'Avg';
    const t2 = el('text', { x: W - R + 8, y: ay + 11, class: 'dc-ref-v' }, svg);
    t2.textContent = fmt(spec.avg);
  }

  // hover / focus layer
  const hit = el('rect', { x: L, y: TOP - 6, width: plotW, height: PH + 6, fill: 'transparent' }, svg);
  let active = -1;
  const setActive = (i, fromKey) => {
    if (i === active && !fromKey) return;
    active = i;
    if (i < 0) { cross.setAttribute('opacity', 0); bars.forEach((b) => b && b.classList.remove('is-dim', 'is-on')); hideTip(); return; }
    cross.setAttribute('x1', cx(i)); cross.setAttribute('x2', cx(i)); cross.setAttribute('opacity', 1);
    bars.forEach((b, k) => { if (!b) return; b.classList.toggle('is-on', k === i); b.classList.toggle('is-dim', k !== i); });
    const box = svg.getBoundingClientRect();
    const v = values[i];
    const unit = spec.unit || '';
    const vLine = `${fmt(v)} ${v === 1 ? unit : (spec.units || unit + 's')}`.trim();
    showTip([vLine, (spec.tips || [])[i] || (spec.labels || [])[i] || ''], { left: box.left + cx(i) - 1, top: box.top + Math.min(y(v), y(0)) - 2, width: 2, height: 0 });
  };
  const pick = (e) => {
    const box = svg.getBoundingClientRect();
    const px = (e.clientX - box.left) * (W / box.width);
    setActive(Math.max(0, Math.min(n - 1, Math.floor((px - L) / band))));
  };
  hit.addEventListener('pointermove', pick);
  hit.addEventListener('pointerdown', pick);
  hit.addEventListener('pointerleave', () => setActive(-1));
  svg.addEventListener('focus', () => setActive(n - 1, true));
  svg.addEventListener('blur', () => setActive(-1));
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setActive(Math.max(0, Math.min(n - 1, (active < 0 ? n - 1 : active) + (e.key === 'ArrowLeft' ? -1 : 1))), true);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault(); setActive(e.key === 'Home' ? 0 : n - 1, true);
    } else if (e.key === 'Escape') { setActive(-1); }
  });
}

// ── Hydrate everything under root (after every render) ───────────────────
const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => {
  for (const en of entries) {
    const n = en.target;
    const w = Math.round(en.contentRect.width);
    if (!w || n.__w === w) continue;
    n.__w = w;
    if (n.__draw) n.__draw();
  }
}) : null;

function bindDraw(node, key, draw) {
  if (node.__key === key && node.childNodes.length) return;
  node.__key = key;
  node.__draw = draw;
  node.__w = Math.round(node.clientWidth);
  draw();
  if (resizeObs && !node.__observed) { node.__observed = true; resizeObs.observe(node); }
}

export function hydrate(root = document) {
  bindTips();
  root.querySelectorAll('.js-count').forEach((n) => {
    const v = n.getAttribute('data-value');
    if (n.__v !== v) { n.__v = v; countTo(n, v); }
  });
  root.querySelectorAll('.js-spark').forEach((n) => {
    const raw = n.getAttribute('data-values') || '';
    bindDraw(n, raw, () => sparkline(n, raw ? raw.split(',').map(Number) : []));
  });
  root.querySelectorAll('.js-chart').forEach((n) => {
    const raw = n.getAttribute('data-chart') || '{}';
    let spec; try { spec = JSON.parse(raw); } catch { spec = { values: [] }; }
    bindDraw(n, raw, () => columnChart(n, spec));
  });
}
