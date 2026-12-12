// A drawn diamond outline for a shape name — shown in the homepage "Shop by
// Shape" tiles (and the admin preview) when no photographed stone of that
// shape is available, so every shape on the list still gets a tile.
// Returns an SVG data URI for an <img src>.

const GOLD = '#a8823a';
const C = 50;

// Outline paths in a 100×100 box, centred on (50,50).
const PATHS = {
  round: 'M50 18a32 32 0 1 0 0.01 0Z',
  oval: 'M50 16C64 16 73 31 73 50S64 84 50 84 27 69 27 50 36 16 50 16Z',
  cushion: 'M36 20H64Q80 20 80 36V64Q80 80 64 80H36Q20 80 20 64V36Q20 20 36 20Z',
  square: 'M22 22H78V78H22Z',
  emerald: 'M35 16H65L74 25V75L65 84H35L26 75V25Z',
  asscher: 'M36 20H64L80 36V64L64 80H36L20 64V36Z',
  radiant: 'M32 18H68L74 24V76L68 82H32L26 76V24Z',
  pear: 'M50 14C61 31 74 45 74 61A24 24 0 0 1 26 61C26 45 39 31 50 14Z',
  marquise: 'M50 12C73 32 73 68 50 88C27 68 27 32 50 12Z',
  heart: 'M50 82C38 72 18 58 18 39 18 27 27 19 37 19 43 19 48 22 50 27 52 22 57 19 63 19 73 19 82 27 82 39 82 58 62 72 50 82Z',
  kite: 'M50 12L76 42L50 88L24 42Z',
  hexagon: 'M50 14L81 32V68L50 86L19 68V32Z',
  triangle: 'M50 16Q53 16 55 20L83 72Q85 78 79 78H21Q15 78 17 72L45 20Q47 16 50 16Z',
  baguette: 'M34 14H66V86H34Z',
  pentagon: 'M50 15L84 40L71 82H29L16 40Z',
  octagon: 'M37 17H63L83 37V63L63 83H37L17 63V37Z',
  lozenge: 'M50 12L80 50L50 88L20 50Z',
  shield: 'M22 22H78V46Q78 70 50 86Q22 70 22 46Z',
};

// Shape names vary ("Hexagonal", "Cut-Cornered Rectangular Modified
// Brilliant", "Long Cushion"…) — match on keywords, most specific first.
const RULES = [
  [/heart/, 'heart'], [/pear|drop/, 'pear'], [/marquise|navette/, 'marquise'], [/kite/, 'kite'],
  [/hex/, 'hexagon'], [/pent/, 'pentagon'], [/octa/, 'octagon'], [/shield/, 'shield'],
  [/tri|tringle|trillion/, 'triangle'], [/baguette|bullet/, 'baguette'], [/lozenge|rhomb|diamond shape/, 'lozenge'],
  [/asscher/, 'asscher'], [/emerald|cut-cornered|step/, 'emerald'], [/radiant|rectang/, 'radiant'],
  [/cushion/, 'cushion'], [/princess|square/, 'square'], [/oval/, 'oval'], [/round|rose|brilliant|polki/, 'round'],
];

export function shapeKey(name) {
  const n = String(name || '').toLowerCase();
  const hit = RULES.find(([re]) => re.test(n));
  return hit ? hit[1] : 'round';
}

export function shapeIconSvg(name) {
  const key = shapeKey(name);
  const d = PATHS[key];
  // The outline, a smaller "table" facet inside it, and a few facet lines
  // from the centre — enough to read as a cut stone at tile size.
  const facets = key === 'round' || key === 'oval' || key === 'cushion'
    ? [[50, 18], [72.6, 27.4], [82, 50], [72.6, 72.6], [50, 82], [27.4, 72.6], [18, 50], [27.4, 27.4]]
      .map(([x, y]) => `<line x1="${C + (x - C) * 0.5}" y1="${C + (y - C) * 0.5}" x2="${x}" y2="${y}"/>`).join('')
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffdf8"/><stop offset=".55" stop-color="#f2e7cf"/><stop offset="1" stop-color="#e2cfa6"/></linearGradient>`
    + `<radialGradient id="h" cx=".35" cy=".3" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="100" height="100" fill="#f6f1e7"/>`
    + `<g transform="translate(50 50) scale(.78) translate(-50 -50)" fill="none" stroke="${GOLD}" stroke-linejoin="round">`
    + `<path d="${d}" fill="url(#g)" stroke-width="2.4"/>`
    + `<path d="${d}" transform="translate(50 50) scale(.5) translate(-50 -50)" stroke-width="2.6" opacity=".75"/>`
    + `<g stroke-width="1.3" opacity=".55">${facets}</g>`
    + `<path d="${d}" fill="url(#h)" stroke="none"/>`
    + `</g></svg>`;
}

export function shapeIconDataUri(name) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(shapeIconSvg(name));
}
