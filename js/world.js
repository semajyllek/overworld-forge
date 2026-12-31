// World data: per-pixel class layers + sparse object stamps + pixel overrides.
import { G, C } from './palette.js';

export class World {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.ground = new Uint8Array(w * h);      // G.*
    this.cover = new Uint8Array(w * h);       // C.*
    this.paint = new Uint32Array(w * h);      // pixel overrides (0 = none)
    this.objects = [];                        // {id, type, x, y}  (x,y = sprite anchor: bottom-centre)
    this.labels = [];                         // {id, text, x, y, size, style}  (x,y = centre)
    this.nextId = 1;
    this.seed = 1;
    this.meta = {};
  }
  idx(x, y) { return y * this.w + x; }
  inb(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  isLand(x, y) { return this.ground[y * this.w + x] !== G.WATER; }

  addObject(type, x, y) {
    const o = { id: this.nextId++, type, x: x | 0, y: y | 0 };
    this.objects.push(o);
    return o;
  }
  addLabel(text, x, y, size = 1, style = 'white') {
    const l = { id: this.nextId++, text, x: Math.round(x), y: Math.round(y), size, style };
    this.labels.push(l);
    return l;
  }
  clear() {
    this.ground.fill(G.WATER); this.cover.fill(C.NONE); this.paint.fill(0); this.objects = []; this.labels = [];
  }

  // Snapshot a rectangle of layers (for undo)
  snapRect(x0, y0, x1, y1) {
    x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(this.w, x1 | 0); y1 = Math.min(this.h, y1 | 0);
    const rw = Math.max(0, x1 - x0), rh = Math.max(0, y1 - y0);
    const g = new Uint8Array(rw * rh), c = new Uint8Array(rw * rh), p = new Uint32Array(rw * rh);
    for (let y = 0; y < rh; y++) {
      const s = (y0 + y) * this.w + x0;
      g.set(this.ground.subarray(s, s + rw), y * rw);
      c.set(this.cover.subarray(s, s + rw), y * rw);
      p.set(this.paint.subarray(s, s + rw), y * rw);
    }
    return { x0, y0, x1, y1, g, c, p, objects: this.objects.map(o => ({ ...o })) };
  }
  restoreRect(s) {
    const rw = s.x1 - s.x0, rh = s.y1 - s.y0;
    for (let y = 0; y < rh; y++) {
      const d = (s.y0 + y) * this.w + s.x0;
      this.ground.set(s.g.subarray(y * rw, y * rw + rw), d);
      this.cover.set(s.c.subarray(y * rw, y * rw + rw), d);
      this.paint.set(s.p.subarray(y * rw, y * rw + rw), d);
    }
    this.objects = s.objects.map(o => ({ ...o }));
  }
}

// ---- Serialization (RLE of byte layers, sparse paint) ----
function rle(arr) {
  const out = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i]; let n = 1;
    while (i + n < arr.length && arr[i + n] === v && n < 65535) n++;
    out.push(v, n); i += n;
  }
  return out;
}
function unrle(list, len, Type = Uint8Array) {
  const a = new Type(len); let p = 0;
  for (let i = 0; i < list.length; i += 2) { a.fill(list[i], p, p + list[i + 1]); p += list[i + 1]; }
  return a;
}
export function serialize(world, extra = {}) {
  const paint = [];
  for (let i = 0; i < world.paint.length; i++) if (world.paint[i]) paint.push(i, world.paint[i]);
  return JSON.stringify({
    format: 'overworld-forge', v: 1, w: world.w, h: world.h, seed: world.seed,
    ground: rle(world.ground), cover: rle(world.cover), paint,
    objects: world.objects.map(o => [o.type, o.x, o.y]),
    labels: world.labels.map(l => [l.text, l.x, l.y, l.size, l.style, l.obj == null ? -1 : world.objects.findIndex(o => o.id === l.obj)]), ...extra,
  });
}
export function deserialize(text) {
  const d = JSON.parse(text);
  if (d.format !== 'overworld-forge') throw new Error('Not an Overworld Forge map file');
  const w = new World(d.w, d.h);
  w.seed = d.seed || 1;
  w.ground = unrle(d.ground, d.w * d.h);
  w.cover = unrle(d.cover, d.w * d.h);
  for (let i = 0; i < d.paint.length; i += 2) w.paint[d.paint[i]] = d.paint[i + 1] >>> 0;
  for (const [t, x, y] of d.objects) w.addObject(t, x, y);
  for (const [t, x, y, sz, st, oi] of d.labels || []) { const l = w.addLabel(t, x, y, sz, st); if (oi >= 0 && w.objects[oi]) l.obj = w.objects[oi].id; }
  return { world: w, data: d };
}
