// Procedural JRPG overworld generator.
//
// Pipeline (coarse grid, CS px per cell -> upsampled to per-pixel classes):
//  1. Archetype layout: continents as warped, rotated ellipse/ring "blobs"
//  2. Elevation = soft union of blobs + domain-warped fBm; sea level picked by
//     percentile to hit a target land fraction (refs measure 25-35%)
//  3. Cleanup: drop specks, fill puddles, keep a sprinkle of islets
//  4. Mountain spines: random-walk ridgelines along each continent's principal
//     axis + ridged noise in interiors (refs: mountains ~ 30-45% of land)
//  5. Climate: latitude temperature, ocean-distance moisture with a west->east
//     rain shadow behind ranges
//  6. Biomes -> majority filter -> small-patch removal (reads "hand-placed")
//  7. Rivers: priority-flood drainage + flow accumulation, traced to the sea,
//     Chaikin-smoothed and drawn at pixel level; lakes
//  8. Upsample with noise-warped lookups for organic, pixel-ragged borders
//  9. Features: castles/towns/caves/towers/bridges/ports scored on terrain
import { mulberry32, fbm, ridged, vnoise, hash2 } from './rng.js';
import { World } from './world.js';
import { G, C } from './palette.js';
import { SPRITES, spriteBounds } from './sprites.js';
import { makeNamer, labelBounds, textWidth } from './labels.js';

export const ARCHETYPES = {
  classic: { label: 'Classic Realms', land: 0.31 },
  innersea: { label: 'Inner Sea', land: 0.30 },
  twin: { label: 'Twin Continents', land: 0.30 },
  pangaea: { label: 'Pangaea', land: 0.40 },
  archipelago: { label: 'Archipelago', land: 0.22 },
  shattered: { label: 'Shattered World', land: 0.27 },
};

const CS = 4; // coarse cell size in pixels

function smoothstep(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// ------------------------------------------------------------------
// 1-2. Landmass
// ------------------------------------------------------------------
function makeBlobs(arch, rnd) {
  const B = [];
  const R = (a, b) => a + rnd() * (b - a);
  const add = (x, y, rx, ry, a, w = 1, ring = 0) => B.push({ x, y, rx, ry, a, w, ring, neg: w < 0 });
  // A continent is a cluster: core ellipse + lobes (peninsulas) + bites (bays)
  const continent = (x, y, rx, ry, a, lobes = 4, bites = 2) => {
    add(x, y, rx, ry, a, 1);
    for (let k = 0; k < lobes; k++) {
      const t = rnd() * Math.PI * 2, d = R(0.55, 1.05);
      const lx = x + Math.cos(t) * rx * d, ly = y + Math.sin(t) * ry * d;
      const s = R(0.25, 0.55);
      add(lx, ly, rx * s * R(0.6, 1.4), ry * s * R(0.6, 1.4), R(0, 3.14), R(0.85, 1));
      // long thin peninsula sometimes
      if (rnd() < 0.35) {
        const pl = R(0.5, 0.9);
        add(lx + Math.cos(t) * rx * s * pl, ly + Math.sin(t) * ry * s * pl, rx * s * 0.6, ry * s * 0.22, t + R(-0.3, 0.3), 0.9);
      }
    }
    for (let k = 0; k < bites; k++) {
      const t = rnd() * Math.PI * 2, d = R(0.75, 1.05);
      add(x + Math.cos(t) * rx * d, y + Math.sin(t) * ry * d, rx * R(0.18, 0.35), ry * R(0.18, 0.35), R(0, 3.14), -1);
    }
  };
  const islets = (n, r0 = 0.012, r1 = 0.03) => { for (let i = 0; i < n; i++) add(R(0.07, 0.93), R(0.07, 0.93), R(r0, r1), R(r0, r1), R(0, 3), R(0.6, 0.8)); };
  switch (arch) {
    case 'innersea': {
      add(0.5, 0.5, R(0.33, 0.37), R(0.3, 0.34), R(0, 3), 1.05, 0.1);
      { const nb = 2 + Math.floor(rnd() * 3), a0 = rnd() * 6.28; B[B.length - 1].breaks = Array.from({ length: nb }, (_, k) => ((a0 + k * 6.28 / nb + R(-0.5, 0.5)) % 6.28) - Math.PI); }
      for (let k = 0; k < 4; k++) add(0.5 + R(-0.33, 0.33), 0.5 + R(-0.3, 0.3), R(0.03, 0.06), R(0.02, 0.05), R(0, 3), -1);
      add(0.5 + R(-0.05, 0.05), 0.5 + R(-0.05, 0.05), 0.05, 0.035, R(0, 3), 0.75);
      for (let i = 0; i < 4; i++) { const t = rnd() * 6.28, r = R(0.4, 0.47); add(0.5 + Math.cos(t) * r, 0.5 + Math.sin(t) * r * 0.95, R(0.03, 0.07), R(0.025, 0.055), R(0, 3), 0.85); }
      islets(6);
      break;
    }
    case 'twin': {
      const tilt = R(-0.3, 0.3);
      continent(R(0.22, 0.28), 0.5 + R(-0.04, 0.04), R(0.1, 0.13), R(0.3, 0.36), tilt, 5, 3);
      continent(R(0.72, 0.78), 0.5 + R(-0.04, 0.04), R(0.1, 0.13), R(0.28, 0.36), -tilt + R(-0.2, 0.2), 5, 3);
      for (let i = 0; i < 5; i++) add(R(0.4, 0.6), R(0.15, 0.85), R(0.025, 0.05), R(0.02, 0.045), R(0, 3), 0.85);
      islets(8);
      break;
    }
    case 'pangaea': {
      continent(0.5, 0.5, R(0.3, 0.34), R(0.27, 0.31), R(-0.4, 0.4), 7, 4);
      add(R(0.42, 0.58), R(0.42, 0.58), R(0.06, 0.1), R(0.05, 0.09), R(0, 3), -1.1); // inland sea
      islets(10);
      break;
    }
    case 'archipelago': {
      const n = 8 + Math.floor(rnd() * 6);
      for (let i = 0; i < n; i++) continent(R(0.12, 0.88), R(0.12, 0.88), R(0.035, 0.08), R(0.03, 0.07), R(0, 3), 2, 1);
      islets(18);
      break;
    }
    case 'shattered':
    case 'classic':
    default: {
      continent(R(0.42, 0.58), R(0.42, 0.58), R(0.15, 0.2), R(0.12, 0.16), R(-0.6, 0.6), 6, 3);
      const n = 3 + Math.floor(rnd() * 3);
      const cores = [B[0]];
      let tries = 0, made = 0;
      while (made < n && tries++ < 500) {
        const x = R(0.13, 0.87), y = R(0.13, 0.87);
        if (cores.some(b => Math.hypot(b.x - x, b.y - y) < (b.rx + b.ry) * 0.5 + 0.13)) continue;
        const rx = R(0.06, 0.12), ry = R(0.05, 0.1);
        const before = B.length;
        continent(x, y, rx, ry, R(0, 3.14), 3 + Math.floor(rnd() * 3), 2);
        cores.push(B[before]); made++;
      }
      islets(arch === 'shattered' ? 16 : 9);
    }
  }
  return B;
}

function landField(cw, ch, arch, seed, rnd) {
  const e = new Float32Array(cw * ch);
  const blobs = makeBlobs(arch, rnd);
  const m = Math.min(cw, ch), ax = cw / m, ay = ch / m;
  const shattered = arch === 'shattered';
  const warpAmp = shattered ? 0.2 : 0.13;
  const noiseAmp = shattered ? 0.85 : arch === 'archipelago' ? 0.6 : 0.62;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const nx = x / cw, ny = y / ch;
    // domain warp
    const wx = nx + warpAmp * (fbm(nx * 3.1, ny * 3.1, seed + 11, 4) - 0.5);
    const wy = ny + warpAmp * (fbm(nx * 3.1 + 7.3, ny * 3.1 + 2.1, seed + 12, 4) - 0.5);
    let v = -0.6, neg = 0;
    for (const b of blobs) {
      let dx = (wx - b.x) * ax, dy = (wy - b.y) * ay;
      const ca = Math.cos(b.a), sa = Math.sin(b.a);
      const rx = dx * ca - dy * sa, ry = dx * sa + dy * ca;
      let d;
      if (b.ring) {
        const r = Math.hypot(rx / b.rx, ry / b.ry);
        d = Math.abs(r - 1) * (b.rx / b.ring);
        // break the ring into several continents
        const ang = Math.atan2(ry, rx);
        let cut = 0;
        for (const ba of b.breaks) { let da = Math.abs(ang - ba); if (da > Math.PI) da = 2 * Math.PI - da; cut = Math.max(cut, Math.exp(-((da / 0.11) ** 2))); }
        d += cut * 3;
      } else d = Math.hypot(rx / b.rx, ry / b.ry);
      const s = Math.abs(b.w) * (1 - d);
      if (b.neg) neg = Math.max(neg, s);
      else v = v > s ? v + Math.max(0, s) * 0.15 : s + Math.max(0, v) * 0.15; // soft union
    }
    v -= neg * 1.3;
    let n = (fbm(wx * 6, wy * 6, seed + 14, 5) - 0.5) * noiseAmp;
    n += (fbm(wx * 16, wy * 16, seed + 15, 3) - 0.5) * noiseAmp * 0.7;
    n += (vnoise(wx * 48, wy * 48, seed + 17) - 0.5) * noiseAmp * 0.35;
    if (shattered) n += (ridged(wx * 9, wy * 9, seed + 16, 3) - 0.4) * 0.35;
    v += n;
    // ocean frame like the reference maps
    const edge = Math.min(nx, ny, 1 - nx, 1 - ny);
    v -= smoothstep(0.07, 0.0, edge) * 1.2;
    e[y * cw + x] = v;
  }
  return e;
}

function percentile(arr, p) {
  const s = Float32Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * s.length)))];
}

// Connected components of a boolean grid (4-neighbour)
function components(mask, cw, ch, want) {
  const lab = new Int32Array(cw * ch).fill(-1);
  const comps = [];
  const stack = new Int32Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) {
    if (lab[i] !== -1 || mask[i] !== want) continue;
    const id = comps.length; let sp = 0, size = 0, sx = 0, sy = 0;
    const cells = [];
    stack[sp++] = i; lab[i] = id;
    while (sp) {
      const c = stack[--sp]; size++; cells.push(c);
      const x = c % cw, y = (c / cw) | 0; sx += x; sy += y;
      if (x > 0 && lab[c - 1] === -1 && mask[c - 1] === want) { lab[c - 1] = id; stack[sp++] = c - 1; }
      if (x < cw - 1 && lab[c + 1] === -1 && mask[c + 1] === want) { lab[c + 1] = id; stack[sp++] = c + 1; }
      if (y > 0 && lab[c - cw] === -1 && mask[c - cw] === want) { lab[c - cw] = id; stack[sp++] = c - cw; }
      if (y < ch - 1 && lab[c + cw] === -1 && mask[c + cw] === want) { lab[c + cw] = id; stack[sp++] = c + cw; }
    }
    comps.push({ id, size, cx: sx / size, cy: sy / size, cells });
  }
  return { lab, comps };
}

// BFS distance (Chebyshev-ish 8-neighbour steps) from cells where mask != inside
function distField(land, cw, ch, fromWater) {
  const d = new Int16Array(cw * ch).fill(32767);
  const q = new Int32Array(cw * ch); let qh = 0, qt = 0;
  for (let i = 0; i < cw * ch; i++) {
    if ((land[i] === 1) !== fromWater) { d[i] = 0; q[qt++] = i; }
  }
  while (qh < qt) {
    const c = q[qh++], x = c % cw, y = (c / cw) | 0, nd = d[c] + 1;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const xx = x + ox, yy = y + oy;
      if (xx < 0 || yy < 0 || xx >= cw || yy >= ch) continue;
      const n = yy * cw + xx;
      if (d[n] > nd) { d[n] = nd; q[qt++] = n; }
    }
  }
  return d;
}

// ------------------------------------------------------------------
// Decoration (climate, biomes, mountains, rivers, features)
// ------------------------------------------------------------------
function decorate(cw, ch, land, elev0, seed, rnd, opts) {
  const N = cw * ch;
  const arch = opts.arch || 'classic';
  const dCoast = distField(land, cw, ch, true);   // land: dist to water
  const dSea = distField(land, cw, ch, false);    // water: dist to land
  const { lab, comps } = components(land, cw, ch, 1);

  // ---- 4. mountain spines ----
  const ridge = new Float32Array(N);
  const stamp = (px, py, rad, strength) => {
    const r = Math.ceil(rad * 2.2);
    for (let y = Math.max(0, Math.floor(py - r)); y <= Math.min(ch - 1, Math.ceil(py + r)); y++)
      for (let x = Math.max(0, Math.floor(px - r)); x <= Math.min(cw - 1, Math.ceil(px + r)); x++) {
        const d = Math.hypot(x - px, y - py) / rad;
        const v = Math.exp(-d * d) * strength;
        const i = y * cw + x;
        if (v > ridge[i]) ridge[i] = v;
      }
  };
  const scale = Math.min(cw, ch) / 300;
  for (const cp of comps) {
    if (cp.size < 120 * scale * scale) continue;
    // principal axis
    let sxx = 0, syy = 0, sxy = 0;
    for (const c of cp.cells) { const dx = (c % cw) - cp.cx, dy = ((c / cw) | 0) - cp.cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const extent = Math.sqrt(Math.max(sxx, syy) / cp.size) * 3.2;
    const nSp = Math.min(4, 1 + Math.floor(cp.size / (1400 * scale * scale)) + (rnd() < 0.5 ? 1 : 0));
    for (let s = 0; s < nSp; s++) {
      // start at an interior cell
      let start = -1;
      for (let t = 0; t < 60; t++) {
        const c = cp.cells[Math.floor(rnd() * cp.size)];
        if (dCoast[c] >= 3 * Math.max(1, scale)) { start = c; break; }
      }
      if (start < 0) continue;
      let px = start % cw, py = (start / cw) | 0;
      let a = ang + (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 0.9;
      const len = extent * (0.5 + rnd() * 0.7);
      const baseW = (1.6 + rnd() * 1.8) * Math.max(0.8, scale);
      let turn = 0;
      for (let st = 0; st < len; st++) {
        const ci = (py | 0) * cw + (px | 0);
        if (px < 1 || py < 1 || px >= cw - 1 || py >= ch - 1 || !land[ci]) break;
        if (dCoast[ci] < 2) { if (rnd() < 0.5) break; }
        const wv = baseW * (0.7 + 0.6 * vnoise(st * 0.15, s, seed + 40));
        stamp(px, py, wv, 1);
        turn += (rnd() - 0.5) * 0.18; turn *= 0.92;
        a += turn;
        px += Math.cos(a); py += Math.sin(a);
        // occasional spur
        if (rnd() < 0.035) {
          let sx = px, sy = py, sa = a + (rnd() < 0.5 ? 1 : -1) * (0.8 + rnd() * 0.7);
          const sl = len * 0.25 * rnd();
          for (let k = 0; k < sl; k++) {
            const si = (sy | 0) * cw + (sx | 0);
            if (sx < 1 || sy < 1 || sx >= cw - 1 || sy >= ch - 1 || !land[si] || dCoast[si] < 2) break;
            stamp(sx, sy, wv * 0.7, 0.85); sx += Math.cos(sa); sy += Math.sin(sa); sa += (rnd() - 0.5) * 0.3;
          }
        }
      }
    }
  }
  const mscore = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!land[i]) { mscore[i] = -1; continue; }
    const x = i % cw, y = (i / cw) | 0;
    const rn = ridged(x / (34 * Math.max(0.6, scale)), y / (34 * Math.max(0.6, scale)), seed + 41, 4);
    const inl = smoothstep(1, 6 * Math.max(0.7, scale), dCoast[i]);
    mscore[i] = Math.max(ridge[i] * (0.75 + 0.5 * vnoise(x / 9, y / 9, seed + 42)), rn * rn * inl * 1.1) + (vnoise(x / 5, y / 5, seed + 43) - 0.5) * 0.25;
  }
  // threshold to hit target mountain share of land
  const landScores = [];
  for (let i = 0; i < N; i++) if (land[i]) landScores.push(mscore[i]);
  const mFrac = opts.mountains ?? 0.27;
  const mThr = landScores.length ? percentile(landScores, 1 - mFrac) : 9;
  const snowThr = landScores.length ? percentile(landScores, 1 - mFrac * 0.08) : 9;

  // elevation used for drainage + climate
  const elev = new Float32Array(N);
  for (let i = 0; i < N; i++) elev[i] = land[i] ? (0.15 + dCoast[i] * 0.02 + Math.max(0, mscore[i]) * 1.2 + elev0[i] * 0.2) : -1;

  // ---- 5. climate ----
  const temp = new Float32Array(N), moist = new Float32Array(N);
  const coldN = opts.cold ?? 1;
  for (let y = 0; y < ch; y++) {
    let hum = 1;
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x, ny = y / ch;
      const lat = (0.9 - 0.9 * smoothstep(0.03, 0.42, ny)) * coldN + Math.pow(Math.max(0, ny - 0.84) / 0.16, 2) * 0.3;
      temp[i] = 1 - lat - Math.max(0, mscore[i] - mThr) * 0.6 + (fbm(x / 60, y / 60, seed + 50, 3) - 0.5) * 0.35;
      if (!land[i]) hum = Math.min(1, hum + 0.08);
      else {
        hum *= 0.9975;
        if (mscore[i] > mThr) hum *= 0.93;
      }
      const ocean = Math.exp(-dCoast[i] / (14 * Math.max(0.6, scale)));
      moist[i] = 0.45 * hum + 0.3 * ocean + (fbm(x / 45, y / 45, seed + 51, 4) - 0.5) * 0.8 + 0.15;
    }
  }

  // ---- 6. biomes ----
  const gr = new Uint8Array(N), cv = new Uint8Array(N);
  const shattered = arch === 'shattered';
  for (let i = 0; i < N; i++) {
    if (!land[i]) { gr[i] = G.WATER; continue; }
    const x = i % cw, y = (i / cw) | 0;
    const t = temp[i], m = moist[i], ms = mscore[i];
    const patch = vnoise(x / 14, y / 14, seed + 60);
    const big = vnoise(x / 55, y / 55, seed + 61);
    let g = G.GRASS, c = C.NONE;
    if (t < 0.2) g = G.SNOW;
    else if (shattered && m < 0.55 && big > 0.35) g = G.WASTE;
    else if (m < 0.2 && t > 0.52) g = G.SAND;
    else if (m < 0.26 && t > 0.62 && patch > 0.7) g = G.WASTE;
    else if (m > 0.82 && t > 0.45 && dCoast[i] < 10 * Math.max(0.7, scale) && patch > 0.66) g = G.SWAMP;
    else if (m > 0.32 && m < 0.6 && patch > 0.6) g = G.MEADOW;

    if (ms > mThr) {
      c = (t < 0.3 || ms > snowThr) ? C.SNOWPEAK : C.MOUNTAIN;
      if (g === G.WASTE || (shattered && big > 0.55) || (vnoise(x / 50, y / 50, seed + 62) > 0.8)) c = C.CRAGS;
      if (c === C.SNOWPEAK && t > 0.5 && ms <= snowThr) c = C.MOUNTAIN;
    } else if (g === G.SNOW) {
      if (m > 0.5 && patch > 0.4) c = C.PINE;
    } else if (g === G.SAND) {
      // bare
    } else if (g === G.WASTE) {
      if (m > 0.4 && patch > 0.6) c = C.DEADWOOD;
    } else if (g === G.SWAMP) {
      if (patch > 0.75) c = C.DEADWOOD;
    } else {
      if (m > 0.62) {
        c = t < 0.34 ? C.PINE : t > 0.82 && m > 0.66 ? C.JUNGLE : C.FOREST;
        if (c === C.FOREST && big > 0.8 && patch > 0.5 && opts.autumn !== false) c = C.AUTUMN;
        if (shattered && c !== C.PINE) c = big > 0.5 ? C.DEADWOOD : c;
      } else if (ms > mThr - 0.12 && patch < 0.5) c = C.HILLS;
    }
    gr[i] = g; cv[i] = c;
  }
  // majority filter + small patch cleanup -> coherent, deliberate shapes
  majority(gr, land, cw, ch, 2);
  majority(cv, land, cw, ch, 2);
  dropSmall(gr, land, cw, ch, Math.max(10, 18 * scale * scale));
  dropSmall(cv, land, cw, ch, Math.max(5, 9 * scale * scale));
  // no hills/forest touching the coast line directly in snowfields etc. — keep mountains off 1-cell coasts
  for (let i = 0; i < N; i++) if (land[i] && dCoast[i] <= 1 && (cv[i] === C.MOUNTAIN || cv[i] === C.SNOWPEAK || cv[i] === C.CRAGS) && hash2(i, 0, seed) < 0.6) cv[i] = C.HILLS;

  // ---- 7. rivers (priority flood + accumulation) ----
  const rivers = traceRivers(cw, ch, land, elev, moist, cv, rnd, seed, scale, opts);

  return { gr, cv, dCoast, dSea, lab, comps, temp, moist, rivers, mscore, mThr };
}

function majority(a, land, cw, ch, iters) {
  const tmp = new Uint8Array(a.length);
  const cnt = new Uint8Array(16);
  for (let it = 0; it < iters; it++) {
    tmp.set(a);
    for (let y = 1; y < ch - 1; y++) for (let x = 1; x < cw - 1; x++) {
      const i = y * cw + x;
      if (!land[i]) continue;
      cnt.fill(0);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const n = i + oy * cw + ox; if (land[n]) cnt[tmp[n]]++; }
      let best = tmp[i], bc = cnt[best];
      for (let k = 0; k < 16; k++) if (cnt[k] > bc + 1) { best = k; bc = cnt[k]; }
      a[i] = best;
    }
  }
}

function dropSmall(a, land, cw, ch, minSize) {
  const N = cw * ch, seen = new Uint8Array(N), stack = [];
  for (let i = 0; i < N; i++) {
    if (seen[i] || !land[i]) continue;
    const v = a[i], cells = [];
    stack.push(i); seen[i] = 1;
    const border = new Map();
    while (stack.length) {
      const c = stack.pop(); cells.push(c);
      const x = c % cw, y = (c / cw) | 0;
      const nb = [x > 0 ? c - 1 : -1, x < cw - 1 ? c + 1 : -1, y > 0 ? c - cw : -1, y < ch - 1 ? c + cw : -1];
      for (const n of nb) {
        if (n < 0 || !land[n]) continue;
        if (a[n] === v) { if (!seen[n]) { seen[n] = 1; stack.push(n); } }
        else border.set(a[n], (border.get(a[n]) || 0) + 1);
      }
    }
    if (cells.length < minSize && border.size) {
      let best = v, bc = -1;
      for (const [k, n] of border) if (n > bc) { bc = n; best = k; }
      for (const c of cells) a[c] = best;
    }
  }
}

// Min-heap for priority flood
class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      while (true) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
  get size() { return this.k.length; }
}

function traceRivers(cw, ch, land, elev, moist, cv, rnd, seed, scale, opts) {
  const N = cw * ch;
  const filled = new Float32Array(N), down = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const order = [];
  const hp = new Heap();
  for (let i = 0; i < N; i++) {
    if (land[i]) continue;
    const x = i % cw, y = (i / cw) | 0;
    let coast = false;
    for (const n of [x > 0 ? i - 1 : -1, x < cw - 1 ? i + 1 : -1, y > 0 ? i - cw : -1, y < ch - 1 ? i + cw : -1]) if (n >= 0 && land[n]) coast = true;
    if (coast) { hp.push(0, i); done[i] = 1; filled[i] = 0; }
  }
  const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  while (hp.size) {
    const c = hp.pop(); order.push(c);
    const x = c % cw, y = (c / cw) | 0;
    for (const [ox, oy] of D8) {
      const xx = x + ox, yy = y + oy;
      if (xx < 0 || yy < 0 || xx >= cw || yy >= ch) continue;
      const n = yy * cw + xx;
      if (done[n] || !land[n]) continue;
      done[n] = 1;
      filled[n] = Math.max(elev[n], filled[c] + 1e-4) + hash2(n, 1, seed) * 1e-3;
      down[n] = c;
      hp.push(filled[n], n);
    }
  }
  // accumulate rainfall from highest to lowest
  const acc = new Float32Array(N);
  for (let k = order.length - 1; k >= 0; k--) {
    const c = order[k];
    if (!land[c]) continue;
    acc[c] += Math.max(0.05, moist[c]);
    if (down[c] >= 0) acc[down[c]] += acc[c];
  }
  const density = opts.rivers ?? 1;
  if (density <= 0) return [];
  const thr = 70 * scale * scale / density + 30;
  const isRiver = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (land[i] && acc[i] > thr) isRiver[i] = 1;
  // trace from sources (river cells with no river upstream)
  const hasUp = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (isRiver[i] && down[i] >= 0) hasUp[down[i]] = 1;
  const used = new Uint8Array(N);
  const rivers = [];
  const srcs = [];
  for (let i = 0; i < N; i++) if (isRiver[i] && !hasUp[i]) srcs.push(i);
  srcs.sort((a, b) => elev[b] - elev[a]);
  for (const s of srcs) {
    const pts = [];
    let c = s, joined = false;
    while (c >= 0) {
      pts.push(c);
      if (!land[c]) break;
      if (used[c] && pts.length > 1) { joined = true; break; }
      used[c] = 1;
      c = down[c];
    }
    const minLen = Math.max(8, 14 * scale);
    if (pts.length < minLen) { for (const p of pts) if (!joined || p !== pts[pts.length - 1]) used[p] = 0; continue; }
    rivers.push({ pts: pts.map(p => [p % cw + 0.5, ((p / cw) | 0) + 0.5]), acc: pts.map(p => acc[p]), thr });
  }
  return rivers;
}

// ------------------------------------------------------------------
// Upsampling to per-pixel classes
// ------------------------------------------------------------------
function upsample(world, cw, ch, landC, info, seed, keepCoast) {
  const W = world.w, H = world.h;
  const { gr, cv, dCoast, dSea } = info;
  // signed coast distance for smooth bilinear thresholding
  const sd = new Float32Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) sd[i] = landC[i] ? Math.min(dCoast[i], 3) - 0.5 : -(Math.min(dSea[i], 3) - 0.5);
  // propagate land biome into water cells (so warped lookups always hit land data)
  const grF = gr.slice();
  {
    const q = []; const seen = new Uint8Array(cw * ch);
    for (let i = 0; i < cw * ch; i++) if (landC[i]) { q.push(i); seen[i] = 1; }
    for (let h = 0; h < q.length; h++) {
      const c = q[h], x = c % cw, y = (c / cw) | 0;
      for (const n of [x > 0 ? c - 1 : -1, x < cw - 1 ? c + 1 : -1, y > 0 ? c - cw : -1, y < ch - 1 ? c + cw : -1]) {
        if (n < 0 || seen[n]) continue; seen[n] = 1; grF[n] = grF[c]; q.push(n);
      }
    }
  }
  const bil = (a, u, v) => {
    u = Math.max(0, Math.min(cw - 1.001, u)); v = Math.max(0, Math.min(ch - 1.001, v));
    const x = Math.floor(u), y = Math.floor(v), fx = u - x, fy = v - y, i = y * cw + x;
    const a00 = a[i], a10 = a[i + 1 < cw * ch ? i + 1 : i], a01 = a[i + cw < cw * ch ? i + cw : i], a11 = a[i + cw + 1 < cw * ch ? i + cw + 1 : i];
    return a00 + (a10 - a00) * fx + (a01 - a00) * fy + (a00 - a10 - a01 + a11) * fx * fy;
  };
  const near = (a, u, v) => {
    const x = Math.max(0, Math.min(cw - 1, Math.floor(u))), y = Math.max(0, Math.min(ch - 1, Math.floor(v)));
    return a[y * cw + x];
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const u = x / CS - 0.5, v = y / CS - 0.5;
      let isLand;
      if (keepCoast) isLand = world.ground[i] !== G.WATER;
      else {
        // chunky 2px coastline noise, plus finer wobble
        const qx = x >> 1, qy = y >> 1;
        const n = (vnoise(qx / 3.2, qy / 3.2, seed + 70) - 0.5) * 1.3 + (vnoise(x / 1.7, y / 1.7, seed + 71) - 0.5) * 0.35;
        isLand = bil(sd, u, v) + n > 0;
      }
      if (!isLand) { world.ground[i] = G.WATER; world.cover[i] = C.NONE; continue; }
      const wx = (vnoise(x / 7, y / 7, seed + 72) - 0.5) * 2.6 + (vnoise(x / 2.5, y / 2.5, seed + 73) - 0.5) * 0.8;
      const wy = (vnoise(x / 7 + 31, y / 7, seed + 74) - 0.5) * 2.6 + (vnoise(x / 2.5 + 9, y / 2.5, seed + 75) - 0.5) * 0.8;
      let g = near(grF, u + 0.5 + wx, v + 0.5 + wy);
      if (g === G.WATER) g = G.GRASS;
      world.ground[i] = g;
      const cwx = (vnoise(x / 6 + 13, y / 6, seed + 76) - 0.5) * 2.4, cwy = (vnoise(x / 6, y / 6 + 17, seed + 77) - 0.5) * 2.4;
      world.cover[i] = near(cv, u + 0.5 + cwx, v + 0.5 + cwy);
    }
  }
}

// Chaikin smoothing for hand-drawn looking river curves
function chaikin(pts, iters = 3) {
  for (let k = 0; k < iters; k++) {
    if (pts.length < 3) return pts;
    const o = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      o.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25], [x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]);
    }
    o.push(pts[pts.length - 1]);
    pts = o;
  }
  return pts;
}

function drawRivers(world, rivers, seed) {
  const W = world.w, H = world.h;
  const out = [];
  for (const r of rivers) {
    // jitter coarse points a little, convert to pixels
    let pts = r.pts.map(([x, y], k) => [x * CS + (hash2(k, x * 31 + y, seed) - 0.5) * 2.5, y * CS + (hash2(k, x * 17 + y, seed + 1) - 0.5) * 2.5]);
    const accs = r.acc;
    pts = chaikin(pts, 3);
    const n = pts.length;
    const pix = [];
    for (let k = 0; k < n - 1; k++) {
      const t = k / (n - 1);
      const a = accs[Math.min(accs.length - 1, Math.floor(t * accs.length))];
      const wdt = Math.min(2.6, 1.0 + Math.log2(1 + a / r.thr) * 0.55);
      const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      for (let s = 0; s < steps; s++) {
        const px = x0 + (x1 - x0) * s / steps, py = y0 + (y1 - y0) * s / steps;
        const rr = Math.ceil(wdt);
        for (let oy = -rr; oy <= rr; oy++) for (let ox = -rr; ox <= rr; ox++) {
          if (ox * ox + oy * oy > wdt * wdt + 0.3) continue;
          const xx = Math.round(px + ox), yy = Math.round(py + oy);
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const i = yy * W + xx;
          world.ground[i] = G.WATER; world.cover[i] = C.NONE;
        }
      }
      pix.push([x0, y0, wdt]);
    }
    out.push(pix);
  }
  return out;
}

// ------------------------------------------------------------------
// 9. Features
// ------------------------------------------------------------------
const CASTLE_STYLES = ['castle', 'schloss', 'festung', 'hillburg', 'wasserburg', 'ordensburg'];
const TOWN_STYLES = ['town', 'fachwerk', 'walled', 'market'];
function pickBy(px, py, seed, list) {
  let h = Math.imul(px ^ (py << 16) ^ seed, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  return list[(h >>> 0) % list.length];
}
function placeFeatures(world, cw, ch, landC, info, riverPix, rnd, seed, opts) {
  const W = world.w, H = world.h;
  const { comps, lab, dCoast, dSea } = info;
  const placed = world.objects.slice();   // respect anything already on the map (recipe places)
  const scale = Math.min(cw, ch) / 300;
  const dens = opts.features ?? 1;
  if (dens <= 0) return;

  const fits = (type, px, py, onWater = false) => {
    const s = SPRITES[type];
    const x0 = px - s.ax, y0 = py - s.ay;
    if (x0 < 2 || y0 < 2 || x0 + s.w >= W - 2 || y0 + s.h >= H - 2) return false;
    for (let y = y0 - 1; y <= y0 + s.h; y++) for (let x = x0 - 1; x <= x0 + s.w; x++) {
      const wtr = world.ground[y * W + x] === G.WATER;
      if (onWater ? !wtr : wtr) return false;
    }
    for (const p of placed) {
      const ps = SPRITES[p.type];
      if (Math.abs(p.x - px) < (ps.w + s.w) / 2 + 3 && Math.abs(p.y - py) < (ps.h + s.h) / 2 + 3) return false;
    }
    return true;
  };
  const clearAround = (type, px, py) => {
    const s = SPRITES[type];
    const rx = s.w / 2 + 3, ry = s.h / 2 + 3, cy = py - s.h / 2 + 1;
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) for (let x = Math.floor(px - rx - 1); x <= Math.ceil(px + rx + 1); x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const q = ((x - px) / rx) ** 2 + ((y - cy) / ry) ** 2 + (hash2(x, y, seed + 90) - 0.5) * 0.35;
      if (q <= 1) world.cover[y * W + x] = C.NONE;
    }
  };
  const put = (type, px, py, onWater = false, clear = true) => {
    if (!fits(type, px, py, onWater)) return false;
    if (clear && !onWater) clearAround(type, px, py);
    const o = world.addObject(type, px, py);
    placed.push(o);
    return true;
  };
  const cellToPx = (c) => [Math.round((c % cw + 0.5) * CS), Math.round((((c / cw) | 0) + 0.5) * CS + 6)];
  const g0 = (c) => world.ground[Math.min(H - 1, ((c / cw) | 0) * CS + 2) * W + Math.min(W - 1, (c % cw) * CS + 2)];
  const cov = (c) => info.cv[c];
  const farFrom = (c, list, d) => list.every(o => Math.hypot(o.x - (c % cw + 0.5) * CS, o.y - (((c / cw) | 0) + 0.5) * CS) > d);
  const isMtn = (v) => v === C.MOUNTAIN || v === C.SNOWPEAK || v === C.CRAGS;
  const riverNear = new Uint8Array(cw * ch);
  for (const r of riverPix) for (const [x, y] of r) {
    const cx = Math.floor(x / CS), cy = Math.floor(y / CS);
    for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
      const xx = cx + ox, yy = cy + oy; if (xx >= 0 && yy >= 0 && xx < cw && yy < ch) riverNear[yy * cw + xx] = 1;
    }
  }

  const settlements = world.objects.filter(o => NAMED[o.type] === 'castle' || NAMED[o.type] === 'town');
  const big = comps.filter(c => c.size > 40 * scale * scale).sort((a, b) => b.size - a.size);
  big.forEach((cp, ci) => {
    // candidate cells
    const cand = [];
    for (const c of cp.cells) {
      if (isMtn(cov(c))) continue;
      const gg = info.gr[c];
      if (gg === G.SWAMP || gg === G.LAVA) continue;
      let s = rnd() * 0.6;
      if (dCoast[c] >= 2 && dCoast[c] <= 4) s += 0.8;
      if (riverNear[c]) s += 0.7;
      if (gg === G.MEADOW) s += 0.3;
      if (cov(c) === C.NONE) s += 0.5; else s -= 0.4;
      cand.push([s, c]);
    }
    cand.sort((a, b) => b[0] - a[0]);
    // castle near the heart of the continent
    const nCastle = cp.size > 1800 * scale * scale ? 2 : cp.size > 240 * scale * scale ? 1 : 0;
    let castles = 0;
    const byCentre = cand.slice().sort((a, b) => (Math.hypot(a[1] % cw - cp.cx, ((a[1] / cw) | 0) - cp.cy) - a[0] * 6) - (Math.hypot(b[1] % cw - cp.cx, ((b[1] / cw) | 0) - cp.cy) - b[0] * 6));
    for (const [, c] of byCentre) {
      if (castles >= nCastle) break;
      if (!farFrom(c, settlements, 90 * Math.max(0.7, scale))) continue;
      const [px, py] = cellToPx(c);
      // German castle styles, picked from position (no RNG draw, so seeds stay stable);
      // the biggest continent's first castle is the imperial capital
      const kind = ci === 0 && castles === 0 ? 'kaiserburg' : pickBy(px, py, seed, CASTLE_STYLES);
      if (put(kind, px, py) || (kind !== 'castle' && put('castle', px, py))) { settlements.push(placed[placed.length - 1]); castles++; }
    }
    // towns
    const nTowns = Math.round((1 + cp.size / (2600 * scale * scale)) * dens);
    let towns = 0;
    for (const [, c] of cand) {
      if (towns >= nTowns) break;
      if (!farFrom(c, settlements, 80 * Math.max(0.7, scale))) continue;
      const gg = g0(c);
      let type = gg === G.SNOW ? 'igloo' : (rnd() < 0.3 ? 'village' : 'town');
      if (ci === 0 && towns === 0 && gg !== G.SNOW) type = 'city';
      const [px, py] = cellToPx(c);
      if (type === 'town') type = pickBy(px, py, seed + 11, TOWN_STYLES);
      else if (type === 'village' && pickBy(px, py, seed + 23, [0, 0, 0, 1])) type = 'abbey';
      if (put(type, px, py)) {
        const o = placed[placed.length - 1];
        settlements.push(o); towns++;
        // coastal town -> dock + ship
        if (dCoast[c] <= 4 && rnd() < 0.6) {
          for (let r = 4; r < 22; r += 2) {
            let ok = false;
            for (let a = 0; a < 8 && !ok; a++) {
              const ang = a * Math.PI / 4;
              const dx = Math.round(px + Math.cos(ang) * r), dy = Math.round(py + Math.sin(ang) * r);
              if (put('port', dx, dy, true, false)) {
                ok = true;
                if (rnd() < 0.5) for (let k = 0; k < 6; k++) { if (put('ship', dx + Math.round(Math.cos(ang) * (10 + k * 3)), dy + Math.round(Math.sin(ang) * (10 + k * 3)), true, false)) break; }
              }
            }
            if (ok) break;
          }
        }
      }
    }
    // caves at mountain feet
    const mtnCells = cp.cells.filter(c => isMtn(cov(c))).length;
    const nCaves = Math.round(mtnCells / (1300 * scale * scale) * dens);
    let caves = 0;
    for (let t = 0; t < 400 && caves < nCaves; t++) {
      const c = cp.cells[Math.floor(rnd() * cp.size)];
      if (isMtn(cov(c))) continue;
      const up = c - cw * 2;
      if (up < 0 || !isMtn(cov(up))) continue;
      if (!farFrom(c, placed, 40 * Math.max(0.7, scale))) continue;
      const [px, py] = cellToPx(c);
      if (put('cave', px, py)) caves++;
    }
    // desert landmarks
    const sandCells = cp.cells.filter(c => info.gr[c] === G.SAND && !isMtn(cov(c)));
    if (sandCells.length > 300 * scale * scale) {
      for (let t = 0; t < 60; t++) { const c = sandCells[Math.floor(rnd() * sandCells.length)]; if (dCoast[c] > 3 && farFrom(c, placed, 30)) { const [px, py] = cellToPx(c); if (put('pyramid', px, py)) break; } }
      for (let t = 0; t < 60; t++) { const c = sandCells[Math.floor(rnd() * sandCells.length)]; if (farFrom(c, placed, 30)) { const [px, py] = cellToPx(c); if (put('oasis', px, py)) break; } }
    }
    // misc landmarks on big continents
    const extras = ['tower', 'shrine', 'windmill', 'ruins', 'stones', 'crystal', 'camp', 'signpost'];
    const nEx = Math.round((cp.size / (3500 * scale * scale)) * dens);
    for (let k = 0; k < nEx; k++) {
      const type = extras[Math.floor(rnd() * extras.length)];
      for (let t = 0; t < 40; t++) {
        const c = cp.cells[Math.floor(rnd() * cp.size)];
        if (isMtn(cov(c)) && type !== 'tower') continue;
        if (!farFrom(c, placed, 34 * Math.max(0.7, scale))) continue;
        const gg = info.gr[c];
        if (type === 'ruins' && gg !== G.WASTE && gg !== G.SAND && rnd() < 0.5) continue;
        const [px, py] = cellToPx(c);
        if (put(type, px, py)) break;
      }
    }
  });
  // small islands -> shrines / towers / stones
  const small = comps.filter(c => c.size >= 6 && c.size <= 40 * scale * scale);
  for (const cp of small) {
    if (rnd() > 0.2 * dens) continue;
    const type = ['shrine', 'tower', 'stones', 'crystal', 'lighthouse', 'portal', 'volcano'][Math.floor(rnd() * 7)];
    const c = cp.cells.reduce((b, c) => dCoast[c] > dCoast[b] ? c : b, cp.cells[0]);
    const [px, py] = cellToPx(c);
    put(type, px, py + 2);
  }
  // lighthouses at peninsula tips near settlements
  for (const s of settlements.slice(0, 6)) {
    if (rnd() > 0.35 * dens) continue;
    for (let t = 0; t < 40; t++) {
      const ang = rnd() * 6.28, r = 24 + rnd() * 40;
      const px = Math.round(s.x + Math.cos(ang) * r), py = Math.round(s.y + Math.sin(ang) * r);
      const cx = Math.floor(px / CS), cy = Math.floor(py / CS);
      if (cx < 0 || cy < 0 || cx >= cw || cy >= ch) continue;
      const c = cy * cw + cx;
      if (!landC[c] || dCoast[c] !== 1) continue;
      if (put('lighthouse', px, py)) break;
    }
  }
  // bridges over rivers
  for (const r of riverPix) {
    if (r.length < 60 || rnd() > 0.85 * dens) continue;
    for (let t = 0; t < 12; t++) {
      const k = Math.floor(r.length * (0.3 + rnd() * 0.5));
      const a = r[Math.max(0, k - 6)], b = r[Math.min(r.length - 1, k + 6)];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const [px, py] = [Math.round(r[k][0]), Math.round(r[k][1])];
      const vertical = Math.abs(dy) > Math.abs(dx) * 1.6, horiz = Math.abs(dx) > Math.abs(dy) * 1.6;
      if (!vertical && !horiz) continue;
      const type = vertical ? 'bridge_h' : 'bridge_v';
      const s = SPRITES[type];
      // bridge must start and end on land
      const lx0 = px - s.ax, lx1 = px - s.ax + s.w - 1, ly0 = py - s.ay, ly1 = py - s.ay + s.h - 1;
      const L = (x, y) => x >= 0 && y >= 0 && x < W && y < H && world.ground[y * W + x] !== G.WATER;
      const ok = vertical ? (L(lx0, py - 1) && L(lx1, py - 1)) : (L(px, ly0) && L(px, ly1));
      if (!ok) continue;
      if (placed.some(p => Math.hypot(p.x - px, p.y - py) < 20)) continue;
      const o = world.addObject(type, px, py + (vertical ? 1 : 0)); placed.push(o);
      // clear canopy at the ends
      for (let y = ly0 - 3; y <= ly1 + 3; y++) for (let x = lx0 - 3; x <= lx1 + 3; x++) if (x >= 0 && y >= 0 && x < W && y < H) world.cover[y * W + x] = C.NONE;
      break;
    }
  }
  // sea features
  const sea = [];
  for (let i = 0; i < cw * ch; i++) if (!landC[i]) sea.push(i);
  let nWhirl = Math.round(1 + rnd() * 2 * dens), nReef = Math.round((3 + rnd() * 6) * dens), nShip = 1;
  for (let t = 0; t < 3000 && (nWhirl > 0 || nReef > 0 || nShip > 0); t++) {
    const c = sea[Math.floor(rnd() * sea.length)];
    const [px, py] = cellToPx(c);
    if (nWhirl > 0 && dSea[c] > 12 * Math.max(0.7, scale)) { if (put('whirlpool', px, py, true, false)) nWhirl--; }
    else if (nReef > 0 && dSea[c] >= 2 && dSea[c] <= 4) { if (put('reef', px, py, true, false)) nReef--; }
    else if (nShip > 0 && dSea[c] >= 4 && dSea[c] <= 9) { if (put('ship', px, py, true, false)) nShip--; }
  }
  // airship on an open meadow/grass
  for (let t = 0; t < 400; t++) {
    const c = Math.floor(rnd() * cw * ch);
    if (!landC[c] || isMtn(info.cv[c]) || dCoast[c] < 3) continue;
    const [px, py] = cellToPx(c);
    if (put('airship', px, py)) break;
  }
}

// ------------------------------------------------------------------
// Public API
// ------------------------------------------------------------------
export function generateWorld(W, H, opts = {}) {
  const seed = opts.seed >>> 0 || 1;
  const rnd = mulberry32(seed);
  const arch = opts.arch || 'classic';
  const cw = Math.ceil(W / CS), ch = Math.ceil(H / CS), N = cw * ch;
  const t0 = performance.now();

  const e = landField(cw, ch, arch, seed, rnd);
  const target = Math.max(0.08, Math.min(0.7, (opts.land ?? ARCHETYPES[arch].land)));
  const sl = percentile(e, 1 - target);
  const land = new Uint8Array(N);
  for (let i = 0; i < N; i++) land[i] = e[i] > sl ? 1 : 0;

  // cleanup: drop specks, fill puddles (keep some islets)
  {
    const { comps } = components(land, cw, ch, 1);
    for (const c of comps) if (c.size < 6 && !(c.size >= 2 && rnd() < 0.35)) for (const k of c.cells) land[k] = 0;
    const wat = components(land, cw, ch, 0);
    for (const c of wat.comps) if (c.size < 14) for (const k of c.cells) land[k] = 1;
  }
  const elev0 = new Float32Array(N);
  for (let i = 0; i < N; i++) elev0[i] = e[i] - sl;

  const world = new World(W, H);
  world.seed = seed;
  const info = decorate(cw, ch, land, elev0, seed, rnd, { ...opts, arch });
  upsample(world, cw, ch, land, info, seed, false);
  // a few lakes inside big continents
  addLakes(world, cw, ch, land, info, rnd, seed, opts);
  const riverPix = drawRivers(world, info.rivers, seed);
  placeFeatures(world, cw, ch, land, info, riverPix, rnd, seed, opts);
  if (opts.names !== false && (opts.features ?? 1) > 0) nameWorld(world, seed);
  if (opts.returnRivers) world.riverPix = riverPix;
  world.meta.genMs = performance.now() - t0;
  return world;
}

function addLakes(world, cw, ch, land, info, rnd, seed, opts) {
  const W = world.w, H = world.h;
  const scale = Math.min(cw, ch) / 300;
  const n = Math.round((opts.lakes ?? 1) * (1 + rnd() * 3));
  for (let k = 0; k < n; k++) {
    for (let t = 0; t < 80; t++) {
      const c = Math.floor(rnd() * cw * ch);
      if (!land[c] || info.dCoast[c] < 8 * Math.max(0.7, scale)) continue;
      const cv = info.cv[c];
      if (cv === C.MOUNTAIN || cv === C.SNOWPEAK || cv === C.CRAGS) continue;
      const px = (c % cw + 0.5) * CS, py = (((c / cw) | 0) + 0.5) * CS;
      const r = (6 + rnd() * 12) * Math.max(0.8, scale);
      const s2 = seed + k * 17;
      for (let y = Math.floor(py - r * 2); y <= py + r * 2; y++) for (let x = Math.floor(px - r * 2); x <= px + r * 2; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const d = Math.hypot((x - px) / 1.3, y - py) / r;
        const nn = (vnoise(x / 8, y / 8, s2) - 0.5) * 0.9 + (vnoise(x >> 1, y >> 1, s2 + 1) - 0.5) * 0.15;
        if (d + nn < 1) { const i = y * W + x; world.ground[i] = G.WATER; world.cover[i] = C.NONE; }
      }
      break;
    }
  }
}

// Scatter settlements/dungeons/sea features onto an existing (possibly hand-edited) world,
// reading terrain from its pixels and keeping the objects already there.
export function populate(world, opts = {}) {
  const W = world.w, H = world.h;
  const seed = opts.seed >>> 0 || (world.seed + 13);
  const rnd = mulberry32(seed);
  const cw = Math.ceil(W / CS), ch = Math.ceil(H / CS), N = cw * ch;
  const land = new Uint8Array(N);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let n = 0, t = 0;
    for (let y = cy * CS; y < Math.min(H, cy * CS + CS); y++) for (let x = cx * CS; x < Math.min(W, cx * CS + CS); x++) { t++; if (world.ground[y * W + x] !== G.WATER) n++; }
    land[cy * cw + cx] = n * 2 >= t ? 1 : 0;
  }
  const info = decorate(cw, ch, land, new Float32Array(N), seed, rnd, { ...opts, arch: opts.arch || 'classic' });
  for (let c = 0; c < N; c++) {   // use the real terrain, not the one decorate imagined
    const i = Math.min(H - 1, ((c / cw) | 0) * CS + 2) * W + Math.min(W - 1, (c % cw) * CS + 2);
    info.gr[c] = world.ground[i]; info.cv[c] = world.cover[i];
  }
  placeFeatures(world, cw, ch, land, info, opts.riverPix || [], rnd, seed, opts);
  return world;
}

// Decorate a user-drawn land mask with biomes, mountains, rivers (+ optional features)
export function autoBiome(world, opts = {}) {
  const W = world.w, H = world.h;
  const seed = opts.seed >>> 0 || (world.seed + 7);
  const rnd = mulberry32(seed);
  const cw = Math.ceil(W / CS), ch = Math.ceil(H / CS), N = cw * ch;
  const land = new Uint8Array(N);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let n = 0, t = 0;
    for (let y = cy * CS; y < Math.min(H, cy * CS + CS); y++) for (let x = cx * CS; x < Math.min(W, cx * CS + CS); x++) { t++; if (world.ground[y * W + x] !== G.WATER) n++; }
    land[cy * cw + cx] = n * 2 >= t ? 1 : 0;
  }
  const elev0 = new Float32Array(N);
  const info = decorate(cw, ch, land, elev0, seed, rnd, { ...opts, arch: opts.arch || 'classic' });
  upsample(world, cw, ch, land, info, seed, true);
  const riverPix = opts.rivers === 0 ? [] : drawRivers(world, info.rivers, seed);
  if (opts.returnRivers) world.riverPix = riverPix;
  if (opts.features) {
    world.objects = [];
    placeFeatures(world, cw, ch, land, info, riverPix, rnd, seed, opts);
    if (opts.names !== false) nameWorld(world, seed);
  }
  return world;
}

// ------------------------------------------------------------------
// Naming: continents, seas, settlements and dungeons get labels in a
// per-world invented language, placed so they never overlap sprites.
// ------------------------------------------------------------------
const NAMED = { castle: 'castle', schloss: 'castle', festung: 'castle', hillburg: 'castle', kaiserburg: 'castle', wasserburg: 'castle', ordensburg: 'castle', fachwerk: 'town', walled: 'town', market: 'town', abbey: 'town', city: 'town', town: 'town', village: 'town', igloo: 'town', tower: 'dungeon', shrine: 'dungeon', pyramid: 'dungeon', volcano: 'dungeon', portal: 'dungeon', ruins: 'dungeon', cave: 'dungeon' };
export function nameWorld(world, seed, opts = {}) {
  const W = world.w, H = world.h;
  const namer = makeNamer(seed);
  world.labels = [];
  const boxes = world.objects.map(o => { const b = spriteBounds(o); return [b.x0 - 1, b.y0 - 1, b.x1 + 1, b.y1 + 1]; });
  const hit = (b) => b.x0 < 3 || b.y0 < 3 || b.x1 > W - 3 || b.y1 > H - 3 ||
    boxes.some(([a, c, d, e]) => b.x0 < d && b.x1 > a && b.y0 < e && b.y1 > c);
  const tryPlace = (text, size, style, cands, obj) => {
    for (const [x, y] of cands) {
      const b = labelBounds({ text, x, y, size });
      if (hit(b)) continue;
      boxes.push([b.x0 - 2, b.y0 - 1, b.x1 + 2, b.y1 + 1]);
      const l = world.addLabel(text, x, y, size, style);
      if (obj) l.obj = obj.id;
      return l;
    }
    return null;
  };
  const scale = Math.min(W, H) / 1152;
  const fixed = opts.fixed || new Map();   // object id -> name (null = leave unnamed)
  for (const p of opts.pre || []) tryPlace(p.text, p.size || 1, p.style || 'white', p.cands, p.obj);

  // continents & seas from a coarse land grid
  const cs = 8, cw = Math.ceil(W / cs), ch = Math.ceil(H / cs);
  const land = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) land[y * cw + x] = world.ground[Math.min(H - 1, y * cs + 4) * W + Math.min(W - 1, x * cs + 4)] !== G.WATER ? 1 : 0;
  const { comps } = components(land, cw, ch, 1);
  const big = comps.filter(c => c.size * cs * cs > 26000 * scale * scale).sort((a, b) => b.size - a.size).slice(0, 7);
  for (const c of opts.lands === false ? [] : big) {
    const text = namer.land().toUpperCase();

    // candidates: centroid, then a spiral of nearby land cells
    const cands = [];
    const px = (c.cx + 0.5) * cs, py = (c.cy + 0.5) * cs;
    for (let r = 0; r < 120; r += 10) for (let a = 0; a < 6.28; a += r ? 0.8 : 7) {
      const x = px + Math.cos(a) * r, y = py + Math.sin(a) * r * 0.7;
      const cx = Math.floor(x / cs), cy = Math.floor(y / cs);
      if (cx >= 0 && cy >= 0 && cx < cw && cy < ch && land[cy * cw + cx]) cands.push([x, y]);
    }
    tryPlace(text, 2, 'gold', cands) || tryPlace(text, 1, 'gold', cands);
  }
  const dSea = distField(land, cw, ch, false);
  const seaCells = [];
  const seaScore = (i) => Math.min(dSea[i], (i % cw), cw - 1 - (i % cw), (i / cw) | 0, ch - 1 - ((i / cw) | 0)) + dSea[i] * 0.3;
  for (let i = 0; i < cw * ch; i++) if (!land[i] && dSea[i] >= 4) seaCells.push(i);
  seaCells.sort((a, b) => seaScore(b) - seaScore(a));
  const seas = [];
  for (const i of seaCells) {
    if (seas.length >= 3 || opts.seas === false) break;
    const x = (i % cw + 0.5) * cs, y = (((i / cw) | 0) + 0.5) * cs;
    if (seas.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < Math.min(W, H) * 0.35)) continue;
    if (tryPlace(namer.sea().toUpperCase(), 1, 'sea', [[x, y], [x, y - 20], [x, y + 20]])) seas.push([x, y]);
  }
  // settlements first (most important), then dungeons
  const order = world.objects.filter(o => NAMED[o.type] || fixed.has(o.id)).sort((a, b) => (fixed.has(b.id) - fixed.has(a.id)) || ((NAMED[a.type] === 'dungeon') - (NAMED[b.type] === 'dungeon')));
  let caveN = 0;
  for (const o of order) {
    const kind = NAMED[o.type] || 'dungeon';
    if (fixed.has(o.id)) {
      if (fixed.get(o.id) == null) continue;
    } else {
      if (o.type === 'cave' || o.type === 'ruins') continue;
      if (kind === 'dungeon' && (caveN++ % 3) === 2) continue;
    }
    const text = fixed.has(o.id) ? fixed.get(o.id) : kind === 'castle' ? namer.castle() : kind === 'town' ? namer.town() : namer.dungeon(o.type);
    const sp = SPRITES[o.type], tw = textWidth(text);
    const cx = o.x, top = o.y - sp.ay, mid = top + sp.h / 2;
    tryPlace(text, 1, kind === 'dungeon' ? 'red' : 'white', [
      [cx, o.y + 6], [cx, top - 5], [cx + sp.w / 2 + tw / 2 + 4, mid], [cx - sp.w / 2 - tw / 2 - 4, mid],
      [cx, o.y + 14], [cx, top - 13],
    ], o);
  }

  return world;
}
