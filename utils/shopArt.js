// Drawn artwork for the homepage "Shop by" rows when a tile has no
// photographed piece: a gold line drawing of each jewelry type (Shop
// Jewelry by Type) and a faceted gem in the stone's own colour (Shop
// Gemstones by Stone). Also the colour each gemstone tile glows with.
// Everything returns plain strings (SVG data URIs / CSS colours).
import { shapeKey } from './shapeIcon.js';

// ── Gem colours ─────────────────────────────────────────────────────────
// [base, light, deep] per stone / colour word, most specific first.
const TONES = [
  [/paraiba|blue[- ]?green|teal|tourmaline/, ['#18a6a0', '#8ff0e4', '#0b5a5c']],
  [/ruby|red|garnet|rubellite/, ['#b3122e', '#ff7a8a', '#5c0715']],
  [/sapphire|blue|lapis|iolite/, ['#1d4fb8', '#8fb4ff', '#0a2466']],
  [/emerald|green|peridot|tsavorite|jade/, ['#138a52', '#7fe3ad', '#06452a']],
  [/tanzanite|violet|purple|amethyst/, ['#6a3fb5', '#c9a8ff', '#2f1763']],
  [/spinel|pink|morganite|rose|kunzite/, ['#d6457a', '#ffb3cf', '#7a1a40']],
  [/colou?rless|white|clear|zirconia|\bcz\b|nano|moissanite|diamond/, ['#cfd9e4', '#ffffff', '#8193a6']],
  [/aqua|sky|zircon|topaz blue|turquoise/, ['#3aa9d6', '#b9ecff', '#155c7a']],
  [/citrine|yellow|golden|heliodor/, ['#e0a31c', '#ffe58a', '#7d5407']],
  [/orange|topaz|padparadscha|coral|mandarin/, ['#e86b2c', '#ffc19c', '#7d2d08']],
  [/alexandrite/, ['#2f7d6e', '#b28bd6', '#1b3e38']],
  [/opal|moonstone/, ['#9fc3d8', '#ffffff', '#5c7f99']],
  [/pearl/, ['#e9dfcf', '#ffffff', '#b7a68b']],
  [/black|onyx/, ['#2b2b30', '#8a8a94', '#0c0c0f']],
  [/brown|champagne|cognac/, ['#8a5a2b', '#e0b98a', '#3f2409']],
];
const GOLD_TONE = ['#b08a3e', '#f3dca2', '#5e4514'];

export function gemTone(name) {
  const n = String(name || '').toLowerCase();
  const hit = TONES.find(([re]) => re.test(n));
  const [base, light, deep] = hit ? hit[1] : GOLD_TONE;
  return { base, light, deep };
}

// The cut each stone is usually shown in (a gemstone NAME tile), unless the
// name itself is a shape (a "by shape" tile).
const STONE_CUT = [
  [/emerald|aquamarine|tourmaline|tanzanite/, 'emerald'], [/sapphire|spinel|padparadscha/, 'cushion'],
  [/zirconia|cz|nano|moissanite|diamond/, 'round'], [/pearl/, 'pearl'], [/alexandrite|garnet/, 'round'],
];
const SHAPES = {
  round: 'M50 18a32 32 0 1 0 0.01 0Z',
  oval: 'M50 14C65 14 74 30 74 50S65 86 50 86 26 70 26 50 35 14 50 14Z',
  cushion: 'M36 19H64Q81 19 81 36V64Q81 81 64 81H36Q19 81 19 64V36Q19 19 36 19Z',
  square: 'M22 22H78V78H22Z',
  emerald: 'M35 15H65L75 25V75L65 85H35L25 75V25Z',
  asscher: 'M36 20H64L80 36V64L64 80H36L20 64V36Z',
  radiant: 'M32 17H68L75 24V76L68 83H32L25 76V24Z',
  pear: 'M50 13C61 31 75 45 75 61A25 25 0 0 1 25 61C25 45 39 31 50 13Z',
  marquise: 'M50 11C74 32 74 68 50 89C26 68 26 32 50 11Z',
  heart: 'M50 82C38 72 18 58 18 39 18 27 27 19 37 19 43 19 48 22 50 27 52 22 57 19 63 19 73 19 82 27 82 39 82 58 62 72 50 82Z',
  kite: 'M50 11L77 42L50 89L23 42Z',
  hexagon: 'M50 13L82 32V68L50 87L18 68V32Z',
  triangle: 'M50 15Q53 15 55 19L84 72Q86 79 79 79H21Q14 79 16 72L45 19Q47 15 50 15Z',
  baguette: 'M34 13H66V87H34Z',
  pentagon: 'M50 14L85 40L72 83H28L15 40Z',
  octagon: 'M37 16H63L84 37V63L63 84H37L16 63V37Z',
  lozenge: 'M50 11L81 50L50 89L19 50Z',
  shield: 'M21 21H79V46Q79 71 50 87Q21 71 21 46Z',
};

function cutFor(name, asShape) {
  const n = String(name || '').toLowerCase();
  if (asShape) return SHAPES[shapeKey(n)] ? shapeKey(n) : 'oval';
  const hit = STONE_CUT.find(([re]) => re.test(n));
  return hit ? hit[1] : 'oval';
}

// A faceted gem (top view) in `name`'s colour, on a transparent background.
// asShape: the tile is a shape ("Pear"), so draw that cut in a neutral sparkle.
export function gemArtSvg(name, { asShape = false, toneOf = '' } = {}) {
  const tone = gemTone(asShape ? (toneOf || 'white') : name);
  const cut = cutFor(name, asShape);
  if (cut === 'pearl') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>`
      + `<radialGradient id="p" cx=".36" cy=".32" r=".75"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="${tone.base}"/><stop offset="1" stop-color="${tone.deep}"/></radialGradient>`
      + `<radialGradient id="s" cx=".62" cy=".7" r=".4"><stop offset="0" stop-color="#ffd9ec" stop-opacity=".55"/><stop offset="1" stop-color="#ffd9ec" stop-opacity="0"/></radialGradient></defs>`
      + `<circle cx="50" cy="50" r="31" fill="url(#p)"/><circle cx="50" cy="50" r="31" fill="url(#s)"/>`
      + `<ellipse cx="40" cy="38" rx="9" ry="6" fill="#fff" opacity=".8" transform="rotate(-30 40 38)"/></svg>`;
  }
  const d = SHAPES[cut];
  // 16 wedges from the centre, alternately lit and shaded, clipped to the
  // outline; a lighter "table" on top; a glint.
  const wedges = Array.from({ length: 16 }, (_, i) => {
    const a1 = (i / 16) * Math.PI * 2; const a2 = ((i + 1) / 16) * Math.PI * 2;
    const p = (a) => `${(50 + Math.cos(a) * 70).toFixed(1)} ${(50 + Math.sin(a) * 70).toFixed(1)}`;
    const fill = i % 2 ? '#000' : '#fff';
    const op = i % 2 ? (0.1 + (i % 4) * 0.03) : (0.12 + ((i * 7) % 5) * 0.04);
    return `<path d="M50 50L${p(a1)}L${p(a2)}Z" fill="${fill}" opacity="${op.toFixed(2)}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>`
    + `<radialGradient id="b" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="${tone.light}"/><stop offset=".45" stop-color="${tone.base}"/><stop offset="1" stop-color="${tone.deep}"/></radialGradient>`
    + `<linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".6" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#fff" stop-opacity=".25"/></linearGradient>`
    + `<clipPath id="c"><path d="${d}"/></clipPath></defs>`
    + `<g transform="translate(50 50) scale(.86) translate(-50 -50)">`
    + `<path d="${d}" fill="url(#b)"/>`
    + `<g clip-path="url(#c)">${wedges}</g>`
    + `<path d="${d}" transform="translate(50 50) scale(.5) translate(-50 -50)" fill="url(#t)" stroke="#fff" stroke-opacity=".55" stroke-width="1.6"/>`
    + `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.4"/>`
    + `<path d="M36 30 L41 27 L39 33Z" fill="#fff" opacity=".9"/>`
    + `</g></svg>`;
}
export function gemArtDataUri(name, opts) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(gemArtSvg(name, opts));
}

// ── Jewelry line drawings ───────────────────────────────────────────────
const GOLD = '#a8823a';
const ICONS = {
  ring: `<ellipse cx="60" cy="86" rx="25" ry="27"/><ellipse cx="60" cy="86" rx="19" ry="21" opacity=".55"/>
    <g transform="translate(60 56)"><path d="M-9 0h18l-9 11z"/><path d="M-9 0l4-6h10l4 6"/><path d="M-5-6l5 6 5-6"/></g>`,
  earring: `<circle cx="60" cy="42" r="6"/><path d="M60 48v10"/>
    <path d="M60 58c-13 12-17 26-10 36 4 6 16 6 20 0 7-10 3-24-10-36z"/><path d="M60 66v24" opacity=".55"/>`,
  pendant: `<path d="M26 26c6 24 20 38 34 40M94 26c-6 24-20 38-34 40"/><circle cx="60" cy="68" r="3"/>
    <path d="M60 71l-11 16 11 22 11-22z"/><path d="M49 87h22M60 71v38" opacity=".55"/>`,
  necklace: `<path d="M24 28c4 40 22 60 36 60s32-20 36-60"/>
    <g>${[0.18, 0.34, 0.5, 0.66, 0.82].map((t) => {
      const x = 24 + t * 72; const y = 28 + Math.sin(t * Math.PI) * 60;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${t === 0.5 ? 6 : 3.5}"/>`;
    }).join('')}</g>`,
  bracelet: `<ellipse cx="60" cy="74" rx="34" ry="16"/><ellipse cx="60" cy="70" rx="34" ry="16" opacity=".55"/>
    ${[-24, -12, 0, 12, 24].map((dx) => `<circle cx="${60 + dx}" cy="${86 - Math.abs(dx) * 0.28}" r="3"/>`).join('')}`,
  bangle: `<ellipse cx="60" cy="72" rx="34" ry="34"/><ellipse cx="60" cy="72" rx="27" ry="27" opacity=".55"/>
    <g transform="translate(60 38)"><path d="M-6 0h12l-6 7z"/></g>`,
  chain: [0, 1, 2, 3].map((i) => `<rect x="${38 + (i % 2) * 6}" y="${26 + i * 18}" width="${32 - (i % 2) * 12}" height="22" rx="11" ${i % 2 ? 'opacity=".6"' : ''}/>`).join(''),
  brooch: `<g transform="translate(60 72)">${[0, 60, 120, 180, 240, 300].map((a) => `<ellipse cx="0" cy="-19" rx="9" ry="15" transform="rotate(${a})"/>`).join('')}
    <circle r="8"/><path d="M-30 30l60-60" opacity=".55"/></g>`,
  sparkle: `<g transform="translate(60 72)"><path d="M0-34C3-12 12-3 34 0 12 3 3 12 0 34-3 12-12 3-34 0-12-3-3-12 0-34z"/>
    <path d="M24-28c1 6 3 8 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-1 8-3 9-9z" opacity=".6"/></g>`,
};
const JEWEL_RULES = [
  [/ear|stud|hoop|jhumka/, 'earring'], [/ring|band|solitaire/, 'ring'], [/pendant|locket/, 'pendant'],
  [/necklace|choker|mangalsutra|haar/, 'necklace'], [/bangle|kada/, 'bangle'], [/bracelet|tennis/, 'bracelet'],
  [/chain/, 'chain'], [/brooch|pin/, 'brooch'], [/gold|silver|platinum|diamond|moissanite|cvd/, 'ring'],
];
export function jewelryKey(name) {
  const n = String(name || '').toLowerCase();
  const hit = JEWEL_RULES.find(([re]) => re.test(n));
  return hit ? hit[1] : 'sparkle';
}
// Portrait (120×150) champagne panel with the piece drawn in gold — sized
// for the arched Jewelry cards.
export function jewelryArtSvg(name) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150" preserveAspectRatio="xMidYMid slice"><defs>`
    + `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf6ec"/><stop offset="1" stop-color="#eadbbd"/></linearGradient>`
    + `<radialGradient id="gl" cx=".5" cy=".45" r=".55"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="120" height="150" fill="url(#bg)"/><rect width="120" height="150" fill="url(#gl)"/>`
    + `<g transform="translate(60 77) scale(1.28) translate(-60 -72)" fill="none" stroke="${GOLD}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[jewelryKey(name)]}</g>`
    + `</svg>`;
}
export function jewelryArtDataUri(name) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(jewelryArtSvg(name));
}
