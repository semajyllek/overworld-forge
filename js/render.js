// Pure renderer: class layers -> packed RGBA (Uint32, little-endian ABGR).
// Everything is a function of class + neighbourhood, so any pixel edit "heals"
// the art around it automatically. Renders arbitrary dirty rectangles.
import { G, C } from './palette.js';
import { hash2, hash2i, vnoise, BAYER4 } from './rng.js';
import { SPRITES, spriteBounds } from './sprites.js';
import { labelBounds, drawLabel } from './labels.js';

const MARGIN = 26;           // influence radius of neighbourhood effects
const DU = 10;               // chamfer unit (orthogonal step)
const DD = 14;               // diagonal step
const DCAP = 60000;

// Reusable scratch buffers
let scratchN = 0, L = null, D1 = null, D2 = null, D3 = null;
function ensure(n) {
  if (n <= scratchN) return;
  scratchN = n;
  L = new Uint8Array(n); D1 = new Uint16Array(n); D2 = new Uint16Array(n); D3 = new Uint16Array(n);
}

// Distance (in DU units) from each pixel to the nearest label boundary.
// Boundary pixels (4-neighbour with different label) get DU.
function boundaryDist(lab, D, w, h) {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x, v = lab[i];
      if ((x > 0 && lab[i - 1] !== v) || (x < w - 1 && lab[i + 1] !== v) ||
          (y > 0 && lab[i - w] !== v) || (y < h - 1 && lab[i + w] !== v)) D[i] = DU;
      else D[i] = DCAP;
    }
  }
  // forward
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x; let d = D[i];
      if (x > 0 && D[i - 1] + DU < d) d = D[i - 1] + DU;
      if (y > 0) {
        if (D[i - w] + DU < d) d = D[i - w] + DU;
        if (x > 0 && D[i - w - 1] + DD < d) d = D[i - w - 1] + DD;
        if (x < w - 1 && D[i - w + 1] + DD < d) d = D[i - w + 1] + DD;
      }
      D[i] = d;
    }
  }
  // backward
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const i = row + x; let d = D[i];
      if (x < w - 1 && D[i + 1] + DU < d) d = D[i + 1] + DU;
      if (y < h - 1) {
        if (D[i + w] + DU < d) d = D[i + w] + DU;
        if (x < w - 1 && D[i + w + 1] + DD < d) d = D[i + w + 1] + DD;
        if (x > 0 && D[i + w - 1] + DD < d) d = D[i + w - 1] + DD;
      }
      D[i] = d;
    }
  }
}

const darkCache = new Map();
export function darken(c, f = 0.68) {
  const key = c * 128 + Math.round(f * 100);
  let v = darkCache.get(key);
  if (v === undefined) {
    const r = (c & 255) * f, g = ((c >> 8) & 255) * f, b = ((c >> 16) & 255) * f;
    v = (255 << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
    darkCache.set(key, v);
  }
  return v;
}

function isForest(c) { return c >= C.FOREST && c <= C.DEADWOOD; }
function isPeak(c) { return c >= C.MOUNTAIN && c <= C.CRAGS; }

// Lattice parameters
const FSX = 7, FSY = 5;     // forest crowns
const MSX = 10, MSY = 6;    // mountain peaks
const HSX = 9, HSY = 6;     // hills

export function renderRect(world, pal, out, x0, y0, x1, y1, opts = {}) {
  const W = world.w, H = world.h;
  x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0);
  x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
  if (x1 <= x0 || y1 <= y0) return;
  const cliffs = opts.cliffs !== false;
  const seed = 1234;

  const wx0 = Math.max(0, x0 - MARGIN), wy0 = Math.max(0, y0 - MARGIN);
  const wx1 = Math.min(W, x1 + MARGIN), wy1 = Math.min(H, y1 + MARGIN);
  const ww = wx1 - wx0, wh = wy1 - wy0;
  ensure(ww * wh);
  const ground = world.ground, cover = world.cover;

  // --- neighbourhood fields over the window ---
  for (let y = 0; y < wh; y++) { const s = (wy0 + y) * W + wx0, r = y * ww; for (let x = 0; x < ww; x++) L[r + x] = ground[s + x] === 0 ? 0 : 1; }
  boundaryDist(L, D1, ww, wh);
  for (let y = 0; y < wh; y++) { const s = (wy0 + y) * W + wx0, r = y * ww; for (let x = 0; x < ww; x++) L[r + x] = ground[s + x]; }
  boundaryDist(L, D2, ww, wh);
  for (let y = 0; y < wh; y++) { const s = (wy0 + y) * W + wx0, r = y * ww; for (let x = 0; x < ww; x++) L[r + x] = cover[s + x]; }
  boundaryDist(L, D3, ww, wh);

  const wat = pal.water;
  const coverAt = (x, y) => {
    if (x < 0) x = 0; else if (x >= W) x = W - 1;
    if (y < 0) y = 0; else if (y >= H) y = H - 1;
    return cover[y * W + x];
  };
  const depthAt = (x, y) => { // interior depth of cover at a lattice centre (px)
    const lx = x - wx0, ly = y - wy0;
    if (lx < 0 || ly < 0 || lx >= ww || ly >= wh) return 4;
    return D3[ly * ww + lx] / DU;
  };

  for (let y = y0; y < y1; y++) {
    const ly = y - wy0;
    for (let x = x0; x < x1; x++) {
      const i = y * W + x, li = ly * ww + (x - wx0);
      const g = ground[i];
      const bay = BAYER4[((y & 3) << 2) | (x & 3)];
      let col;

      // ---------------- WATER ----------------
      if (g === G.WATER) {
        const d = D1[li] / DU;
        if (d <= 1.0) col = wat.foam;
        else if (d <= 2.0) col = wat.light;
        else if (d < 3.2) col = (d - 2.0) / 1.2 < bay ? wat.light : wat.mid;
        else {
          const shelfW = 5 + 7 * vnoise(x / 26, y / 26, seed + 5);
          if (d < shelfW - 1.5) col = wat.mid;
          else if (d < shelfW + 1.5) col = (d - (shelfW - 1.5)) / 3 < bay ? wat.mid : wat.shelf;
          else if (d < shelfW + 7) col = (d - (shelfW + 1.5)) / 5.5 < bay ? wat.shelf : wat.deep;
          else {
            // mottled deep with ordered dither
            const m = vnoise(x / 34, y / 30, seed + 9) * 0.7 + vnoise(x / 11, y / 9, seed + 3) * 0.3;
            col = (m - 0.55) * 4 > bay ? wat.deep2 : wat.deep;
            // wave glints: short horizontal dashes on a jittered lattice
            const cx = Math.floor(x / 14), cy = Math.floor(y / 9);
            const hh = hash2i(cx, cy, seed + 77);
            if ((hh & 3) === 0) {
              const gx = cx * 14 + ((hh >>> 4) % 10), gy = cy * 9 + ((hh >>> 9) % 7);
              if (y === gy && x >= gx && x < gx + 3) col = wat.glint;
              else if (y === gy + 1 && (x === gx - 1 || x === gx + 3)) col = wat.glint;
            }
          }
        }
      } else {
        // ---------------- LAND GROUND ----------------
        const r = pal.groundRamp[g];
        const dW = D1[li] / DU;
        let cliffK = 0;
        if (cliffs && g !== G.LAVA && dW <= 4) {
          for (let k = 1; k <= 3; k++) if (y + k < H && ground[i + k * W] === G.WATER) { cliffK = k; break; }
          if (cliffK && y > 0 && ground[i - W] === G.WATER) cliffK = 0; // 1px slivers stay flat
        }
        if (cliffK) {
          const cl = pal.grass.cliff, cl2 = pal.grass.cliff2;
          col = cliffK === 1 ? cl2 : cl;
          if (cliffK === 3) col = r.rim2;
          else if (((x * 5 + (hash2i(x, 0, 9) & 7)) % 7) === 0) col = cl2;
        } else if (dW <= 1.0) col = r.rim1;
        else if (dW <= 2.0) col = r.rim2;
        else if (dW < 3.0 && (dW - 2.0) > bay) col = r.rim2;
        else {
          const d2 = D2[li] / DU;
          if (g !== G.GRASS && d2 <= 1.0) col = r.rim1;
          else if (g !== G.GRASS && d2 <= 2.0 && (g !== G.MEADOW || bay > 0.4)) col = r.rim2;
          else col = groundTexture(g, r, x, y, bay, seed, pal);
        }
      }

      // ---------------- COVER (forests, mountains, hills) ----------------
      const cv = cover[i];
      if (cv !== 0 || D3[li] <= 20 * DU) {
        const res = coverPixel(x, y, cv, coverAt, depthAt, pal, seed, g);
        if (res) col = res;
        else if (res === 0 && shadowFlag) col = darken(col, 0.62);
      }
      out[i] = col;
    }
  }

  // ---------------- OBJECTS ----------------
  const objs = world.objects.filter(o => {
    const b = spriteBounds(o);
    return b.x1 > x0 && b.x0 < x1 && b.y1 > y0 && b.y0 < y1;
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const o of objs) blitSprite(o, out, W, x0, y0, x1, y1);

  // ---------------- PIXEL PAINT OVERRIDES ----------------
  const paint = world.paint;
  for (let y = y0; y < y1; y++) {
    let i = y * W + x0;
    for (let x = x0; x < x1; x++, i++) if (paint[i]) out[i] = paint[i];
  }

  // ---------------- LABELS ----------------
  if (opts.labels !== false && world.labels) {
    for (const l of world.labels) {
      const b = labelBounds(l);
      if (b.x1 > x0 && b.x0 < x1 && b.y1 > y0 && b.y0 < y1) drawLabel(out, W, l, x0, y0, x1, y1);
    }
  }
}

function blitSprite(o, out, W, x0, y0, x1, y1) {
  const s = SPRITES[o.type];
  if (!s) return;
  const ox = o.x - s.ax, oy = o.y - s.ay;
  // drop shadow (down-right), then sprite
  for (let sy = 0; sy < s.h; sy++) for (let sx = 0; sx < s.w; sx++) {
    if (!s.px[sy * s.w + sx]) continue;
    const tx = ox + sx + 1, ty = oy + sy + 1;
    if (tx < x0 || ty < y0 || tx >= x1 || ty >= y1) continue;
    if (sx + 1 < s.w && sy + 1 < s.h && s.px[(sy + 1) * s.w + sx + 1]) continue;
    out[ty * W + tx] = darken(out[ty * W + tx], 0.55);
  }
  for (let sy = 0; sy < s.h; sy++) for (let sx = 0; sx < s.w; sx++) {
    const c = s.px[sy * s.w + sx];
    if (!c) continue;
    const tx = ox + sx, ty = oy + sy;
    if (tx < x0 || ty < y0 || tx >= x1 || ty >= y1) continue;
    out[ty * W + tx] = c;
  }
}

function groundTexture(g, r, x, y, bay, seed, pal) {
  switch (g) {
    case G.GRASS: {
      const n = vnoise(x / 18, y / 14, seed + 21);
      let col = (n - 0.42) * 3 > bay ? r.alt : r.base;
      // tufts: tiny 2px "v" marks on a jittered lattice
      const cx = Math.floor(x / 6), cy = Math.floor(y / 5);
      const h = hash2i(cx, cy, seed + 31);
      if ((h & 3) < 2) {
        const tx = cx * 6 + ((h >>> 3) % 5), ty = cy * 5 + ((h >>> 7) % 4);
        if (y === ty && (x === tx || x === tx + 2)) col = r.speck;
        else if (y === ty + 1 && x === tx + 1) col = r.dark;
      }
      return col;
    }
    case G.MEADOW: {
      const n = vnoise(x / 14, y / 12, seed + 22);
      let col = (n - 0.5) * 3 > bay ? r.alt : r.base;
      const h = hash2i(x >> 2, y >> 2, seed + 32);
      if ((h & 15) === 0 && (x & 3) === ((h >>> 4) & 3) && (y & 3) === ((h >>> 6) & 3)) col = r.speck;
      else if ((h & 15) === 1 && (x & 3) === ((h >>> 4) & 3) && (y & 3) === ((h >>> 6) & 3)) col = r.dark;
      return col;
    }
    case G.SAND: {
      let col = r.base;
      // dune ripples: wavy short dashes
      const wy = y + Math.round(2 * Math.sin(x * 0.21 + vnoise(x / 30, y / 30, seed) * 6));
      if (wy % 6 === 0) {
        const seg = hash2i(x >> 3, wy, seed + 41);
        if ((seg & 3) !== 0) col = (seg & 4) ? r.dark : r.rim2;
      } else if (wy % 6 === 1) {
        const seg = hash2i(x >> 3, wy - 1, seed + 41);
        if ((seg & 3) !== 0 && (seg & 4)) col = r.speck;
      }
      if (hash2(x, y, seed + 43) < 0.02) col = r.alt;
      return col;
    }
    case G.SNOW: {
      const n = vnoise(x / 20, y / 16, seed + 24);
      let col = (n - 0.5) * 3 > bay ? r.alt : r.base;
      const hv = hash2(x, y, seed + 44);
      if (hv < 0.025) col = r.speck;
      return col;
    }
    case G.SWAMP: {
      const n = vnoise(x / 9, y / 7, seed + 25) * 0.7 + vnoise(x / 4, y / 4, seed + 26) * 0.3;
      if (n > 0.66) return n > 0.74 && ((x + y) & 3) === 0 ? r.poolhi : r.pool;
      if (n > 0.62) return r.dark;
      let col = (n - 0.4) * 3 > bay ? r.alt : r.base;
      const hv = hash2(x, y, seed + 45);
      if (hv < 0.04) col = r.speck;
      return col;
    }
    case G.WASTE: {
      const n = vnoise(x / 16, y / 13, seed + 27);
      let col = (n - 0.5) * 3 > bay ? r.alt : r.base;
      // cracks: cell edges of a jittered grid
      const fx = x + 3 * vnoise(x / 7, y / 7, seed + 28), fy = y + 3 * vnoise(x / 7 + 9, y / 7, seed + 29);
      if ((Math.floor(fx) % 11 === 0 && hash2(Math.floor(fx / 11), Math.floor(fy / 5), seed) < 0.5) ||
          (Math.floor(fy) % 9 === 0 && hash2(Math.floor(fx / 6), Math.floor(fy / 9), seed + 1) < 0.5)) col = r.dark;
      else if (hash2(x, y, seed + 46) < 0.03) col = r.speck;
      return col;
    }
    case G.LAVA: {
      const n = vnoise(x / 8, y / 6, seed + 30) * 0.6 + vnoise(x / 3, y / 3, seed + 31) * 0.4;
      if (n < 0.35) return r.dark;
      if (n < 0.42) return bay > 0.5 ? r.dark : r.base;
      if (n > 0.72) return r.speck;
      if (n > 0.6) return r.alt;
      return r.base;
    }
  }
  return r.base;
}

// Cover renderer. Returns colour, or 0 meaning "nothing drawn" (shadowFlag may be set).
let shadowFlag = false;
function coverPixel(x, y, cv, coverAt, depthAt, pal, seed, g) {
  shadowFlag = false;
  let bestBase = -1e9, bestCol = 0;

  // ---- trees ----
  {
    const j0 = Math.floor((y - 7) / FSY), j1 = Math.floor((y + 7) / FSY);
    for (let j = j0; j <= j1; j++) {
      const off = (j & 1) ? FSX / 2 : 0;
      const i0 = Math.floor((x - 6 - off) / FSX), i1 = Math.floor((x + 6 - off) / FSX);
      for (let ii = i0; ii <= i1; ii++) {
        const h = hash2i(ii, j, seed + 101);
        const cx = Math.round(ii * FSX + off + ((h & 3) - 1.5) * 0.7);
        const cy = j * FSY + (((h >>> 2) & 3) - 1);
        const t = coverAt(cx, cy);
        if (!isForest(t)) continue;
        const dx = x - cx, dy = y - cy;
        if (t === C.PINE) {
          // conifer: tiered triangle, apex 7 above centre
          const th = 9, ay = cy - 6;
          const yy = y - ay;
          const base = cy + 3;
          if (yy >= 0 && yy <= th) {
            const tier = yy % 4, step = Math.floor(yy / 4);
            const hw = 0.6 + tier * 0.75 + step * 0.9;
            if (Math.abs(dx) <= hw && base > bestBase) {
              const p = pal.pine;
              let c;
              if (Math.abs(dx) > hw - 1 || tier === 3) c = p.out;
              else if (dx < 0) c = (tier === 0 && dx === -1) ? p.hi2 : p.hi;
              else c = p.base;
              if (dx === 0 && yy < 1) c = p.hi;
              bestBase = base; bestCol = c;
            }
          } else if (yy > th && yy <= th + 1 && dx === 0 && base > bestBase) {
            bestBase = base - 0.5; bestCol = pal.pine.trunk;
          }
          continue;
        }
        const rr = 4.2 + ((h >>> 5) & 3) * 0.25;
        const q = dx * dx + dy * dy * 1.15;
        const base = cy + rr;
        if (q <= rr * rr) {
          if (base > bestBase) {
            const p = t === C.JUNGLE ? pal.jungle : t === C.AUTUMN ? pal.autumn : t === C.DEADWOOD ? pal.deadwood : pal.forest;
            let c0 = p.shade, c1 = p.base, c2 = p.hi, c3 = p.hi2;
            if (t === C.AUTUMN) {
              const v = (h >>> 9) % 3;
              if (v === 1) { c0 = p.shade; c1 = p.alt1; c2 = p.base; c3 = p.hi; }
              else if (v === 2) { c0 = p.base; c1 = p.hi; c2 = p.alt2; c3 = p.hi2; }
            }
            const dist = Math.sqrt(q) / rr;
            const l = -(dx * 0.62 + dy * 0.78) / rr;
            let c;
            if (dist > 0.8) c = dy > -1 ? p.out : c0;
            else if (l > 0.5 && dist < 0.62) c = c3;
            else if (l > 0.1) c = c2;
            else if (l > -0.4) c = c1;
            else c = c0;
            if (t === C.DEADWOOD && dist <= 0.8 && ((dx * 3 + dy * 5 + (h & 7)) & 3) === 0) c = p.gap;
            else if (dist <= 0.8 && (hash2i(x, y, seed + 3) & 7) === 0) c = c === c2 ? c1 : c === c1 ? c0 : c;
            bestBase = base; bestCol = c;
          }
        } else if (dy > 0 && dy <= rr + 2 && (dx === 0 || dx === -1) && base + 0.5 > bestBase) {
          // trunk under the crown, peeking out at forest edges
          const p = t === C.JUNGLE ? pal.jungle : t === C.AUTUMN ? pal.autumn : t === C.DEADWOOD ? pal.deadwood : pal.forest;
          bestBase = base + 0.5; bestCol = dx === 0 ? p.trunk : p.out;
        } else if (dy > rr - 1 && dy <= rr + 3 && Math.abs(dx) < rr) {
          shadowFlag = true;
        }
      }
    }
  }

  // ---- peaks ----
  {
    const j0 = Math.floor((y - 4) / MSY), j1 = Math.floor((y + 20) / MSY);
    for (let j = j0; j <= j1; j++) {
      const off = (j & 1) ? MSX / 2 : 0;
      const i0 = Math.floor((x - 14 - off) / MSX), i1 = Math.floor((x + 14 - off) / MSX);
      for (let ii = i0; ii <= i1; ii++) {
        const h = hash2i(ii, j, seed + 202);
        const cx = Math.round(ii * MSX + off + ((h & 7) - 3.5) * 0.5);
        const cy = j * MSY + (((h >>> 3) & 3) - 1.5) * 0.6 | 0;
        const t = coverAt(cx, cy);
        if (!isPeak(t)) continue;
        const depth = depthAt(cx, cy);
        const hgt = Math.round(7 + Math.min(7, depth * 0.8) + ((h >>> 6) & 3));
        const base = cy + 3;
        if (y > base || base < bestBase) continue;
        const apex = base - hgt;
        const yy = y - apex;
        if (yy < 0) continue;
        const crag = t === C.CRAGS;
        const hwMax = hgt * (crag ? 0.62 : 0.86) + ((h >>> 8) & 1);
        const ax = cx + (((h >>> 10) & 3) - 1.5) * 0.6;
        const hw = (yy / hgt) * hwMax;
        const dx = x - ax;
        if (Math.abs(dx) > hw + 0.5) continue;
        const p = crag ? pal.crags : pal.mountain;
        const ridge = Math.round(Math.sin(yy * 0.9 + (h & 15)) * 0.7);
        let c;
        if (Math.abs(dx) > hw - 0.5 || y === base) c = p.out;
        else if (dx < ridge) {
          c = dx > ridge - 2 ? p.hi : p.light;
          if (((x + y * 2 + (h & 3)) % 5) === 0 && dx < ridge - 2) c = p.mid;
        } else {
          c = dx < ridge + 2 ? p.mid : p.dark;
          if (((x - y + (h & 3)) & 3) === 0) c = p.fill;
        }
        const capFrac = t === C.SNOWPEAK ? 0.45 : (hgt >= 15 && ((h >>> 12) & 3) === 0 ? 0.22 : 0);
        if (capFrac > 0 && c !== p.out) {
          const lim = hgt * capFrac + (hash2i(x, h, 5) & 1);
          if (yy < lim) c = dx < ridge ? p.snow : p.snow2;
        }
        bestBase = base; bestCol = c;
      }
    }
  }

  // ---- hills ----
  {
    const j0 = Math.floor((y - 1) / HSY), j1 = Math.floor((y + 6) / HSY);
    for (let j = j0; j <= j1; j++) {
      const off = (j & 1) ? HSX / 2 : 0;
      const i0 = Math.floor((x - 6 - off) / HSX), i1 = Math.floor((x + 6 - off) / HSX);
      for (let ii = i0; ii <= i1; ii++) {
        const h = hash2i(ii, j, seed + 303);
        const cx = Math.round(ii * HSX + off + ((h & 3) - 1.5));
        const cy = j * HSY + ((h >>> 2) & 1);
        if (coverAt(cx, cy) !== C.HILLS) continue;
        const base = cy + 2;
        if (y > base || base < bestBase) continue;
        const hw = 4.6, hh = 3.6 + ((h >>> 4) & 1);
        const dx = x - cx, dy = y - base;
        const q = (dx / hw) ** 2 + (dy / hh) ** 2;
        if (q > 1) continue;
        const p = pal.hills;
        let c;
        if (q > 0.72 || y === base) c = p.out;
        else {
          const l = -(dx / hw * 0.7 + (dy + hh * 0.5) / hh * 0.7);
          c = l > 0.35 ? p.hi : l > 0 ? p.light : l > -0.4 ? p.mid : p.dark;
        }
        bestBase = base; bestCol = c;
      }
    }
  }

  if (bestCol) return bestCol;
  // Uncovered pixel inside a cover mask -> filler
  if (isForest(cv)) {
    const p = cv === C.PINE ? pal.pine : cv === C.JUNGLE ? pal.jungle : cv === C.AUTUMN ? pal.autumn : cv === C.DEADWOOD ? pal.deadwood : pal.forest;
    return p.gap;
  }
  if (isPeak(cv)) {
    const p = cv === C.CRAGS ? pal.crags : pal.mountain;
    return (hash2i(x, y, 7) & 3) === 0 ? p.dark : p.fill;
  }
  return 0;
}
