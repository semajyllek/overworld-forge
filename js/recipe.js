// Map recipes: build a world from a declarative JSON description.
// Pure module (no DOM) so it runs in the browser, a worker, and Node (tools/forge.mjs).
//
// Coordinates are fractions of the map: [0,0] top-left, [1,1] bottom-right, x east, y south.
// See AGENTS.md for the full format and examples.
import { World } from './world.js';
import { G, C, GROUND_INFO, COVER_INFO } from './palette.js';
import { generateWorld, autoBiome, populate, nameWorld, ARCHETYPES } from './generate.js';
import { SPRITES, SPRITE_META, spriteBounds } from './sprites.js';
import { LABEL_STYLES, labelBounds } from './labels.js';
import { mulberry32, strToSeed, fbm, vnoise, hash2 } from './rng.js';

export const SIZES = { S: [1024, 768], M: [1536, 1152], L: [2048, 1536], XL: [2560, 1920] };
export const GROUND_KEYS = Object.fromEntries(GROUND_INFO.map(g => [g.key, g.id]));
export const COVER_KEYS = Object.fromEntries(COVER_INFO.map(c => [c.key, c.id]));
Object.assign(GROUND_KEYS, { sea: G.WATER, ocean: G.WATER, desert: G.SAND, grassland: G.GRASS, snowfield: G.SNOW, wasteland: G.WASTE, tundra: G.SNOW, marsh: G.SWAMP });
Object.assign(COVER_KEYS, { bare: C.NONE, trees: C.FOREST, woods: C.FOREST, pines: C.PINE, taiga: C.PINE, mountains: C.MOUNTAIN, peaks: C.SNOWPEAK, snowpeaks: C.SNOWPEAK, dead: C.DEADWOOD });

const COMPASS = {
  center: [0.5, 0.5], centre: [0.5, 0.5], middle: [0.5, 0.5], c: [0.5, 0.5],
  n: [0.5, 0.2], north: [0.5, 0.2], s: [0.5, 0.8], south: [0.5, 0.8],
  e: [0.8, 0.5], east: [0.8, 0.5], w: [0.2, 0.5], west: [0.2, 0.5],
  ne: [0.78, 0.22], northeast: [0.78, 0.22], nw: [0.22, 0.22], northwest: [0.22, 0.22],
  se: [0.78, 0.78], southeast: [0.78, 0.78], sw: [0.22, 0.78], southwest: [0.22, 0.78],
};
const OFFSET = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0], ne: [0.7, -0.7], nw: [-0.7, -0.7], se: [0.7, 0.7], sw: [-0.7, 0.7] };
const normDir = (d) => String(d).toLowerCase().replace(/[\s_-]/g, '').replace('north', 'n').replace('south', 's').replace('east', 'e').replace('west', 'w');

export function compass(x, y) {
  const v = y < 1 / 3 ? 'north' : y > 2 / 3 ? 'south' : '';
  const h = x < 1 / 3 ? 'west' : x > 2 / 3 ? 'east' : '';
  return v && h ? v + '-' + h : v || h || 'centre';
}

// ------------------------------------------------------------------
// Shapes -> signed distance in pixels (positive inside)
// ------------------------------------------------------------------
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

class Ctx {
  constructor(W, H, seed, warn) {
    this.W = W; this.H = H; this.S = Math.min(W, H); this.seed = seed; this.warn = warn;
    this.names = new Map();   // name (lowercase) -> [x,y] px
  }
  pt(p, what) {   // position spec -> pixel coords
    const { W, H } = this;
    if (Array.isArray(p) && p.length >= 2 && isFinite(p[0]) && isFinite(p[1])) return [clamp01(p[0]) * W, clamp01(p[1]) * H];
    if (typeof p === 'string') {
      const k = p.toLowerCase().replace(/[\s_-]/g, '');
      if (COMPASS[k]) return [COMPASS[k][0] * W, COMPASS[k][1] * H];
      if (this.names.has(p.toLowerCase())) return this.names.get(p.toLowerCase()).slice();
    }
    if (p && typeof p === 'object' && p.shore_of) {   // the edge of a lake / continent in a direction
      const [bx, by] = this.pt(p.shore_of, what);
      const d = OFFSET[normDir(p.dir || 's')] || OFFSET.s;
      const w = this.world;
      if (!w) { this.warn(`${what}: shore_of can only be used for places, labels and seas`); return [bx, by]; }
      const startWater = w.ground[Math.round(by) * w.w + Math.round(bx)] === G.WATER;
      for (let s = 0; s < this.S; s += 1) {
        const x = Math.round(bx + d[0] * s), y = Math.round(by + d[1] * s);
        if (!w.inb(x, y)) break;
        if ((w.ground[y * w.w + x] === G.WATER) !== startWater) {
          const back = startWater ? 7 : -7;   // step onto the land side of the shore
          return [x + d[0] * back, y + d[1] * back];
        }
      }
      this.warn(`${what}: found no shore ${p.dir || 's'} of "${p.shore_of}"`);
      return [bx, by];
    }
    if (p && typeof p === 'object' && p.near) {
      const base = this.pt(p.near, what);
      const d = OFFSET[normDir(p.dir || '')] || [0, 0];
      const dist = (p.dist ?? 0.06) * this.S;
      return [base[0] + d[0] * dist, base[1] + d[1] * dist];
    }
    this.warn(`${what || 'position'}: could not understand ${JSON.stringify(p)}; using the centre`);
    return [W / 2, H / 2];
  }
  pts(list, what) { return (list || []).map(p => this.pt(p, what)); }
  // a shape spec -> { sdf(x,y), bbox, centre }
  shape(sp, what) {
    const { W, H } = this;
    let kind = sp.shape || (sp.points && sp.width != null ? 'path' : sp.points ? 'polygon' : 'ellipse');
    if (kind === 'circle') kind = 'ellipse';
    if (kind === 'polygon' || kind === 'path') {
      const P = this.pts(sp.points, what);
      if (P.length < (kind === 'path' ? 2 : 3)) { this.warn(`${what}: a ${kind} needs at least ${kind === 'path' ? 2 : 3} points`); return null; }
      if (kind === 'path') {
        const hw = (sp.width ?? 0.05) * this.S / 2;
        const sdf = (x, y) => { let d = Infinity; for (let i = 0; i < P.length - 1; i++) d = Math.min(d, distSeg(x, y, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1])); return hw - d; };
        return { sdf, bbox: bboxOf(P, hw), centre: P[(P.length / 2) | 0], P, hw };
      }
      const sdf = (x, y) => {
        let inside = false, d = Infinity;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
          const [xi, yi] = P[i], [xj, yj] = P[j];
          if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
          d = Math.min(d, distSeg(x, y, xi, yi, xj, yj));
        }
        return inside ? d : -d;
      };
      let cx = 0, cy = 0; for (const [x, y] of P) { cx += x; cy += y; }
      return { sdf, bbox: bboxOf(P, 0), centre: [cx / P.length, cy / P.length] };
    }
    if (kind === 'rect') {
      const [cx, cy] = this.pt(sp.at ?? 'center', what);
      const sz = Array.isArray(sp.size) ? sp.size : [sp.size ?? 0.3, sp.size ?? 0.3];
      const hx = sz[0] * W / 2, hy = sz[1] * H / 2;
      const sdf = (x, y) => Math.min(hx - Math.abs(x - cx), hy - Math.abs(y - cy));
      return { sdf, bbox: [cx - hx, cy - hy, cx + hx, cy + hy], centre: [cx, cy] };
    }
    if (kind !== 'ellipse') this.warn(`${what}: unknown shape "${kind}", using an ellipse`);
    const [cx, cy] = this.pt(sp.at ?? 'center', what);
    const sz = Array.isArray(sp.size) ? sp.size : [sp.size ?? 0.3, (sp.size ?? 0.3) * W / H];
    const rx = Math.max(2, sz[0] * W / 2), ry = Math.max(2, sz[1] * H / 2);
    const a = (sp.rotate || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const m = Math.min(rx, ry), R = Math.max(rx, ry);
    const sdf = (x, y) => {
      const dx = x - cx, dy = y - cy;
      const u = (dx * ca + dy * sa) / rx, v = (-dx * sa + dy * ca) / ry;
      return (1 - Math.hypot(u, v)) * m;
    };
    return { sdf, bbox: [cx - R, cy - R, cx + R, cy + R], centre: [cx, cy] };
  }
  // call fn(i, d) for every pixel of a shape (d = signed distance incl. ragged-edge noise), d > -pad
  each(sp, what, defRough, pad, fn, salt = 0) {
    const s = this.shape(sp, what);
    if (!s) return null;
    const { W, H } = this;
    const rough = Math.max(0, Math.min(1.5, sp.roughness ?? defRough));
    const amp = rough * this.S * 0.09, f1 = this.S * 0.09, f2 = this.S * 0.022;
    const ns = this.seed + 977 * (salt + 1);
    const m = amp + pad + 2;
    const x0 = Math.max(0, Math.floor(s.bbox[0] - m)), y0 = Math.max(0, Math.floor(s.bbox[1] - m));
    const x1 = Math.min(W, Math.ceil(s.bbox[2] + m)), y1 = Math.min(H, Math.ceil(s.bbox[3] + m));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      let d = s.sdf(x, y);
      if (d < -m) continue;
      if (amp) d += ((fbm(x / f1, y / f1, ns, 4) - 0.5) * 2 + (vnoise(x / f2, y / f2, ns + 7) - 0.5) * 0.5) * amp;
      if (d > -pad) fn(y * W + x, d, x, y);
    }
    return s;
  }
}
const clamp01 = (v) => Math.max(0, Math.min(1, +v));
const SHAPE_KEYS = ['shape', 'at', 'size', 'rotate', 'points', 'width', 'roughness'];
const KEYS = {
  '': ['title', 'description', 'notes', '$schema', 'size', 'seed', 'theme', 'continents', 'islands', 'archetype', 'arch', 'land', 'climate',
    'regions', 'mountains', 'lakes', 'rivers', 'places', 'features', 'auto_exclude', 'seas', 'labels', 'names', 'auto_names'],
  continents: [...SHAPE_KEYS, 'name', 'carve'],
  regions: [...SHAPE_KEYS, 'ground', 'cover', 'density', 'override', 'landmass'],
  mountains: [...SHAPE_KEYS, 'kind', 'snowcaps', 'foothills'],
  lakes: [...SHAPE_KEYS, 'name'],
  rivers: ['points', 'width', 'meander'],
  places: ['type', 'name', 'at', 'radius'],
  seas: ['name', 'at', 'size'],
  labels: ['text', 'at', 'style', 'size'],
  climate: ['mountains', 'rivers', 'cold', 'autumn', 'lakes'],
  islands: ['count', 'size', 'area'],
  auto_names: ['lands', 'seas', 'places'],
};
function checkKeys(recipe, warn) {
  const chk = (obj, allowed, where) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const k of Object.keys(obj)) if (!allowed.includes(k)) warn(`${where || 'recipe'}: unknown field "${k}" was ignored (allowed: ${allowed.join(', ')})`);
  };
  chk(recipe, KEYS['']);
  for (const k of ['continents', 'regions', 'mountains', 'lakes', 'rivers', 'places', 'seas', 'labels']) {
    if (recipe[k] != null && !Array.isArray(recipe[k])) { warn(`${k}: should be a list [ ... ]`); continue; }
    (recipe[k] || []).forEach((it, i) => chk(it, KEYS[k], `${k}[${i}]`));
  }
  for (const k of ['climate', 'auto_names']) chk(recipe[k], KEYS[k], k);
  if (recipe.islands && typeof recipe.islands === 'object') chk(recipe.islands, KEYS.islands, 'islands');
}
// coarse landmass labelling (8px cells), shared by the merge check and describeWorld
function coarseLand(world) {
  const W = world.w, H = world.h, cs = 8, cw = Math.ceil(W / cs), ch = Math.ceil(H / cs);
  const land = new Uint8Array(cw * ch), lab = new Int32Array(cw * ch).fill(-1), sizes = [];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) land[y * cw + x] = world.ground[Math.min(H - 1, y * cs + 4) * W + Math.min(W - 1, x * cs + 4)] !== G.WATER ? 1 : 0;
  for (let s = 0; s < cw * ch; s++) {
    if (!land[s] || lab[s] >= 0) continue;
    const q = [s]; lab[s] = sizes.length;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], x = c % cw, y = (c / cw) | 0;
      for (const n of [x > 0 ? c - 1 : -1, x < cw - 1 ? c + 1 : -1, y > 0 ? c - cw : -1, y < ch - 1 ? c + cw : -1]) if (n >= 0 && land[n] && lab[n] < 0) { lab[n] = lab[s]; q.push(n); }
    }
    sizes.push(q.length);
  }
  const at = (x, y) => lab[Math.max(0, Math.min(ch - 1, (y / cs) | 0)) * cw + Math.max(0, Math.min(cw - 1, (x / cs) | 0))];
  return { cs, cw, ch, land, lab, sizes, at };
}
// full-resolution flood fill of the land (or water) body containing (x,y); searches nearby if needed
function floodBody(world, x, y, wantLand) {
  const W = world.w, H = world.h;
  const is = (i) => (world.ground[i] !== G.WATER) === wantLand;
  let start = -1;
  for (let r = 0; r < 40 && start < 0; r += 2) for (let a = 0; a < 6.283 && start < 0; a += r ? 0.4 : 7) {
    const px = Math.round(x + Math.cos(a) * r), py = Math.round(y + Math.sin(a) * r);
    if (world.inb(px, py) && is(py * W + px)) start = py * W + px;
  }
  if (start < 0) return null;
  const m = new Uint8Array(W * H), q = new Int32Array(W * H);
  let h = 0, t = 0; q[t++] = start; m[start] = 1;
  while (h < t) {
    const c = q[h++], cx = c % W;
    if (cx > 0 && !m[c - 1] && is(c - 1)) { m[c - 1] = 1; q[t++] = c - 1; }
    if (cx < W - 1 && !m[c + 1] && is(c + 1)) { m[c + 1] = 1; q[t++] = c + 1; }
    if (c >= W && !m[c - W] && is(c - W)) { m[c - W] = 1; q[t++] = c - W; }
    if (c < W * (H - 1) && !m[c + W] && is(c + W)) { m[c + W] = 1; q[t++] = c + W; }
  }
  return m;
}
function bboxOf(P, pad) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of P) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a - pad, b - pad, c + pad, d + pad];
}
const isTree = (c) => c >= C.FOREST && c <= C.DEADWOOD;
const isPeak = (c) => c === C.MOUNTAIN || c === C.SNOWPEAK || c === C.CRAGS;

function lookup(table, key, what, warn) {
  if (key == null) return undefined;
  const k = String(key).toLowerCase().replace(/[\s_-]/g, '');
  if (k in table) return table[k];
  warn(`${what}: unknown value "${key}" (known: ${Object.keys(table).join(', ')})`);
  return undefined;
}

// ------------------------------------------------------------------
// Build
// ------------------------------------------------------------------
export function buildFromRecipe(recipe) {
  const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
  const warnings = [];
  const warn = (m) => warnings.push(m);
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) throw new Error('Recipe must be a JSON object');
  checkKeys(recipe, warn);

  // ---- size, seed ----
  let [W, H] = SIZES.M;
  if (typeof recipe.size === 'string') {
    if (SIZES[recipe.size.toUpperCase()]) [W, H] = SIZES[recipe.size.toUpperCase()];
    else warn(`size: unknown "${recipe.size}" (use S, M, L, XL or [width, height])`);
  } else if (Array.isArray(recipe.size)) {
    W = Math.max(256, Math.min(4096, recipe.size[0] | 0)); H = Math.max(256, Math.min(4096, recipe.size[1] | 0));
  }
  const seedStr = recipe.seed != null ? String(recipe.seed) : 'recipe:' + JSON.stringify(recipe).slice(0, 4000);
  const seed = typeof recipe.seed === 'number' ? (recipe.seed >>> 0 || 1) : strToSeed(seedStr);
  const cx = new Ctx(W, H, seed, warn);
  const cl = recipe.climate || {};
  const climate = {
    mountains: cl.mountains ?? 0.27, rivers: cl.rivers ?? 1, cold: cl.cold ?? 1,
    autumn: cl.autumn !== false, lakes: cl.lakes ?? 1,
  };

  // ---- 1. landmass ----
  let world;
  const continents = recipe.continents || [];
  const contInfo = [];
  if (continents.length) {
    world = new World(W, H);
    world.seed = seed;
    const land = new Float32Array(W * H).fill(-1e9);
    continents.forEach((sp, k) => {
      const what = `continents[${k}]${sp.name ? ' (' + sp.name + ')' : ''}`;
      if (sp.carve) {
        cx.each(sp, what, sp.roughness ?? 0.45, 0, (i, d) => { land[i] = Math.min(land[i], -d); }, k);
      } else {
        const s = cx.each(sp, what, 0.55, 30, (i, d) => { if (d > land[i]) land[i] = d; }, k);
        if (s) { contInfo.push({ spec: sp, centre: s.centre, k }); if (sp.name) cx.names.set(String(sp.name).toLowerCase(), s.centre); }
      }
    });
    // scattered islands
    const isl = recipe.islands;
    if (isl) {
      const o = typeof isl === 'number' ? { count: isl } : isl;
      const rnd = mulberry32(seed + 5151);
      const area = o.area ? cx.shape(o.area, 'islands.area') : null;
      let made = 0;
      for (let t = 0; t < (o.count || 8) * 40 && made < (o.count || 8); t++) {
        const x = rnd() * W, y = rnd() * H;
        if (area && area.sdf(x, y) < 0) continue;
        if (x < W * 0.04 || y < H * 0.04 || x > W * 0.96 || y > H * 0.96) continue;
        const i = (y | 0) * W + (x | 0);
        const sz = (o.size ?? 0.025) * (0.5 + rnd());
        if (land[i] > -sz * cx.S * 1.2) continue;   // keep clear of other land
        cx.each({ shape: 'ellipse', at: [x / W, y / H], size: [sz, sz * W / H * (0.6 + rnd() * 0.8)], rotate: rnd() * 180, roughness: 0.35 }, 'island', 0.35, 0,
          (j, d) => { if (d > land[j]) land[j] = d; }, 100 + t);
        made++;
      }
    }
    for (let i = 0; i < W * H; i++) world.ground[i] = land[i] > 0 ? G.GRASS : G.WATER;
    autoBiome(world, { seed: seed + 7, arch: 'classic', features: 0, names: false, returnRivers: true, ...climate });
  } else {
    const arch = recipe.archetype || recipe.arch || 'classic';
    if (!ARCHETYPES[arch]) warn(`archetype: unknown "${arch}" (known: ${Object.keys(ARCHETYPES).join(', ')})`);
    world = generateWorld(W, H, { seed, arch: ARCHETYPES[arch] ? arch : 'classic', land: recipe.land, features: 0, names: false, returnRivers: true, ...climate });
  }
  const riverPix = (world.riverPix || []).slice();
  delete world.riverPix;
  cx.world = world;
  {   // named continents that touch become one landmass: say so
    const cl = coarseLand(world), seen = new Map();
    for (const ci of contInfo) {
      if (!ci.spec.name) continue;
      let m = cl.at(ci.centre[0], ci.centre[1]);
      for (let r = 8; m < 0 && r < cx.S * 0.15; r += 8) for (let a = 0; a < 6.283 && m < 0; a += 0.5) m = cl.at(ci.centre[0] + Math.cos(a) * r, ci.centre[1] + Math.sin(a) * r);
      if (m < 0) { warn(`continents (${ci.spec.name}): its centre ended up in water (carved or too thin); its name label may land elsewhere`); continue; }
      if (seen.has(m)) warn(`continents: "${ci.spec.name}" touches "${seen.get(m)}" and they became one landmass; leave a gap (about 0.04) if they should be separate`);
      else seen.set(m, ci.spec.name);
    }
  }

  // ---- 2. terrain edits ----
  (recipe.regions || []).forEach((sp, k) => {
    const what = `regions[${k}]`;
    const g = lookup(GROUND_KEYS, sp.ground, what + '.ground', warn);
    const c = lookup(COVER_KEYS, sp.cover, what + '.cover', warn);
    const dens = Math.max(0, Math.min(1, sp.density ?? 1));
    const apply = (i, d, x, y) => {
      if (world.ground[i] === G.WATER && g !== G.WATER) return;   // regions never make land
      if (g != null) {
        world.ground[i] = g;
        const cv = world.cover[i];
        if (g === G.WATER) world.cover[i] = C.NONE;
        else if (c == null) {   // sensible cover for the new ground
          if ((g === G.SAND || g === G.LAVA) && isTree(cv)) world.cover[i] = C.NONE;
          else if (g === G.WASTE && isTree(cv)) world.cover[i] = C.DEADWOOD;
          else if (g === G.SNOW && (cv === C.FOREST || cv === C.JUNGLE || cv === C.AUTUMN)) world.cover[i] = C.PINE;
          else if (g === G.SNOW && cv === C.MOUNTAIN) world.cover[i] = C.SNOWPEAK;
        }
      }
      if (c != null) {
        // trees and hills grow around mountains, not over them (unless "override": true)
        if ((isTree(c) || c === C.HILLS) && isPeak(world.cover[i]) && !sp.override) return;
        if (dens >= 1 || fbm(x / 16, y / 16, seed + 31 * k, 3) < 0.5 + (dens - 0.5) * 0.42) world.cover[i] = c;
        else if (isTree(c) && isTree(world.cover[i])) world.cover[i] = C.NONE;   // thin existing woods to match
      }
    };
    if (sp.landmass) {   // the whole landmass that contains this point / continent
      const [lx, ly] = cx.pt(sp.landmass, what + '.landmass');
      const m = floodBody(world, lx, ly, true);
      if (!m) { warn(`${what}: no land at "${sp.landmass}"`); return; }
      for (let i = 0; i < W * H; i++) if (m[i]) apply(i, 1, i % W, (i / W) | 0);
    } else cx.each(sp, what, 0.4, 0, apply, 200 + k);
  });

  (recipe.mountains || []).forEach((sp, k) => {
    const what = `mountains[${k}]`;
    const kind = lookup(COVER_KEYS, sp.kind || 'mountain', what + '.kind', warn) ?? C.MOUNTAIN;
    const spec = { ...sp, shape: sp.shape || (sp.points ? 'path' : undefined), width: sp.width ?? 0.06 };
    const hw = (spec.width * cx.S) / 2;
    const foot = sp.foothills === false ? 0 : hw * 0.5;
    cx.each(spec, what, 0.3, foot, (i, d) => {
      if (world.ground[i] === G.WATER) return;
      if (d > 0) {
        world.cover[i] = (sp.snowcaps && d > hw * 0.45) || (world.ground[i] === G.SNOW && kind === C.MOUNTAIN) ? C.SNOWPEAK : kind;
      } else if (foot && !isPeak(world.cover[i])) world.cover[i] = C.HILLS;
    }, 300 + k);
  });

  const lakeInfo = [];
  (recipe.lakes || []).forEach((sp, k) => {
    const s = cx.each({ size: 0.08, ...sp }, `lakes[${k}]`, 0.35, 0, (i) => { world.ground[i] = G.WATER; world.cover[i] = C.NONE; }, 400 + k);
    if (s) { lakeInfo.push({ name: sp.name || null, centre: s.centre }); if (sp.name) cx.names.set(String(sp.name).toLowerCase(), s.centre); }
  });

  const riverReport = [];
  (recipe.rivers || []).forEach((sp, k) => {
    const what = `rivers[${k}]`;
    const P = cx.pts(sp.points, what);
    if (P.length < 2) { warn(`${what}: needs at least 2 points (source first, mouth last)`); return; }
    const pix = drawRiver(world, P, sp, seed + 500 + k);
    if (!pix.reached) warn(`${what}: does not reach the sea or a lake; it ends on dry land`);
    riverPix.push(pix.pts);
    const e = pix.pts[pix.pts.length - 1];
    riverReport.push({ river: k, reaches_water: pix.reached, mouth: e ? [+(e[0] / W).toFixed(3), +(e[1] / H).toFixed(3)] : null });
  });

  // ---- 3. places the recipe asks for ----
  const fixed = new Map();
  const placeReport = [];
  const requested = new Map();   // object id -> asked-for position
  const placedNow = world.objects;   // empty at this point
  (recipe.places || []).forEach((p, k) => {
    const what = `places[${k}]${p.name ? ' (' + p.name + ')' : ''}`;
    const type = String(p.type || 'town').toLowerCase();
    if (!SPRITES[type]) { warn(`${what}: unknown type "${p.type}"`); return; }
    const want = cx.pt(p.at ?? 'center', what);
    const spot = findSpot(world, type, want, placedNow, cx.S * (p.radius ?? 0.08));
    if (!spot) { warn(`${what}: no room for a ${type} near ${fmt(want, W, H)}`); placeReport.push({ type, name: p.name ?? null, placed: false }); return; }
    if (!SPRITE_META[type].water && type !== 'cave') clearAround(world, type, spot[0], spot[1], seed);
    const o = world.addObject(type, spot[0], spot[1]);
    requested.set(o.id, [want[0] / W, want[1] / H]);
    if (p.name) { fixed.set(o.id, String(p.name)); cx.names.set(String(p.name).toLowerCase(), [o.x, o.y]); }
    else if (p.name === false || p.name === null) fixed.set(o.id, null);
    const moved = Math.hypot(spot[0] - want[0], spot[1] - want[1]) / cx.S;
    if (moved > 0.03) warn(`${what}: moved ${(moved * 100).toFixed(0)}% of the map from where it was asked for, to find room`);
    placeReport.push({ type, name: p.name ?? null, placed: true, at: [+(o.x / W).toFixed(3), +(o.y / H).toFixed(3)] });
  });

  // ---- 4. fill in the rest ----
  const dens = recipe.features ?? 1;
  if (dens > 0) {
    const firstAuto = world.nextId;
    populate(world, { seed: seed + 13, features: dens, riverPix, ...climate });
    // don't let the generator add rivals to one-of-a-kind places the recipe asked for
    const ONE_OFF = ['kaiserburg', 'pyramid', 'volcano', 'portal', 'airship'];
    const asked = new Set(placeReport.filter(p => p.placed).map(p => p.type));
    const excl = new Set([...ONE_OFF.filter(t => asked.has(t)), ...(recipe.auto_exclude || []).map(t => String(t).toLowerCase())]);
    for (const t of excl) if (!SPRITES[t]) warn(`auto_exclude: unknown type "${t}"`);
    if (excl.size) world.objects = world.objects.filter(o => {
      if (o.id < firstAuto || !excl.has(o.type)) return true;
      if (o.type === 'kaiserburg' && !excl.has('castle')) { o.type = 'castle'; return true; }   // still a castle, just not the capital
      return false;
    });
  }

  // ---- 5. names ----
  const an = recipe.auto_names ?? {};
  const autoNames = recipe.names !== false;
  if (autoNames || fixed.size || recipe.labels || continents.some(c => c.name) || recipe.seas || lakeInfo.some(l => l.name)) {
    if (an.places === false || !autoNames) for (const o of world.objects) if (!fixed.has(o.id)) fixed.set(o.id, null);
    const pre = [];
    // candidate label centres spiralling out from (x0,y0); with land = true/false the whole
    // label footprint must sit on land / open water
    const spiral = (x0, y0, land, text, size, rMax = 200) => {
      const out = [];
      const ok = (x, y) => {
        if (land == null) return true;
        const b = labelBounds({ text, x, y, size });
        let hit = 0, n = 0;
        for (let sy = 0; sy <= 2; sy++) for (let sx = 0; sx <= 4; sx++) {
          const px = Math.round(b.x0 + (b.x1 - b.x0) * sx / 4), py = Math.round(b.y0 + (b.y1 - b.y0) * sy / 2);
          n++; if (world.inb(px, py) && (world.ground[py * W + px] !== G.WATER) === land) hit++;
        }
        return land ? hit >= n - 2 : hit === n;
      };
      for (let r = 0; r < rMax; r += 6) for (let a = 0; a < 6.283; a += r ? 0.5 : 7) {
        const x = Math.round(x0 + Math.cos(a) * r), y = Math.round(y0 + Math.sin(a) * r * 0.7);
        if (x >= 0 && y >= 0 && x < W && y < H && ok(x, y)) out.push([x, y]);
      }
      return out;
    };
    for (const ci of contInfo) if (ci.spec.name) {
      const text = String(ci.spec.name).toUpperCase();
      pre.push({ text, size: 2, style: 'gold', cands: [...spiral(ci.centre[0], ci.centre[1], true, text, 2), ...spiral(ci.centre[0], ci.centre[1], true, text, 1)] });
      cx.names.set(String(ci.spec.name).toLowerCase(), ci.centre);
    }
    for (const l of lakeInfo) if (l.name) {
      const text = String(l.name).toUpperCase();
      pre.push({ text, size: 1, style: 'sea', cands: spiral(l.centre[0], l.centre[1], false, text, 1, 120) });
    }
    for (const [k, s] of (recipe.seas || []).entries()) {
      if (!s.name) continue;
      const [x, y] = cx.pt(s.at ?? 'center', `seas[${k}]`);
      const text = String(s.name).toUpperCase(), size = s.size === 2 ? 2 : 1;
      pre.push({ text, size, style: 'sea', cands: spiral(x, y, false, text, size, 320) });
    }
    for (const [k, l] of (recipe.labels || []).entries()) {
      if (!l.text) continue;
      const [x, y] = cx.pt(l.at ?? 'center', `labels[${k}]`);
      const style = LABEL_STYLES[l.style] ? l.style : 'white';
      pre.push({ text: String(l.text), size: l.size === 2 ? 2 : 1, style, cands: spiral(x, y, null, '', 1, 60) });
    }
    nameWorld(world, seed + 3, {
      fixed, pre,
      lands: autoNames && an.lands !== false && !continents.some(c => c.name),
      seas: autoNames && an.seas !== false && !(recipe.seas || []).some(s => s.name),
    });
    const got = new Set(world.labels.map(l => l.text));
    for (const p of pre) if (!got.has(p.text)) warn(`label "${p.text}" could not be placed without overlapping something`);
    for (const [id, name] of fixed) if (name && !got.has(name)) warn(`the name "${name}" could not be placed next to its ${world.objects.find(o => o.id === id)?.type}`);
  }

  world.meta.recipe = recipe;
  world.meta.requested = requested;
  world.meta.seedText = recipe.seed != null ? String(recipe.seed) : null;
  world.meta.lakes = lakeInfo;
  world.meta.genMs = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
  return { world, theme: recipe.theme || 'classic', warnings, places: placeReport, rivers: riverReport };
}

const fmt = ([x, y], W, H) => `[${(x / W).toFixed(2)}, ${(y / H).toFixed(2)}]`;

function fitsAt(world, type, px, py, others) {
  const s = SPRITES[type], W = world.w, H = world.h, water = !!SPRITE_META[type].water;
  const x0 = px - s.ax, y0 = py - s.ay;
  if (x0 < 2 || y0 < 2 || x0 + s.w >= W - 2 || y0 + s.h >= H - 2) return -1;
  let peaks = 0, shore = 0;
  for (let y = y0 - 1; y <= y0 + s.h; y++) for (let x = x0 - 1; x <= x0 + s.w; x++) {
    const i = y * W + x, wtr = world.ground[i] === G.WATER;
    if (water ? !wtr : wtr) return -1;
    if (isPeak(world.cover[i])) peaks++;
  }
  if (water) {   // docks and bridges want land close by
    for (let x = x0 - 3; x <= x0 + s.w + 2; x++) for (const y of [y0 - 3, y0 + s.h + 2]) if (world.inb(x, y) && world.ground[y * W + x] !== G.WATER) shore++;
    for (let y = y0 - 3; y <= y0 + s.h + 2; y++) for (const x of [x0 - 3, x0 + s.w + 2]) if (world.inb(x, y) && world.ground[y * W + x] !== G.WATER) shore++;
  }
  for (const o of others) {
    const ps = SPRITES[o.type];
    if (Math.abs(o.x - px) < (ps.w + s.w) / 2 + 3 && Math.abs(o.y - py) < (ps.h + s.h) / 2 + 3) return -1;
  }
  return { peaks, shore };
}
// nearest spot where the sprite fits; prefers open ground (and a shore for docks)
function findSpot(world, type, [wx, wy], others, rMax) {
  const shoreType = type === 'port' || type.startsWith('bridge');
  const mountainOk = type === 'cave' || type === 'volcano' || type === 'hillburg' || type === 'tower';
  let fallback = null;
  for (let r = 0; r <= rMax; r += 2) {
    const n = r ? Math.max(8, Math.round(r * 1.5)) : 1;
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2;
      const px = Math.round(wx + Math.cos(a) * r), py = Math.round(wy + Math.sin(a) * r);
      const f = fitsAt(world, type, px, py, others);
      if (f === -1) continue;
      const good = (mountainOk || f.peaks === 0) && (!shoreType || f.shore > 0);
      if (good) return [px, py];
      if (!fallback && (!shoreType || f.shore > 0)) fallback = [px, py];
    }
    if (fallback && r > rMax * 0.5) return fallback;
  }
  return fallback;
}
function clearAround(world, type, px, py, seed) {
  const s = SPRITES[type], W = world.w, H = world.h;
  const rx = s.w / 2 + 3, ry = s.h / 2 + 3, cy = py - s.h / 2 + 1;
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) for (let x = Math.floor(px - rx - 1); x <= Math.ceil(px + rx + 1); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const q = ((x - px) / rx) ** 2 + ((y - cy) / ry) ** 2 + (hash2(x, y, seed + 90) - 0.5) * 0.35;
    if (q <= 1) world.cover[y * W + x] = C.NONE;
  }
}

// A meandering river from P[0] (source) through the points to the mouth; keeps going along its
// last heading until it meets water, so the mouth need not be exact.
function drawRiver(world, P, sp, seed) {
  const W = world.w, H = world.h;
  const wasWater = (x, y) => world.inb(x, y) && world.ground[y * W + x] === G.WATER && !mine.has(y * W + x);
  const mine = new Set();
  const meander = Math.max(0, Math.min(1.5, sp.meander ?? 0.6));
  // resample with perpendicular wobble
  let pts = [];
  for (let i = 0; i < P.length - 1; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[i + 1];
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(L / 10));
    const nx = -(y1 - y0) / (L || 1), ny = (x1 - x0) / (L || 1);
    for (let s = 0; s < n; s++) {
      const t = s / n, w = (vnoise((i * 100 + s) / 3.1, 0.5, seed) - 0.5) * 2 * meander * 10 * (i === 0 && s === 0 ? 0 : 1);
      pts.push([x0 + (x1 - x0) * t + nx * w, y0 + (y1 - y0) * t + ny * w]);
    }
  }
  pts.push(P[P.length - 1].slice());
  // extend to water
  let reached = false;
  const [ax, ay] = P[P.length - 2], [bx, by] = P[P.length - 1];
  const L = Math.hypot(bx - ax, by - ay) || 1, dx = (bx - ax) / L, dy = (by - ay) / L;
  for (let s = 0; s < Math.min(W, H) * 0.2; s += 2) {
    const x = Math.round(bx + dx * s), y = Math.round(by + dy * s);
    if (!world.inb(x, y)) break;
    if (world.ground[y * W + x] === G.WATER) { reached = true; if (s) pts.push([x, y]); break; }
  }
  for (let it = 0; it < 3; it++) {   // chaikin smoothing
    const o = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]; o.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25], [x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]); }
    o.push(pts[pts.length - 1]); pts = o;
  }
  const wMax = Math.max(1, Math.min(4, sp.width ?? 2.2));
  const out = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const wdt = 1 + (wMax - 1) * Math.min(1, k / (pts.length * 0.6));
    const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let s = 0; s < steps; s++) {
      const px = x0 + (x1 - x0) * s / steps, py = y0 + (y1 - y0) * s / steps, rr = Math.ceil(wdt);
      if (!reached && wasWater(Math.round(px), Math.round(py))) reached = true;
      for (let oy = -rr; oy <= rr; oy++) for (let ox = -rr; ox <= rr; ox++) {
        if (ox * ox + oy * oy > wdt * wdt + 0.3) continue;
        const xx = Math.round(px + ox), yy = Math.round(py + oy);
        if (!world.inb(xx, yy)) continue;
        const i = yy * W + xx;
        if (world.ground[i] !== G.WATER) mine.add(i);
        world.ground[i] = G.WATER; world.cover[i] = C.NONE;
      }
      const vr = rr + 4;   // a valley: no peaks right on the banks
      for (let oy = -vr; oy <= vr; oy++) for (let ox = -vr; ox <= vr; ox++) {
        const xx = Math.round(px + ox), yy = Math.round(py + oy);
        if (world.inb(xx, yy) && isPeak(world.cover[yy * W + xx])) world.cover[yy * W + xx] = C.HILLS;
      }
    }
    out.push([x0, y0, wdt]);
  }
  return { pts: out, reached };
}

// ------------------------------------------------------------------
// Describe: a compact text/JSON summary an LLM can check a map against
// ------------------------------------------------------------------
export function describeWorld(world) {
  const W = world.w, H = world.h, N = W * H;
  const gc = new Array(8).fill(0), cc = new Array(10).fill(0);
  let landN = 0;
  for (let i = 0; i < N; i++) { const g = world.ground[i]; gc[g]++; if (g !== G.WATER) { landN++; cc[world.cover[i]]++; } }
  const pct = (n, d) => +(100 * n / (d || 1)).toFixed(1);
  const ground = {}, cover = {};
  for (const g of GROUND_INFO) if (g.id !== G.WATER && gc[g.id]) ground[g.key] = pct(gc[g.id], landN);
  for (const c of COVER_INFO) if (c.id !== C.NONE && cc[c.id]) cover[c.key] = pct(cc[c.id], landN);
  // landmasses on a coarse grid
  const CL = coarseLand(world), { cs, cw, ch, lab } = CL;
  const masses = CL.sizes.map(n => ({ cells: n, sx: 0, sy: 0, x0: cw, y0: ch, x1: 0, y1: 0 }));
  for (let c = 0; c < cw * ch; c++) {
    const m = lab[c]; if (m < 0) continue;
    const x = c % cw, y = (c / cw) | 0, M = masses[m];
    M.sx += x; M.sy += y; M.x0 = Math.min(M.x0, x); M.y0 = Math.min(M.y0, y); M.x1 = Math.max(M.x1, x); M.y1 = Math.max(M.y1, y);
  }
  for (const M of masses) { M.cx = (M.sx / M.cells + 0.5) / cw; M.cy = (M.sy / M.cells + 0.5) / ch; M.bbox = [M.x0 / cw, M.y0 / ch, (M.x1 + 1) / cw, (M.y1 + 1) / ch].map(v => +v.toFixed(2)); }
  const totalCells = cw * ch;
  const big = masses.filter(m => m.cells / totalCells > 0.004).sort((a, b) => b.cells - a.cells);
  const massAt = CL.at;
  const massName = new Map();   // a big gold label names the landmass most of it sits on
  for (const l of world.labels) if (l.style === 'gold' && l.obj == null) {
    const b = labelBounds(l), votes = new Map();
    for (let sy = 0; sy <= 2; sy++) for (let sx = 0; sx <= 6; sx++) { const m = massAt(b.x0 + (b.x1 - b.x0) * sx / 6, b.y0 + (b.y1 - b.y0) * sy / 2); if (m >= 0) votes.set(m, (votes.get(m) || 0) + 1); }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (best && !massName.has(best[0])) massName.set(best[0], l.text);
  }
  const landmasses = big.map(m => ({
    name: massName.get(masses.indexOf(m)) || null,
    share_of_land: pct(m.cells, masses.reduce((a, b) => a + b.cells, 0)),
    centre: [+m.cx.toFixed(2), +m.cy.toFixed(2)], where: compass(m.cx, m.cy), bbox: m.bbox,
  }));
  const smallIslands = masses.length - big.length;
  const labelOf = new Map(world.labels.filter(l => l.obj != null).map(l => [l.obj, l.text]));
  const massOf = (o) => {
    const s = SPRITES[o.type], votes = new Map();   // the landmass under most of the sprite
    for (let dy = 0; dy < 3; dy++) for (let dx = -1; dx <= 1; dx++) { const m = massAt(o.x + dx * s.w / 3, o.y - 1 - dy * s.h / 3); if (m >= 0) votes.set(m, (votes.get(m) || 0) + 1); }
    const m = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
    const b = big.indexOf(masses[m]);
    return b >= 0 ? (landmasses[b].name || 'landmass #' + (b + 1)) : m >= 0 ? 'small island' : null;
  };
  const info = (o) => ({
    type: o.type, name: labelOf.get(o.id) || null, at: [+(o.x / W).toFixed(3), +(o.y / H).toFixed(3)], where: compass(o.x / W, o.y / H),
    on: GROUND_INFO[world.ground[Math.max(0, o.y - 2) * W + o.x]]?.key, landmass: massOf(o),
  });
  const req = world.meta.requested || new Map();
  const requested = world.objects.filter(o => req.has(o.id)).map(o => {
    const r = info(o), a = req.get(o.id);
    r.asked = [+a[0].toFixed(3), +a[1].toFixed(3)];
    r.moved = +(Math.hypot((a[0] - o.x / W) * W, (a[1] - o.y / H) * H) / Math.min(W, H)).toFixed(3);
    return r;
  });
  const autoObjs = world.objects.filter(o => !req.has(o.id));
  const counts = {};
  for (const o of autoObjs) counts[o.type] = (counts[o.type] || 0) + 1;
  const autoNamed = autoObjs.filter(o => labelOf.has(o.id)).map(info);
  const freeLabels = world.labels.filter(l => l.obj == null).map(l => ({ text: l.text, style: l.style, size: l.size, at: [+(l.x / W).toFixed(3), +(l.y / H).toFixed(3)] }));
  const lakes = (world.meta.lakes || []).map(l => ({ name: l.name, centre: [+(l.centre[0] / W).toFixed(3), +(l.centre[1] / H).toFixed(3)] }));
  return {
    size: [W, H], seed: world.meta.seedText ?? world.seed,
    land_share: pct(landN, N), landmasses, small_islands: smallIslands,
    ground_share_of_land: ground, cover_share_of_land: cover,
    ...(lakes.length ? { lakes } : {}),
    ...(req.size ? { requested_places: requested } : {}),
    auto_places: { counts, named: autoNamed },
    labels: freeLabels,
  };
}

// Vocabulary, for tools and docs
export function vocabulary() {
  return {
    sizes: SIZES,
    archetypes: Object.keys(ARCHETYPES),
    ground: GROUND_INFO.map(g => g.key),
    cover: COVER_INFO.map(c => c.key),
    places: Object.entries(SPRITE_META).map(([k, m]) => ({ type: k, name: m.name, group: m.cat, on: m.water ? 'water' : 'land' })),
    label_styles: Object.keys(LABEL_STYLES),
    positions: Object.keys(COMPASS),
  };
}
export { labelBounds, spriteBounds };
