// Map labels: a hand-made 5x7 pixel font, fantasy name generation, and label rendering.
import { rgb } from './palette.js';
import { mulberry32 } from './rng.js';

const F = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '..#..', '..#..', '.#...'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  '&': ['.##..', '#..#.', '.##..', '.#...', '#.#.#', '#..#.', '.##.#'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};
// narrow glyphs get trimmed advance for nicer kerning
const NARROW = { I: 3, '.': 3, ',': 3, "'": 3, ':': 3, '!': 3, 1: 4, ' ': 3 };
const GLYPHS = {};
for (const ch in F) {
  const rows = F[ch];
  // trim empty columns on the left for narrow glyphs
  let left = 0;
  if (NARROW[ch]) { while (left < 4 && rows.every(r => r[left] === '.')) left++; }
  GLYPHS[ch] = { rows, left, adv: NARROW[ch] || 5 };
}

export const LABEL_STYLES = {
  white: { fill: rgb('#f8f8f8'), shade: rgb('#c8d0e0'), out: rgb('#101018') },
  gold: { fill: rgb('#ffe060'), shade: rgb('#e09828'), out: rgb('#201008') },
  sea: { fill: rgb('#d8f0ff'), shade: rgb('#88c0f0'), out: rgb('#001040') },
  red: { fill: rgb('#ff8070'), shade: rgb('#d03828'), out: rgb('#200808') },
};
export const LABEL_STYLE_KEYS = Object.keys(LABEL_STYLES);

function glyph(ch) { return GLYPHS[ch] || GLYPHS[ch.toUpperCase()] || GLYPHS['?']; }
export function textWidth(text, size = 1) {
  let w = 0;
  for (const ch of text.toUpperCase()) w += glyph(ch).adv + 1;
  return Math.max(0, w - 1) * size;
}
export function labelBounds(l) {
  const s = l.size || 1, w = textWidth(l.text, s) + 2, h = 7 * s + 2;
  const x0 = Math.round(l.x - w / 2), y0 = Math.round(l.y - h / 2);
  return { x0, y0, x1: x0 + w + 1, y1: y0 + h + 1 };
}

// Draw a label into a packed RGBA buffer, clipped to [cx0,cy0,cx1,cy1)
export function drawLabel(out, W, l, cx0, cy0, cx1, cy1) {
  const s = l.size || 1, st = LABEL_STYLES[l.style] || LABEL_STYLES.white;
  const b = labelBounds(l);
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const mask = new Uint8Array(bw * bh); // 1 = fill, 2 = shade row
  let pen = 1;
  for (const ch of l.text.toUpperCase()) {
    const g = glyph(ch);
    for (let gy = 0; gy < 7; gy++) for (let gx = g.left; gx < 5; gx++) {
      if (g.rows[gy][gx] !== '#') continue;
      for (let sy = 0; sy < s; sy++) for (let sx = 0; sx < s; sx++) {
        const x = pen + (gx - g.left) * s + sx, y = 1 + gy * s + sy;
        if (x < bw && y < bh) mask[y * bw + x] = gy >= 5 ? 2 : 1;
      }
    }
    pen += (g.adv + 1) * s;
  }
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const tx = b.x0 + x, ty = b.y0 + y;
    if (tx < cx0 || ty < cy0 || tx >= cx1 || ty >= cy1) continue;
    const m = mask[y * bw + x];
    if (m) { out[ty * W + tx] = m === 2 ? st.shade : st.fill; continue; }
    // 8-neighbour outline, plus a drop shadow below-right
    let n = false;
    for (let oy = -1; oy <= 1 && !n; oy++) for (let ox = -1; ox <= 1; ox++) {
      const xx = x + ox, yy = y + oy;
      if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && mask[yy * bw + xx]) { n = true; break; }
    }
    if (n) out[ty * W + tx] = st.out;
  }
}

// ---------------------------------------------------------------- names
// Each world gets its own "language" so its names feel related.
const LANGS = [
  { on: ['b', 'd', 'g', 'k', 'v', 'z', 'dr', 'gr', 'kr', 'th', 'br'], nu: ['a', 'o', 'u', 'a', 'e'], co: ['n', 'r', 'k', 'th', 'rn', 'g', 'ld', ''] },
  { on: ['l', 'm', 'n', 's', 'th', 'f', 'v', 'el', 'y', 'sh'], nu: ['a', 'e', 'i', 'ae', 'ia', 'ie', 'o'], co: ['l', 'n', 'r', 's', 'th', 'nd', '', ''] },
  { on: ['k', 't', 'm', 'r', 'h', 'n', 's', 'y', 'z'], nu: ['a', 'i', 'o', 'u', 'e'], co: ['', '', 'n', '', 'ka', 'ri'] },
  { on: ['al', 'qu', 'z', 'r', 'sh', 'kh', 'm', 'b', 'j', 'n'], nu: ['a', 'i', 'u', 'ei', 'a'], co: ['r', 'n', 'm', 'sh', 'd', '', ''] },
  { on: ['c', 'g', 'f', 'b', 'p', 't', 'l', 'w', 'h', 'gw'], nu: ['e', 'y', 'a', 'o', 'i', 'ae'], co: ['n', 'll', 'th', 'dd', 'r', 'wyn', ''] },
];
const BAD = /(.)\1\1|aa|ii|uu|yy|zz|wy[aeiou]w|q[^u]/;

export function makeNamer(seed) {
  const rnd = mulberry32(seed ^ 0x5bd1e995);
  const lang = LANGS[Math.floor(rnd() * LANGS.length)];
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const used = new Set();
  const word = (minS = 2, maxS = 3) => {
    for (let t = 0; t < 40; t++) {
      const n = minS + Math.floor(rnd() * (maxS - minS + 1));
      let w = '';
      for (let i = 0; i < n; i++) w += pick(lang.on) + pick(lang.nu) + (i === n - 1 || rnd() < 0.35 ? pick(lang.co) : '');
      if (w.length < 4 || w.length > 10 || BAD.test(w) || used.has(w)) continue;
      used.add(w);
      return w[0].toUpperCase() + w.slice(1);
    }
    return 'Nameless';
  };
  return {
    word,
    town: () => (rnd() < 0.12 ? pick(['Port ', 'Fort ', 'Old ', 'New ']) : '') + word(2, 2),
    castle: () => word(2, 3),
    land: () => word(2, 3),
    sea: () => (rnd() < 0.5 ? word(2, 2) + ' Sea' : pick(['Sea of ', 'Gulf of ', 'Bay of ']) + word(2, 2)),
    dungeon: (type) => {
      const w = word(2, 2);
      return ({ tower: 'Tower of ' + w, cave: w + ' Cave', shrine: w + ' Shrine', pyramid: 'Tomb of ' + w, ruins: w + ' Ruins', volcano: 'Mt. ' + w, portal: w + ' Gate' })[type] || w;
    },
  };
}
