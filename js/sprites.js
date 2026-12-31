// Hand-authored overworld feature sprites (original art).
// Authoring: chars map to colours; '.' is transparent. A 1px dark outline is
// generated automatically around every sprite, so art is drawn "inside".
import { rgb } from './palette.js';

const KEY = {
  k: '#141018', x: '#2a2238', w: '#f8f8f8', l: '#d0d4e0', g: '#949cb0', d: '#5c6478', e: '#3a4054',
  r: '#e84830', R: '#9c2418', o: '#f8a040', y: '#f8e060', Y: '#c09020',
  b: '#5890f0', B: '#2c4898', n: '#b87840', N: '#6a4020', t: '#ecd098', T: '#b48c54',
  G: '#58c038', D: '#1f7020', c: '#98e8ff', C: '#3898d0', p: '#c070f0', P: '#6a30a0',
  m: '#ff78b8', s: '#ffffff', a: '#e8eef8', q: '#7088a8',
};

const RAW = {
  castle: [
    '..r....y....r..',
    '.rrR...b...rrR.',
    'rrrRR.bbB.rrrRR',
    '.lgd.bbbBB.lgd.',
    '.lxd.lgxgd.lxd.',
    '.lgd.lgggd.lgd.',
    '.lgdl.l.l.dlgd.',
    '.lgdlllllggdlgd',
    '.lgdllgxlggdlgd',
    '.lgdllxxxggdlgd',
    '.lgdllxxxggdlgd',
    'eeeeeeeeeeeeeee',
  ],
  town: [
    '......r........',
    '.....rrR.......',
    '..b.rrrRR..r...',
    '.bbBtwwwT.rrR..',
    'bbbBBwxwTrrrRR.',
    '.twTtwwwT.twwT.',
    '.txTtwxwT.twxT.',
    '..G..........G.',
  ],
  village: [
    '...n......',
    '..nnN.....',
    '.nnnNN.r..',
    '..twT.rrR.',
    '..txTrrrRR',
    '.G.....txT',
  ],
  city: [
    '....b..........',
    '...bbB...r.....',
    '..bbbBB.rrR..b.',
    '..lwwlg.lwg.bbB',
    'r.lxwxg.lxg.lwg',
    'rR.lwwlglwglwxg',
    'twlxwxglxglwwg.',
    'twlwwwglwgllxg.',
    'eeeeeeeeeeeeee.',
  ],
  cave: [
    '....ddddd....',
    '..ddgglggdd..',
    '.dgglllllggd.',
    'dgglkkkkklggd',
    'dglkxxxxxklgd',
    'dgkxxxxxxxkgd',
    'dgkxxPxxxxkgd',
    'eeekxxxxxxkee',
  ],
  tower: [
    '...p...',
    '..ppP..',
    '.pppPP.',
    '..lgd..',
    '..lxd..',
    '..lgd..',
    '..lgd..',
    '.llgdd.',
    '.lgxgd.',
    '.lgggd.',
    '.lgxgd.',
    'llgggdd',
    'lggxxgd',
    'eeeeeee',
  ],
  shrine: [
    '.....y.....',
    '....rrR....',
    '...rrrRR...',
    '..rrrrRRR..',
    '.RRRRRRRRR.',
    '..w.w.w.w..',
    '..w.wxw.w..',
    '..w.wxw.w..',
    'lllllllllll',
    'ggggggggggg',
  ],
  pyramid: [
    '.......y.......',
    '......ttT......',
    '.....tttTT.....',
    '....ttttTTT....',
    '...tttttTTTT...',
    '..ttttttTTTTT..',
    '.tttttxxTTTTTT.',
    'ttttttxxTTTTTTT',
  ],
  lighthouse: [
    '...y...',
    '..yoy..',
    '..RrR..',
    '..www..',
    '..rrR..',
    '..wwl..',
    '.rrrRR.',
    '.wwwwl.',
    '.rrxRR.',
    'ggggggg',
  ],
  ruins: [
    '.l.......l...',
    '.lg.....lg...',
    '.lg..l..lg.l.',
    '.lg..lg.lg.lg',
    'llgglggllgglg',
    'g.g..g.dg..g.',
  ],
  port: [
    'n.....n.....n',
    'NnnnnnNnnnnnN',
    'N.N...N...N.N',
  ],
  bridge_h: [
    'n.n.n.n.n.n.n.n',
    'ttttTttttTttttT',
    'TTTTTTTTTTTTTTT',
    'N.....N.....N..',
  ],
  bridge_v: [
    'nTtTn',
    '.TtT.',
    'nTtTn',
    '.TtT.',
    'nTtTn',
    '.TtT.',
    'nTtTn',
    '.TtT.',
    'nTtTn',
    '.TtT.',
    'nTtTn',
    '.TtT.',
    'nTtTn',
  ],
  ship: [
    '.....w.....',
    '....wwl....',
    '...wwwl....',
    '..wwwwl..r.',
    '.....n...rR',
    'NnnnnnnnnnN',
    '.NNnnnnnNN.',
  ],
  airship: [
    '...lllllll....',
    '.llwwwwwwllg..',
    'lwwwwwwwwwwlgg',
    '.llgggggggggd.',
    '...dgd..dgd...',
    '....NnnnnN.r..',
    '.....NNNNN.rR.',
  ],
  crystal: [
    '....c....',
    '...ccC...',
    '..csccC..',
    '..csccC..',
    '.ccsccCC.',
    '..cccCC..',
    '...cCC...',
    '..ggggd..',
  ],
  camp: [
    '....r....',
    '...rrR...',
    '..rrrRR..',
    '.rrrxRRR.',
    'rrrrxRRRR',
    '...N.o.N.',
  ],
  windmill: [
    'w.....w',
    '.w...w.',
    '..wnw..',
    '..nyn..',
    '..wnw..',
    '.wtTTw.',
    'w.tTT.w',
    '..txT..',
    '.ttxTT.',
  ],
  igloo: [
    '...aaa...',
    '..asaaq..',
    '.asaaaqq.',
    '.aaaaaqq.',
    'aaaxxaaqq',
    'aaaxxaaqq',
  ],
  oasis: [
    '.GG...GG...',
    'GGDG.GGDG..',
    '..n...n....',
    '..n.cc.n...',
    '..ncCCcn...',
    '..cCCCCc...',
    '...cccc....',
  ],
  volcano: [
    '.....oro.......',
    '....oyoro......',
    '....NRRRN......',
    '...NnrrRNN.....',
    '..NnnNNNNNN....',
    '.NnnnNNNNNNN...',
    'NnnnnnNNNNNNNN.',
  ],
  portal: [
    '..lll..',
    '.ld.dl.',
    'ldpmpdl',
    'lpmsmpd',
    'lpmsmpd',
    'ldpmpdd',
    'gg...dd',
  ],
  stones: [
    '.l.....l....',
    '.lg.l..lg.l.',
    '.lg.lg.lg.lg',
    'eee.eee.ee.e',
  ],
  whirlpool: [
    '...cccc...',
    '.ccCCCCcc.',
    'cCCbBBBCCc',
    'cCbBccBbCc',
    'cCbBBcBbCc',
    'cCCbBBbCCc',
    '.ccCCCCcc.',
    '...cccc...',
  ],
  reef: [
    '.d.....',
    'dgd..d.',
    'ccc.dgd',
    '....ccc',
  ],
  signpost: [
    'nnnnN',
    'nttTN',
    'nnnnN',
    '..N..',
    '..N..',
  ],
};

// Display metadata: name, category, and whether it sits on water.
export const SPRITE_META = {
  castle: { name: 'Castle', cat: 'Settlements' },
  city: { name: 'City', cat: 'Settlements' },
  town: { name: 'Town', cat: 'Settlements' },
  village: { name: 'Village', cat: 'Settlements' },
  igloo: { name: 'Snow Hut', cat: 'Settlements' },
  camp: { name: 'Camp', cat: 'Settlements' },
  windmill: { name: 'Windmill', cat: 'Settlements' },
  port: { name: 'Dock', cat: 'Settlements', water: true },
  cave: { name: 'Cave', cat: 'Dungeons' },
  tower: { name: 'Tower', cat: 'Dungeons' },
  shrine: { name: 'Shrine', cat: 'Dungeons' },
  pyramid: { name: 'Pyramid', cat: 'Dungeons' },
  ruins: { name: 'Ruins', cat: 'Dungeons' },
  volcano: { name: 'Volcano', cat: 'Dungeons' },
  portal: { name: 'Portal', cat: 'Dungeons' },
  lighthouse: { name: 'Lighthouse', cat: 'Landmarks' },
  crystal: { name: 'Crystal', cat: 'Landmarks' },
  stones: { name: 'Standing Stones', cat: 'Landmarks' },
  oasis: { name: 'Oasis', cat: 'Landmarks' },
  signpost: { name: 'Signpost', cat: 'Landmarks' },
  bridge_h: { name: 'Bridge (E–W)', cat: 'Crossings', water: true },
  bridge_v: { name: 'Bridge (N–S)', cat: 'Crossings', water: true },
  ship: { name: 'Ship', cat: 'Vessels', water: true },
  airship: { name: 'Airship', cat: 'Vessels' },
  whirlpool: { name: 'Whirlpool', cat: 'Vessels', water: true },
  reef: { name: 'Reef', cat: 'Vessels', water: true },
};

// Compile: returns {w,h,px:Uint32Array (0 = transparent), ax, ay} with outline baked in.
const OUTLINE = rgb('#141018');
function compile(rows) {
  const ih = rows.length, iw = Math.max(...rows.map(r => r.length));
  const w = iw + 2, h = ih + 2;
  const px = new Uint32Array(w * h);
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    const ch = rows[y][x] || '.';
    if (ch !== '.') px[(y + 1) * w + x + 1] = rgb(KEY[ch] || '#ff00ff');
  }
  const out = px.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[y * w + x]) continue;
    const n = (x > 0 && px[y * w + x - 1]) || (x < w - 1 && px[y * w + x + 1]) || (y > 0 && px[(y - 1) * w + x]) || (y < h - 1 && px[(y + 1) * w + x]);
    if (n) out[y * w + x] = OUTLINE;
  }
  return { w, h, px: out, ax: Math.floor(w / 2), ay: h - 1 };
}

export const SPRITES = {};
for (const k in RAW) SPRITES[k] = compile(RAW[k]);
export const SPRITE_KEYS = Object.keys(SPRITE_META);

export function spriteBounds(o) {
  const s = SPRITES[o.type];
  if (!s) return { x0: o.x, y0: o.y, x1: o.x + 1, y1: o.y + 1 };
  return { x0: o.x - s.ax, y0: o.y - s.ay, x1: o.x - s.ax + s.w + 1, y1: o.y - s.ay + s.h + 1 };
}
