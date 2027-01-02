// Overworld Forge — UI / editor controller
import { World, serialize, deserialize } from './world.js';
import { compileTheme, THEME_NAMES, themeLabel, G, C, GROUND_INFO, COVER_INFO, toHex, rgb } from './palette.js';
import { renderRect } from './render.js';
import { generateWorld, autoBiome, nameWorld, ARCHETYPES } from './generate.js';
import { labelBounds, textWidth, drawLabel } from './labels.js';
import { iconCanvas } from './icons.js';
import { SPRITES, SPRITE_META, SPRITE_KEYS, spriteBounds } from './sprites.js';
import { vnoise, strToSeed } from './rng.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ------------------------------------------------------------------ state
const S = {
  mode: 'forge', tool: 'pan', prevTool: 'brush',
  material: { kind: 'ground', id: G.GRASS },
  brush: 14, organic: true, erase: 'features', stamp: 'town', pix: rgb('#f8e060'),
  grid: false, cliffs: true, labels: true, theme: 'classic',
  lblStyle: 'white', lblSize: 1,
  arch: 'classic', size: [1536, 1152],
  zoom: 1, ox: 0, oy: 0,
};
let world, pal = compileTheme(S.theme);
let mapCanvas, mapCtx, imgData, out;
const view = $('#view'), vctx = view.getContext('2d');
const mini = $('#minimap'), mctx = mini.getContext('2d');
let miniBase = document.createElement('canvas');

// ------------------------------------------------------------------ rendering
let dirty = null;            // pending small dirty rect
let strips = [];             // pending full-render strips
let needDraw = true, rafId = 0;

let lblBig, lblSmall, lblImgBig, lblImgSmall, labelsDirty = true;
function setWorld(w) {
  world = w;
  for (const k of ['big', 'small']) {
    const c = document.createElement('canvas'); c.width = w.w; c.height = w.h;
    const img = c.getContext('2d').createImageData(w.w, w.h);
    if (k === 'big') { lblBig = c; lblImgBig = img; } else { lblSmall = c; lblImgSmall = img; }
  }
  labelsDirty = true;
  mapCanvas = document.createElement('canvas');
  mapCanvas.width = w.w; mapCanvas.height = w.h;
  mapCtx = mapCanvas.getContext('2d');
  imgData = mapCtx.createImageData(w.w, w.h);
  out = new Uint32Array(imgData.data.buffer);
  const mw = 200, mh = Math.round(200 * w.h / w.w);
  mini.width = mw; mini.height = mh; mini.style.width = mw + 'px'; mini.style.height = mh + 'px';
  miniBase.width = mw; miniBase.height = mh;
  fullRender();
}
function fullRender() {
  strips = []; labelsDirty = true;
  const STRIP = 144;
  for (let y = 0; y < world.h; y += STRIP) strips.push([0, y, world.w, Math.min(world.h, y + STRIP)]);
  dirty = null;
  renderT0 = performance.now();
  kick();
}
let renderT0 = 0;
function markDirty(x0, y0, x1, y1) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(world.w, Math.ceil(x1)); y1 = Math.min(world.h, Math.ceil(y1));
  if (x1 <= x0 || y1 <= y0) return;
  if (!dirty) dirty = [x0, y0, x1, y1];
  else { dirty[0] = Math.min(dirty[0], x0); dirty[1] = Math.min(dirty[1], y0); dirty[2] = Math.max(dirty[2], x1); dirty[3] = Math.max(dirty[3], y1); }
  kick();
}
function kick() { needDraw = true; if (!rafId) rafId = requestAnimationFrame(frame); }
let miniTimer = 0;
function frame() {
  rafId = 0;
  const t0 = performance.now();
  let changed = false;
  if (dirty) {
    const [x0, y0, x1, y1] = dirty; dirty = null;
    renderRect(world, pal, out, x0, y0, x1, y1, { cliffs: S.cliffs, labels: false });
    mapCtx.putImageData(imgData, 0, 0, x0, y0, x1 - x0, y1 - y0);
    changed = true;
  }
  while (strips.length && performance.now() - t0 < 26) {
    const [x0, y0, x1, y1] = strips.shift();
    renderRect(world, pal, out, x0, y0, x1, y1, { cliffs: S.cliffs, labels: false });
    mapCtx.putImageData(imgData, 0, 0, x0, y0, x1 - x0, y1 - y0);
    changed = true;
    if (!strips.length) {
      $('#stTime').textContent = `render ${Math.round(performance.now() - renderT0)}ms`;
      $('#busy').hidden = true;
    }
  }
  if (labelsDirty) { rebuildLabels(); scheduleAutosave(); }
  if (changed) { clearTimeout(miniTimer); miniTimer = setTimeout(updateMiniBase, strips.length ? 60 : 180); scheduleAutosave(); }
  draw();
  if (strips.length || dirty) kick();
}

function draw() {
  needDraw = false;
  placeLabelEditor();
  const dpr = window.devicePixelRatio || 1;
  const cw = Math.round(view.clientWidth * dpr), ch = Math.round(view.clientHeight * dpr);
  if (view.width !== cw || view.height !== ch) { view.width = cw; view.height = ch; }
  const z = S.zoom * dpr;
  vctx.setTransform(1, 0, 0, 1, 0, 0);
  vctx.clearRect(0, 0, cw, ch);
  vctx.imageSmoothingEnabled = z < 1;
  vctx.imageSmoothingQuality = 'high';
  vctx.drawImage(mapCanvas, -S.ox * z, -S.oy * z, world.w * z, world.h * z);
  if (S.labels) {
    vctx.drawImage(lblBig, -S.ox * z, -S.oy * z, world.w * z, world.h * z);
    if (S.zoom >= 0.9) vctx.drawImage(lblSmall, -S.ox * z, -S.oy * z, world.w * z, world.h * z);
  }
  // map frame
  vctx.strokeStyle = '#efe7d6'; vctx.lineWidth = 2 * dpr;
  vctx.strokeRect(-S.ox * z - dpr, -S.oy * z - dpr, world.w * z + 2 * dpr, world.h * z + 2 * dpr);

  // grid
  if (S.grid && z >= 2) {
    const x0 = Math.max(0, Math.floor(S.ox / 16) * 16), y0 = Math.max(0, Math.floor(S.oy / 16) * 16);
    const x1 = Math.min(world.w, S.ox + cw / z), y1 = Math.min(world.h, S.oy + ch / z);
    vctx.beginPath();
    for (let x = x0; x <= x1; x += 16) { const sx = Math.round((x - S.ox) * z) + 0.5; vctx.moveTo(sx, Math.max(0, -S.oy * z)); vctx.lineTo(sx, Math.min(ch, (world.h - S.oy) * z)); }
    for (let y = y0; y <= y1; y += 16) { const sy = Math.round((y - S.oy) * z) + 0.5; vctx.moveTo(Math.max(0, -S.ox * z), sy); vctx.lineTo(Math.min(cw, (world.w - S.ox) * z), sy); }
    vctx.strokeStyle = 'rgba(255,255,255,.22)'; vctx.lineWidth = 1; vctx.stroke();
  }
  drawOverlay(z, dpr);
  drawMini();
}

function drawOverlay(z, dpr) {
  const toS = (mx, my) => [(mx - S.ox) * z, (my - S.oy) * z];
  // lasso path
  if (drag && drag.kind === 'lasso' && drag.pts.length > 1) {
    vctx.beginPath();
    drag.pts.forEach(([x, y], i) => { const [sx, sy] = toS(x, y); i ? vctx.lineTo(sx, sy) : vctx.moveTo(sx, sy); });
    vctx.closePath();
    vctx.fillStyle = 'rgba(243,196,94,.18)'; vctx.fill();
    vctx.setLineDash([6 * dpr, 4 * dpr]); vctx.lineWidth = 2 * dpr; vctx.strokeStyle = '#17141f'; vctx.stroke();
    vctx.lineDashOffset = 5 * dpr; vctx.strokeStyle = '#f3c45e'; vctx.stroke();
    vctx.setLineDash([]); vctx.lineDashOffset = 0;
  }
  if (!cursor.in) return;
  const [cx, cy] = toS(cursor.x, cursor.y);
  const t = activeTool();
  if (t === 'brush' || t === 'erase' || t === 'naturalize') {
    const r = S.brush / 2 * z;
    vctx.beginPath(); vctx.arc(cx, cy, Math.max(2, r), 0, Math.PI * 2);
    vctx.lineWidth = 3 * dpr; vctx.strokeStyle = '#17141f'; vctx.stroke();
    vctx.lineWidth = 1.5 * dpr; vctx.strokeStyle = t === 'erase' ? '#ef7b6c' : t === 'naturalize' ? '#86d0bf' : '#f3c45e'; vctx.stroke();
  } else if (t === 'pixel' || t === 'pick') {
    const px = Math.floor(cursor.x), py = Math.floor(cursor.y);
    const [sx, sy] = toS(px, py);
    vctx.lineWidth = 2 * dpr; vctx.strokeStyle = '#17141f'; vctx.strokeRect(sx - 1, sy - 1, z + 2, z + 2);
    vctx.strokeStyle = '#efe7d6'; vctx.lineWidth = 1 * dpr; vctx.strokeRect(sx, sy, z, z);
  } else if (t === 'stamp' && !(drag && drag.kind === 'move')) {
    const hit = objectAt(cursor.x, cursor.y);
    if (hit) {
      const b = spriteBounds(hit); const [sx, sy] = toS(b.x0, b.y0);
      vctx.lineWidth = 2 * dpr; vctx.strokeStyle = '#f3c45e'; vctx.strokeRect(sx, sy, (b.x1 - b.x0) * z, (b.y1 - b.y0) * z);
    } else {
      const s = SPRITES[S.stamp], c = spriteCanvas(S.stamp);
      const ox = Math.floor(cursor.x) - s.ax, oy = Math.floor(cursor.y) + Math.floor(s.h / 2) - s.ay;
      const [sx, sy] = toS(ox, oy);
      vctx.globalAlpha = 0.75; vctx.imageSmoothingEnabled = false;
      vctx.drawImage(c, sx, sy, s.w * z, s.h * z);
      vctx.globalAlpha = 1;
    }
  } else if (t === 'lasso' && !drag) {
    vctx.beginPath(); vctx.arc(cx, cy, 4 * dpr, 0, Math.PI * 2); vctx.fillStyle = '#f3c45e'; vctx.fill();
  }
}

function updateMiniBase() {
  const c = miniBase.getContext('2d');
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.clearRect(0, 0, miniBase.width, miniBase.height);
  c.drawImage(mapCanvas, 0, 0, miniBase.width, miniBase.height);
  drawMini();
}
function drawMini() {
  mctx.clearRect(0, 0, mini.width, mini.height);
  mctx.drawImage(miniBase, 0, 0);
  const s = mini.width / world.w;
  const vw = view.clientWidth / S.zoom, vh = view.clientHeight / S.zoom;
  mctx.lineWidth = 2; mctx.strokeStyle = '#17141f';
  mctx.strokeRect(S.ox * s + 1, S.oy * s + 1, vw * s, vh * s);
  mctx.strokeStyle = '#f3c45e';
  mctx.strokeRect(S.ox * s, S.oy * s, vw * s, vh * s);
  // only shown when switched on, and only once part of the map is off-screen
  const whole = S.ox <= 0.5 && S.oy <= 0.5 && S.ox + vw >= world.w - 0.5 && S.oy + vh >= world.h - 0.5;
  mini.hidden = !S.minimap || whole;
}

// ------------------------------------------------------------------ view
const ZOOMS = [0.2, 0.25, 1 / 3, 0.5, 2 / 3, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
function fit() {
  const vw = view.clientWidth, vh = view.clientHeight;
  const z = Math.min((vw - 40) / world.w, (vh - 40) / world.h);
  S.zoom = z;
  S.ox = (world.w - vw / z) / 2; S.oy = (world.h - vh / z) / 2;
  S.fitKey = fitKey();
  updZoom(); kick();
}
// the view stays centred through window resizes until you pan or zoom yourself
function fitKey() { return S.zoom + ',' + S.ox + ',' + S.oy + ',' + (world && world.w); }
function refitIfFitted() { if (world && (!S.fitKey || S.fitKey === fitKey())) fit(); }
function zoomAt(sx, sy, dir) {
  const mx = S.ox + sx / S.zoom, my = S.oy + sy / S.zoom;
  let z;
  if (dir > 0) z = ZOOMS.find(v => v > S.zoom * 1.001) ?? ZOOMS[ZOOMS.length - 1];
  else z = [...ZOOMS].reverse().find(v => v < S.zoom * 0.999) ?? ZOOMS[0];
  S.zoom = z;
  S.ox = mx - sx / z; S.oy = my - sy / z;
  updZoom(); kick();
}
function updZoom() { $('#stZoom').textContent = Math.round(S.zoom * 100) + '%'; }
function toMap(e) {
  const r = view.getBoundingClientRect();
  return [S.ox + (e.clientX - r.left) / S.zoom, S.oy + (e.clientY - r.top) / S.zoom];
}

// ------------------------------------------------------------------ history (block-based undo)
const BLK = 64;
const history = {
  undo: [], redo: [], cur: null,
  begin(label) { this.cur = { label, blocks: new Map(), objs: world.objects.map(o => ({ ...o })), labs: world.labels.map(l => ({ ...l })) }; },
  touch(x0, y0, x1, y1) {
    if (!this.cur) return;
    const bx0 = Math.max(0, Math.floor(x0 / BLK)), by0 = Math.max(0, Math.floor(y0 / BLK));
    const bx1 = Math.min(Math.ceil(world.w / BLK) - 1, Math.floor((x1 - 1) / BLK)), by1 = Math.min(Math.ceil(world.h / BLK) - 1, Math.floor((y1 - 1) / BLK));
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) {
      const k = by * 10000 + bx;
      if (this.cur.blocks.has(k)) continue;
      this.cur.blocks.set(k, world.snapRect(bx * BLK, by * BLK, bx * BLK + BLK, by * BLK + BLK));
    }
  },
  end() {
    if (!this.cur) return;
    const c = this.cur; this.cur = null;
    const objChanged = JSON.stringify(c.objs) !== JSON.stringify(world.objects) || JSON.stringify(c.labs) !== JSON.stringify(world.labels);
    if (!c.blocks.size && !objChanged) return;
    c.bytes = c.blocks.size * BLK * BLK * 6 + 2048;
    this.undo.push(c);
    let total = this.undo.reduce((a, e) => a + e.bytes, 0);
    while ((this.undo.length > 80 || total > 160e6) && this.undo.length > 1) total -= this.undo.shift().bytes;
    this.redo = [];
    updHistBtns();
    scheduleAutosave();
  },
  swap(from, to) {
    const e = from.pop(); if (!e) return;
    const back = { label: e.label, blocks: new Map(), objs: world.objects.map(o => ({ ...o })), labs: world.labels.map(l => ({ ...l })) };
    for (const [k, snap] of e.blocks) {
      back.blocks.set(k, world.snapRect(snap.x0, snap.y0, snap.x1, snap.y1));
      const objs = world.objects; world.restoreRect(snap); world.objects = objs;
      markDirty(snap.x0 - 30, snap.y0 - 30, snap.x1 + 30, snap.y1 + 30);
    }
    const changedObjs = [...world.objects, ...e.objs];
    world.objects = e.objs.map(o => ({ ...o }));
    world.nextId = Math.max(world.nextId, ...world.objects.map(o => o.id + 1), 1);
    for (const o of changedObjs) { const b = spriteBounds(o); markDirty(b.x0 - 2, b.y0 - 2, b.x1 + 2, b.y1 + 2); }
    const changedLabs = [...world.labels, ...e.labs];
    world.labels = e.labs.map(l => ({ ...l }));
    world.nextId = Math.max(world.nextId, ...world.labels.map(l => l.id + 1), 1);
    for (const l of changedLabs) markLabel(l);
    back.bytes = e.bytes;
    to.push(back);
    if (e.blocks.size > 200) fullRender();
    updHistBtns();
    scheduleAutosave();
    toast((from === this.undo ? 'Undo: ' : 'Redo: ') + e.label);
  },
  reset() { this.undo = []; this.redo = []; this.cur = null; updHistBtns(); },
};
function updHistBtns() { $('#undoBtn').disabled = !history.undo.length; $('#redoBtn').disabled = !history.redo.length; }

// ------------------------------------------------------------------ editing primitives
function organicR(x, y, r) { return S.organic && r >= 3 ? r * (1 + (vnoise(x / 5, y / 5, 991) - 0.5) * 0.55) : r; }
function applyMaterial(i, alt) {
  const m = S.material;
  if (m.kind === 'ground') {
    world.ground[i] = alt ? G.WATER : m.id;
    world.cover[i] = C.NONE;
  } else {
    if (alt || m.id === C.NONE) { world.cover[i] = C.NONE; return; }
    if (world.ground[i] === G.WATER) world.ground[i] = (m.id === C.PINE || m.id === C.SNOWPEAK) ? G.SNOW : G.GRASS;
    world.cover[i] = m.id;
  }
}
function dab(mx, my, alt) {
  const r = Math.max(0.5, S.brush / 2), R = Math.ceil(r * 1.3) + 1;
  const x0 = Math.floor(mx - R), y0 = Math.floor(my - R), x1 = Math.ceil(mx + R), y1 = Math.ceil(my + R);
  history.touch(x0, y0, x1, y1);
  const W = world.w, H = world.h, t = activeTool();
  if (t === 'erase' && S.erase === 'features') {
    const before = world.objects.length;
    world.objects = world.objects.filter(o => {
      const b = spriteBounds(o);
      const nx = Math.max(b.x0, Math.min(mx, b.x1)), ny = Math.max(b.y0, Math.min(my, b.y1));
      const hit = Math.hypot(nx - mx, ny - my) <= r;
      if (hit) markDirty(b.x0 - 2, b.y0 - 2, b.x1 + 2, b.y1 + 2);
      return !hit;
    });
    dropOrphans();
    world.labels = world.labels.filter(l => {
      if ((l.size || 1) < 2 && S.zoom < 0.9 && l.obj == null) return true; // hidden at this zoom: leave it alone
      const b = labelBounds(l);
      const nx = Math.max(b.x0, Math.min(mx, b.x1)), ny = Math.max(b.y0, Math.min(my, b.y1));
      const hit = Math.hypot(nx - mx, ny - my) <= r;
      if (hit) markLabel(l);
      return !hit;
    });
    return world.objects.length !== before;
  }
  for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
    const d = Math.hypot(x + 0.5 - mx, y + 0.5 - my);
    if (d > organicR(x, y, r)) continue;
    const i = y * W + x;
    if (t === 'erase') {
      if (S.erase === 'cover') world.cover[i] = C.NONE;
      else if (S.erase === 'pixels') world.paint[i] = 0;
      else if (S.erase === 'sea') { world.ground[i] = G.WATER; world.cover[i] = C.NONE; world.paint[i] = 0; }
    } else applyMaterial(i, alt);
  }
  markDirty(x0 - 28, y0 - 28, x1 + 28, y1 + 28);
}
let natSeed = 1;
function natDab(mx, my) {
  const r = Math.max(2, S.brush / 2), A = Math.max(2.5, Math.min(7, r * 0.3)), R = Math.ceil(r + A + 2);
  const x0 = Math.max(0, Math.floor(mx - R)), y0 = Math.max(0, Math.floor(my - R));
  const x1 = Math.min(world.w, Math.ceil(mx + R)), y1 = Math.min(world.h, Math.ceil(my + R));
  history.touch(x0, y0, x1, y1);
  naturalizeRect(x0, y0, x1, y1, (x, y) => { const d = Math.hypot(x - mx, y - my) / r; return d < 1 ? 1 - d * d : 0; }, A, natSeed++);
  markDirty(x0 - 28, y0 - 28, x1 + 28, y1 + 28);
}
// domain-warp class layers inside a rect: organic, hand-wobbled borders
function naturalizeRect(x0, y0, x1, y1, weight, A, seed) {
  const W = world.w, rw = x1 - x0, rh = y1 - y0;
  const g = new Uint8Array(rw * rh), c = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) { g.set(world.ground.subarray((y0 + y) * W + x0, (y0 + y) * W + x1), y * rw); c.set(world.cover.subarray((y0 + y) * W + x0, (y0 + y) * W + x1), y * rw); }
  // protect narrow water (rivers, straits): water with land within 4px on opposite sides
  const thin = new Uint8Array(rw * rh);
  const landAt = (x, y) => x >= 0 && y >= 0 && x < rw && y < rh && g[y * rw + x] !== G.WATER;
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    if (g[y * rw + x] !== G.WATER) continue;
    let l = 0, r = 0, u = 0, d = 0;
    for (let k = 1; k <= 4; k++) { l ||= landAt(x - k, y); r ||= landAt(x + k, y); u ||= landAt(x, y - k); d ||= landAt(x, y + k); }
    if ((l && r) || (u && d)) for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) { const X = x + ox, Y = y + oy; if (X >= 0 && Y >= 0 && X < rw && Y < rh) thin[Y * rw + X] = 1; }
  }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (thin[(y - y0) * rw + (x - x0)]) continue;
    const w = weight(x, y); if (w <= 0) continue;
    const a = A * w;
    const ox = ((vnoise(x / 4.5, y / 4.5, seed) - 0.5) * 2 + (vnoise(x / 1.8, y / 1.8, seed + 7) - 0.5) * 0.6) * a;
    const oy = ((vnoise(x / 4.5 + 50, y / 4.5, seed + 1) - 0.5) * 2 + (vnoise(x / 1.8, y / 1.8 + 30, seed + 8) - 0.5) * 0.6) * a;
    const sx = Math.round(x + ox) - x0, sy = Math.round(y + oy) - y0;
    if (sx < 0 || sy < 0 || sx >= rw || sy >= rh) continue;
    const i = y * W + x, j = sy * rw + sx;
    if (thin[j]) continue;
    world.ground[i] = g[j]; world.cover[i] = c[j];
  }
}
function strokeLine(ax, ay, bx, by, fn) {
  const d = Math.hypot(bx - ax, by - ay), step = Math.max(0.5, S.brush / 5);
  const n = Math.max(1, Math.ceil(d / step));
  for (let k = 1; k <= n; k++) fn(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
}
function pixelLine(ax, ay, bx, by, val) {
  ax = Math.floor(ax); ay = Math.floor(ay); bx = Math.floor(bx); by = Math.floor(by);
  const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay), sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
  let err = dx + dy;
  while (true) {
    if (world.inb(ax, ay)) { history.touch(ax, ay, ax + 1, ay + 1); world.paint[ay * world.w + ax] = val; markDirty(ax, ay, ax + 1, ay + 1); }
    if (ax === bx && ay === by) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; ax += sx; }
    if (e2 <= dx) { err += dx; ay += sy; }
  }
}
function lassoFill(pts, alt) {
  if (pts.length < 3) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = 6;
  x0 = Math.max(0, Math.floor(x0) - pad); y0 = Math.max(0, Math.floor(y0) - pad);
  x1 = Math.min(world.w, Math.ceil(x1) + pad); y1 = Math.min(world.h, Math.ceil(y1) + pad);
  const rw = x1 - x0, rh = y1 - y0;
  const mask = new Uint8Array(rw * rh);
  // scanline even-odd
  for (let y = 0; y < rh; y++) {
    const py = y0 + y + 0.5, xs = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > py) !== (yj > py)) xs.push(xi + (py - yi) * (xj - xi) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5 - x0)), b = Math.min(rw - 1, Math.floor(xs[k + 1] - 0.5 - x0));
      for (let x = a; x <= b; x++) mask[y * rw + x] = 1;
    }
  }
  history.begin(alt ? 'Lasso sea' : 'Lasso ' + materialName());
  history.touch(x0, y0, x1, y1);
  const s = natSeed++;
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    let sx = x, sy = y;
    if (S.organic) {
      const X = x + x0, Y = y + y0;
      sx = Math.round(x + (vnoise(X / 6, Y / 6, s) - 0.5) * 7 + (vnoise(X / 2, Y / 2, s + 3) - 0.5) * 1.5);
      sy = Math.round(y + (vnoise(X / 6 + 40, Y / 6, s + 1) - 0.5) * 7 + (vnoise(X / 2, Y / 2 + 20, s + 4) - 0.5) * 1.5);
      if (sx < 0 || sy < 0 || sx >= rw || sy >= rh) continue;
    }
    if (mask[sy * rw + sx]) applyMaterial((y + y0) * world.w + x + x0, alt);
  }
  history.end();
  markDirty(x0 - 28, y0 - 28, x1 + 28, y1 + 28);
}
function floodFill(mx, my, alt) {
  const x = Math.floor(mx), y = Math.floor(my);
  if (!world.inb(x, y)) return;
  const W = world.w, H = world.h, m = S.material;
  const byCover = m.kind === 'cover';
  const i0 = y * W + x;
  const g0 = world.ground[i0], c0 = world.cover[i0];
  const land0 = g0 !== G.WATER;
  const same = byCover ? (i) => world.cover[i] === c0 && (world.ground[i] !== G.WATER) === land0 : (i) => world.ground[i] === g0;
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
  let sp = 0; stack[sp++] = i0; seen[i0] = 1;
  let bx0 = x, by0 = y, bx1 = x, by1 = y;
  const cells = [];
  while (sp) {
    const c = stack[--sp]; cells.push(c);
    const cx = c % W, cy = (c / W) | 0;
    if (cx < bx0) bx0 = cx; if (cx > bx1) bx1 = cx; if (cy < by0) by0 = cy; if (cy > by1) by1 = cy;
    if (cx > 0 && !seen[c - 1] && same(c - 1)) { seen[c - 1] = 1; stack[sp++] = c - 1; }
    if (cx < W - 1 && !seen[c + 1] && same(c + 1)) { seen[c + 1] = 1; stack[sp++] = c + 1; }
    if (cy > 0 && !seen[c - W] && same(c - W)) { seen[c - W] = 1; stack[sp++] = c - W; }
    if (cy < H - 1 && !seen[c + W] && same(c + W)) { seen[c + W] = 1; stack[sp++] = c + W; }
  }
  history.begin('Fill ' + (alt ? 'sea' : materialName()));
  history.touch(bx0, by0, bx1 + 1, by1 + 1);
  for (const c of cells) applyMaterial(c, alt);
  history.end();
  markDirty(bx0 - 28, by0 - 28, bx1 + 29, by1 + 29);
}
function objectAt(mx, my) {
  for (let k = world.objects.length - 1; k >= 0; k--) {
    const o = world.objects[k], b = spriteBounds(o);
    if (mx >= b.x0 && mx < b.x1 - 1 && my >= b.y0 && my < b.y1 - 1) {
      const s = SPRITES[o.type];
      const sx = Math.floor(mx) - (o.x - s.ax), sy = Math.floor(my) - (o.y - s.ay);
      if (sx >= 0 && sy >= 0 && sx < s.w && sy < s.h && s.px[sy * s.w + sx]) return o;
    }
  }
  return null;
}
function labelAt(mx, my) {
  if (!S.labels) return null;
  for (let k = world.labels.length - 1; k >= 0; k--) {
    const l = world.labels[k], b = labelBounds(l);
    if ((l.size || 1) < 2 && S.zoom < 0.9) continue;
    if (mx >= b.x0 - 1 && mx < b.x1 + 1 && my >= b.y0 - 1 && my < b.y1 + 1) return l;
  }
  return null;
}
function dropOrphans() {
  const ids = new Set(world.objects.map(o => o.id));
  const n = world.labels.length;
  world.labels = world.labels.filter(l => l.obj == null || ids.has(l.obj));
  if (world.labels.length !== n) markLabel();
}
function markLabel() { labelsDirty = true; kick(); }
function rebuildLabels() {
  labelsDirty = false;
  const W = world.w, H = world.h;
  const bb = new Uint32Array(lblImgBig.data.buffer), sb = new Uint32Array(lblImgSmall.data.buffer);
  bb.fill(0); sb.fill(0);
  for (const l of world.labels) drawLabel((l.size || 1) >= 2 ? bb : sb, W, l, 0, 0, W, H);
  lblBig.getContext('2d').putImageData(lblImgBig, 0, 0);
  lblSmall.getContext('2d').putImageData(lblImgSmall, 0, 0);
}

// inline label editor
const lblEdit = $('#lblEdit');
let editing = null; // { label|null, x, y }
function openLabelEditor(label, mx, my) {
  closeLabelEditor(false);
  editing = { label, x: label ? label.x : Math.round(mx), y: label ? label.y : Math.round(my) };
  if (label) { S.lblStyle = label.style; S.lblSize = label.size; syncLabelSegs(); }
  lblEdit.value = label ? label.text : '';
  lblEdit.hidden = false;
  placeLabelEditor();
  setTimeout(() => { lblEdit.focus(); lblEdit.select(); }, 0);
}
function placeLabelEditor() {
  if (!editing) return;
  lblEdit.style.left = ((editing.x - S.ox) * S.zoom) + 'px';
  lblEdit.style.top = ((editing.y - S.oy) * S.zoom) + 'px';
}
function closeLabelEditor(commit) {
  if (!editing) return;
  const ed = editing; editing = null;
  lblEdit.hidden = true;
  if (!commit) return;
  const text = lblEdit.value.trim().slice(0, 32);
  history.begin(ed.label ? 'Edit label' : 'Add label');
  if (ed.label) {
    markLabel(ed.label);
    if (!text) world.labels = world.labels.filter(l => l !== ed.label);
    else { ed.label.text = text; ed.label.style = S.lblStyle; ed.label.size = S.lblSize; markLabel(ed.label); }
  } else if (text) {
    const l = world.addLabel(text, ed.x, ed.y, S.lblSize, S.lblStyle); markLabel(l);
  }
  history.end();
  view.focus?.();
}
lblEdit.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Enter') closeLabelEditor(true);
  if (e.key === 'Escape') closeLabelEditor(false);
});
lblEdit.addEventListener('blur', () => closeLabelEditor(true));
function syncLabelSegs() {
  $$('#lblStyleSeg button').forEach(b => b.classList.toggle('on', b.dataset.style === S.lblStyle));
  $$('#lblSizeSeg button').forEach(b => b.classList.toggle('on', +b.dataset.size === S.lblSize));
}

function clearCanopy(o) {
  const s = SPRITES[o.type];
  const rx = s.w / 2 + 3, ry = s.h / 2 + 3, cy = o.y - s.h / 2 + 1;
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(o.x - rx); x <= Math.ceil(o.x + rx); x++) {
    if (!world.inb(x, y)) continue;
    const q = ((x - o.x) / rx) ** 2 + ((y - cy) / ry) ** 2 + (vnoise(x / 2, y / 2, 5) - 0.5) * 0.4;
    if (q <= 1) world.cover[y * world.w + x] = C.NONE;
  }
}
function placeStamp(mx, my, keepCanopy) {
  const s = SPRITES[S.stamp];
  const px = Math.floor(mx), py = Math.floor(my) + Math.floor(s.h / 2);
  history.begin('Place ' + SPRITE_META[S.stamp].name);
  const o = { id: 0, type: S.stamp, x: px, y: py };
  const b = spriteBounds(o);
  history.touch(b.x0 - 6, b.y0 - 6, b.x1 + 6, b.y1 + 6);
  const meta = SPRITE_META[S.stamp];
  if (!keepCanopy && !meta.water && meta.cat !== 'Vessels') clearCanopy(o);
  world.addObject(S.stamp, px, py);
  history.end();
  markDirty(b.x0 - 34, b.y0 - 34, b.x1 + 34, b.y1 + 34);
}
function materialName() {
  const m = S.material;
  return (m.kind === 'ground' ? GROUND_INFO[m.id] : COVER_INFO[m.id]).name;
}

// ------------------------------------------------------------------ pointer handling
let drag = null, spaceDown = false;
const cursor = { x: 0, y: 0, in: false };
function activeTool() { return spaceDown ? 'pan' : S.tool; }

view.addEventListener('contextmenu', e => e.preventDefault());
view.addEventListener('pointerdown', e => {
  view.setPointerCapture(e.pointerId);
  const [mx, my] = toMap(e);
  const t = activeTool();
  const alt = e.button === 2;
  if (e.button === 1 || t === 'pan') { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: S.ox, oy: S.oy }; view.style.cursor = 'grabbing'; return; }
  switch (t) {
    case 'brush': case 'erase':
      history.begin(t === 'erase' ? 'Erase ' + S.erase : 'Paint ' + (alt ? 'sea/clear' : materialName()));
      drag = { kind: 'paint', lx: mx, ly: my, alt }; dab(mx, my, alt); break;
    case 'naturalize':
      history.begin('Naturalize'); drag = { kind: 'nat', lx: mx, ly: my }; natDab(mx, my); break;
    case 'lasso': drag = { kind: 'lasso', pts: [[mx, my]], alt }; break;
    case 'fill': floodFill(mx, my, alt); break;
    case 'text': {
      const hit = labelAt(mx, my);
      if (alt) {
        if (hit) { history.begin('Delete label'); markLabel(hit); world.labels = world.labels.filter(l => l !== hit); history.end(); }
      } else if (hit) {
        history.begin('Move label');
        drag = { kind: 'label', l: hit, dx: hit.x - mx, dy: hit.y - my, sx: e.clientX, sy: e.clientY, moved: false };
      } else openLabelEditor(null, mx, my);
      break;
    }
    case 'stamp': {
      const hit = objectAt(mx, my);
      if (alt) {
        if (hit) { history.begin('Remove ' + SPRITE_META[hit.type].name); world.objects = world.objects.filter(o => o !== hit); dropOrphans(); history.end(); const b = spriteBounds(hit); markDirty(b.x0 - 2, b.y0 - 2, b.x1 + 2, b.y1 + 2); }
      } else if (hit) {
        history.begin('Move ' + SPRITE_META[hit.type].name);
        drag = { kind: 'move', o: hit, dx: hit.x - mx, dy: hit.y - my };
      } else placeStamp(mx, my, e.altKey);
      break;
    }
    case 'pixel':
      history.begin(alt ? 'Restore pixels' : 'Pixel paint');
      drag = { kind: 'pixel', lx: mx, ly: my, val: alt ? 0 : S.pix };
      pixelLine(mx, my, mx, my, drag.val); break;
    case 'pick': {
      const x = Math.floor(mx), y = Math.floor(my);
      if (world.inb(x, y)) { setPix(out[y * world.w + x]); setTool('pixel'); }
      break;
    }
  }
  kick();
});
view.addEventListener('pointermove', e => {
  const [mx, my] = toMap(e);
  cursor.x = mx; cursor.y = my; cursor.in = true;
  updStatus(mx, my);
  if (drag) {
    switch (drag.kind) {
      case 'pan':
        S.ox = drag.ox - (e.clientX - drag.sx) / S.zoom; S.oy = drag.oy - (e.clientY - drag.sy) / S.zoom; break;
      case 'paint':
        strokeLine(drag.lx, drag.ly, mx, my, (x, y) => dab(x, y, drag.alt)); drag.lx = mx; drag.ly = my; break;
      case 'nat':
        strokeLine(drag.lx, drag.ly, mx, my, (x, y) => natDab(x, y)); drag.lx = mx; drag.ly = my; break;
      case 'lasso': {
        const l = drag.pts[drag.pts.length - 1];
        if (Math.hypot(l[0] - mx, l[1] - my) * S.zoom > 3) drag.pts.push([mx, my]);
        break;
      }
      case 'move': {
        const o = drag.o, b0 = spriteBounds(o);
        history.touch(b0.x0, b0.y0, b0.x1, b0.y1);
        const nx = Math.round(mx + drag.dx), ny = Math.round(my + drag.dy);
        for (const l of world.labels) if (l.obj === o.id) { l.x += nx - o.x; l.y += ny - o.y; markLabel(); }
        o.x = nx; o.y = ny;
        const b1 = spriteBounds(o);
        markDirty(Math.min(b0.x0, b1.x0) - 2, Math.min(b0.y0, b1.y0) - 2, Math.max(b0.x1, b1.x1) + 2, Math.max(b0.y1, b1.y1) + 2);
        break;
      }
      case 'pixel':
        pixelLine(drag.lx, drag.ly, mx, my, drag.val); drag.lx = mx; drag.ly = my; break;
      case 'label': {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) break;
        drag.moved = true;
        markLabel(drag.l);
        drag.l.x = Math.round(mx + drag.dx); drag.l.y = Math.round(my + drag.dy);
        markLabel(drag.l);
        break;
      }
    }
  }
  kick();
});
function endDrag() {
  if (!drag) return;
  if (drag.kind === 'lasso') lassoFill(drag.pts, drag.alt);
  else if (drag.kind === 'label' && !drag.moved) { history.end(); const l = drag.l; drag = null; openLabelEditor(l); return; }
  else if (drag.kind !== 'pan') history.end();
  drag = null; view.style.cursor = cursorFor(); kick();
}
view.addEventListener('pointerup', endDrag);
view.addEventListener('pointercancel', endDrag);
view.addEventListener('pointerleave', () => { cursor.in = false; kick(); });
let wheelAcc = 0, wheelT = 0;
view.addEventListener('wheel', e => {
  e.preventDefault();
  const r = view.getBoundingClientRect();
  if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
    if (e.ctrlKey && Math.abs(e.deltaY) < 30) {
      // trackpad pinch: smooth zoom
      const mx = S.ox + (e.clientX - r.left) / S.zoom, my = S.oy + (e.clientY - r.top) / S.zoom;
      S.zoom = Math.max(0.15, Math.min(24, S.zoom * Math.exp(-e.deltaY * 0.01)));
      S.ox = mx - (e.clientX - r.left) / S.zoom; S.oy = my - (e.clientY - r.top) / S.zoom;
      updZoom(); kick();
    } else {
      // accumulate so trackpads/precision wheels step one level per notch, not per event
      wheelAcc += e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1);
      if (Math.abs(wheelAcc) >= 90) { zoomAt(e.clientX - r.left, e.clientY - r.top, wheelAcc < 0 ? 1 : -1); wheelAcc = 0; }
      clearTimeout(wheelT); wheelT = setTimeout(() => { wheelAcc = 0; }, 220);
    }
  } else { S.ox += e.deltaX / S.zoom; S.oy += e.deltaY / S.zoom; kick(); }
}, { passive: false });

function updStatus(mx, my) {
  const x = Math.floor(mx), y = Math.floor(my);
  if (!world.inb(x, y)) { $('#stPos').textContent = '—'; $('#stTerr').textContent = '—'; return; }
  $('#stPos').textContent = `${x},${y} · tile ${x >> 4},${y >> 4}`;
  const i = y * world.w + x;
  const g = GROUND_INFO[world.ground[i]].name, c = world.cover[i] ? ' + ' + COVER_INFO[world.cover[i]].name : '';
  const o = objectAt(mx, my), lb = labelAt(mx, my);
  $('#stTerr').textContent = lb ? '“' + lb.text + '”' : o ? SPRITE_META[o.type].name : g + c;
}

// minimap navigation
let miniDrag = false;
function miniNav(e) {
  const r = mini.getBoundingClientRect();
  const mx = (e.clientX - r.left) / r.width * world.w, my = (e.clientY - r.top) / r.height * world.h;
  S.ox = mx - view.clientWidth / S.zoom / 2; S.oy = my - view.clientHeight / S.zoom / 2; kick();
}
mini.addEventListener('pointerdown', e => { miniDrag = true; mini.setPointerCapture(e.pointerId); miniNav(e); });
mini.addEventListener('pointermove', e => { if (miniDrag) miniNav(e); });
mini.addEventListener('pointerup', () => { miniDrag = false; });

// ------------------------------------------------------------------ keyboard
const KEYS = { h: 'pan', b: 'brush', l: 'lasso', f: 'fill', n: 'naturalize', s: 'stamp', e: 'erase', p: 'pixel', i: 'pick', t: 'text' };
window.addEventListener('keydown', e => {
  if (e.target.matches?.('input[type=text], input[type=number], select')) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); e.shiftKey ? history.swap(history.redo, history.undo) : history.swap(history.undo, history.redo); return; }
  if ((e.metaKey || e.ctrlKey) && k === 'y') { e.preventDefault(); history.swap(history.redo, history.undo); return; }
  if ((e.metaKey || e.ctrlKey) && k === 's') { e.preventDefault(); saveMap(); return; }
  if (e.key === 'Escape') { $('#help').hidden = true; return; }
  if (e.key === '?') { toggleHelp(); return; }
  if (!$('#help').hidden) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Space') { if (!spaceDown) { spaceDown = true; view.style.cursor = 'grab'; kick(); } e.preventDefault(); return; }
  if (KEYS[k]) { setTool(KEYS[k]); return; }
  if (k === 'g') { toggleGrid(); return; }
  if (k === 'm') { setMinimap(!S.minimap); toast(S.minimap ? 'Minimap on' : 'Minimap off'); return; }
  if (k === '0') { fit(); return; }
  if (k === '1') { const r = view.getBoundingClientRect(), sx = r.width / 2, sy = r.height / 2, mx = S.ox + sx / S.zoom, my = S.oy + sy / S.zoom; S.zoom = 1; S.ox = mx - sx; S.oy = my - sy; updZoom(); kick(); return; }
  if (k === '[') { setBrush(S.brush - (S.brush > 16 ? 4 : 1)); return; }
  if (k === ']') { setBrush(S.brush + (S.brush >= 16 ? 4 : 1)); return; }
  if (k === 'r' && S.mode === 'forge') { forge(); return; }
  if (k === '=' || k === '+') { const r = view.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1); }
  if (k === '-') { const r = view.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, -1); }
});
window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; view.style.cursor = cursorFor(); kick(); } });
window.addEventListener('resize', () => { refitIfFitted(); kick(); });
if (window.ResizeObserver) new ResizeObserver(() => refitIfFitted()).observe(document.getElementById('stage'));
document.fonts?.ready.then(() => refitIfFitted());
window.addEventListener('load', () => refitIfFitted());

// ------------------------------------------------------------------ UI wiring
function cursorFor() { const t = activeTool(); return t === 'pan' ? 'grab' : t === 'stamp' ? 'copy' : 'crosshair'; }
function setMode(m) {
  S.mode = m;
  $$('.mode').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('#pane-forge').hidden = m !== 'forge';
  $('#pane-craft').hidden = m !== 'craft';
  if (m === 'craft' && S.tool === 'pan') setTool(S.prevTool || 'brush');
  if (m === 'forge') setTool('pan');
}
function setTool(t) {
  if (t !== 'pan' && S.mode !== 'craft') { S.tool = t; setMode('craft'); }
  if (S.tool !== 'pan' && S.tool !== t) S.prevTool = S.tool;
  S.tool = t;
  $$('.tool[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  const matTools = ['brush', 'lasso', 'fill'];
  $('#ctx-material').hidden = !matTools.includes(t);
  $('#ctx-brush').hidden = !['brush', 'erase', 'naturalize', 'lasso'].includes(t);
  $('#ctx-erase').hidden = t !== 'erase';
  $('#ctx-stamp').hidden = t !== 'stamp';
  $('#ctx-pixel').hidden = !(t === 'pixel' || t === 'pick');
  $('#ctx-text').hidden = t !== 'text';
  if (t !== 'text') closeLabelEditor(true);
  if (t === 'text' && !S.labels) { S.labels = true; $('#cLabels').checked = true; }
  if (t === 'text' && S.zoom < 0.9) toast('Zoom in to see small labels');
  const hints = {
    pan: 'Drag to pan · scroll to zoom', brush: 'Left: paint · Right: paint sea / clear cover · [ ] size',
    lasso: 'Draw a shape to fill it · Right-drag carves sea', fill: 'Click: fill region · Right-click: flood with sea',
    naturalize: 'Scrub across coasts & borders to roughen them', stamp: 'Click: place · Drag: move · Right-click: remove · Alt: keep trees',
    erase: 'Drag to erase · choose what in the panel', text: 'Click: write label · Click label: edit · Drag: move · Right-click: delete', pixel: 'Left: paint pixel · Right: restore original art', pick: 'Click a map pixel to sample its colour',
  };
  $('#stHint').textContent = hints[t] || '';
  view.style.cursor = cursorFor();
  kick();
}
function setBrush(v) {
  S.brush = Math.max(1, Math.min(96, v | 0));
  const el = $('#sBrush'); el.value = S.brush; el.nextElementSibling.textContent = S.brush;
  kick();
}
function setPix(c) {
  S.pix = c >>> 0;
  const hx = toHex(c); $('#pixColor').value = hx; $('#pixHex').textContent = hx;
}
function toggleGrid() { S.grid = !S.grid; $('#gridBtn').classList.toggle('toggled', S.grid); kick(); }
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 1400); }

$$('.mode').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$$('.tool[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
$('#gridBtn').onclick = toggleGrid;
$('#fitBtn').onclick = fit;
$('#undoBtn').onclick = () => history.swap(history.undo, history.redo);
$('#redoBtn').onclick = () => history.swap(history.redo, history.undo);
$('#sBrush').oninput = e => setBrush(+e.target.value);
$('#cOrganic').onchange = e => S.organic = e.target.checked;
$('#cCliffs').onchange = e => { S.cliffs = e.target.checked; fullRender(); };
// minimap: off by default, remembered
S.minimap = localStorage.getItem('overworld-forge:minimap') === '1';
$('#cMini').checked = S.minimap;
function setMinimap(on) {
  S.minimap = on; $('#cMini').checked = on;
  try { localStorage.setItem('overworld-forge:minimap', on ? '1' : '0'); } catch (e) { /* ignore */ }
  kick();
}
$('#cMini').onchange = e => setMinimap(e.target.checked);
$('#cLabels').onchange = e => { S.labels = e.target.checked; kick(); };
$$('#lblStyleSeg button, #lblSizeSeg button').forEach(b => b.addEventListener('mousedown', e => { if (editing) e.preventDefault(); }));
$$('#lblStyleSeg button').forEach(b => b.onclick = () => { S.lblStyle = b.dataset.style; syncLabelSegs(); if (editing) lblEdit.focus(); });
$$('#lblSizeSeg button').forEach(b => b.onclick = () => { S.lblSize = +b.dataset.size; syncLabelSegs(); if (editing) lblEdit.focus(); });
$('#renameBtn').onclick = () => {
  history.begin('Name everything');
  for (const l of world.labels) markLabel(l);
  nameWorld(world, (Math.random() * 1e9) >>> 0);
  for (const l of world.labels) markLabel(l);
  history.end();
  if (!S.labels) { S.labels = true; $('#cLabels').checked = true; }
  toast('A new tongue: ' + world.labels.length + ' places named');
};
$('#clearLblBtn').onclick = () => { history.begin('Remove all labels'); for (const l of world.labels) markLabel(l); world.labels = []; history.end(); };
function toggleHelp() { const h = $('#help'); h.hidden = !h.hidden; if (!h.hidden) $('#helpClose').focus(); }
$('#helpBtn').onclick = toggleHelp;
$('#helpClose').onclick = () => { $('#help').hidden = true; };
$('#help').addEventListener('click', e => { if (e.target.id === 'help') $('#help').hidden = true; });
$('#pixColor').oninput = e => setPix(rgb(e.target.value));
$$('#eraseSeg button').forEach(b => b.onclick = () => { S.erase = b.dataset.erase; $$('#eraseSeg button').forEach(x => x.classList.toggle('on', x === b)); });
$$('#sizeSeg button').forEach(b => b.onclick = () => { S.size = b.dataset.size.split('x').map(Number); $$('#sizeSeg button').forEach(x => x.classList.toggle('on', x === b)); $('#sizePeek').textContent = b.textContent; });

// expandable sections remember how you left them
function wireSections() {
  const KEY = 'overworld-forge:sections';
  let st = {}; try { st = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { /* ignore */ }
  for (const d of $$('details.sect, details.sub')) {
    const k = d.dataset.key; if (!k) continue;
    if (k in st) d.open = st[k];
    d.addEventListener('toggle', () => { st[k] = d.open; try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* ignore */ } });
  }
}

// sliders with live readout
for (const id of ['sLand', 'sMtn', 'sRiv', 'sFeat', 'sCold', 'sBrush']) {
  const el = $('#' + id), o = el.nextElementSibling;
  const upd = () => { o.textContent = id === 'sLand' || id === 'sMtn' ? el.value + '%' : id === 'sBrush' ? el.value : (el.value / 10).toFixed(1) + '×'; };
  el.addEventListener('input', upd); upd();
}

// theme select
const themeSel = $('#themeSel');
for (const k of THEME_NAMES) { const o = document.createElement('option'); o.value = k; o.textContent = themeLabel(k); themeSel.appendChild(o); }
themeSel.onchange = () => { S.theme = themeSel.value; pal = compileTheme(S.theme); fullRender(); buildSwatches(); buildArchThumbs(); };

// file menu
const menu = $('.menu');
$('#fileBtn').onclick = (e) => { e.stopPropagation(); menu.classList.toggle('open'); };
document.addEventListener('click', () => menu.classList.remove('open'));
$('#fileMenu').addEventListener('click', e => {
  const a = e.target.dataset.act; if (!a) return;
  menu.classList.remove('open');
  if (a === 'save') saveMap();
  if (a === 'load') $('#fileIn').click();
  if (a.startsWith('png')) exportPNG(+a.slice(3));
  if (a === 'new') newBlank();
});
$('#fileIn').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const text = await f.text();
    let w, data;
    const json = JSON.parse(text);
    if (json.format === 'overworld-forge') ({ world: w, data } = deserialize(text));
    else {   // a map recipe (see AGENTS.md)
      const { buildFromRecipe } = await import('./recipe.js');
      const r = buildFromRecipe(json);
      w = r.world; data = { theme: r.theme };
      if (r.warnings.length) console.warn('Recipe warnings:\n' + r.warnings.join('\n'));
    }
    if (data.theme && THEME_NAMES.includes(data.theme)) { S.theme = data.theme; themeSel.value = S.theme; pal = compileTheme(S.theme); }
    history.reset(); setWorld(w); fit(); toast('Opened ' + f.name);
  } catch (err) { toast('Could not open: ' + err.message); }
  e.target.value = '';
};
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function saveMap() { download(new Blob([serialize(world, { theme: S.theme })], { type: 'application/json' }), `overworld-${world.seed}.json`); toast('Map saved'); }
function exportPNG(scale) {
  const flush = () => {
    const c = document.createElement('canvas'); c.width = world.w * scale; c.height = world.h * scale;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(mapCanvas, 0, 0, c.width, c.height);
    if (S.labels) { if (labelsDirty) rebuildLabels(); x.drawImage(lblSmall, 0, 0, c.width, c.height); x.drawImage(lblBig, 0, 0, c.width, c.height); }
    c.toBlob(b => { download(b, `overworld-${world.seed}${scale > 1 ? '@' + scale + 'x' : ''}.png`); toast(`Exported ${c.width}×${c.height}`); }, 'image/png');
  };
  if (strips.length || dirty) { // finish rendering first
    while (strips.length) { const [x0, y0, x1, y1] = strips.shift(); renderRect(world, pal, out, x0, y0, x1, y1, { cliffs: S.cliffs, labels: false }); }
    if (dirty) { const [x0, y0, x1, y1] = dirty; dirty = null; renderRect(world, pal, out, x0, y0, x1, y1, { cliffs: S.cliffs, labels: false }); }
    mapCtx.putImageData(imgData, 0, 0);
  }
  flush();
}
function newBlank() {
  const [w, h] = S.size;
  const nw = new World(w, h); nw.seed = strToSeed($('#seed').value);
  history.reset(); setWorld(nw); fit(); setMode('craft'); setTool('lasso');
  toast(`Blank sea ${w}×${h} — lasso a landmass`);
}

// ------------------------------------------------------------------ forge
function genOpts(seed) {
  return {
    seed, arch: S.arch,
    land: +$('#sLand').value / 100, mountains: +$('#sMtn').value / 100,
    rivers: +$('#sRiv').value / 10, features: +$('#sFeat').value / 10, cold: +$('#sCold').value / 10,
    autumn: $('#cAutumn').checked, names: $('#cNames').checked,
  };
}
// generation runs in a module worker (falls back to the main thread)
let worker = null, wid = 0;
const pending = new Map();
try {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.error)); } };
  worker.onerror = () => { worker = null; for (const p of pending.values()) p.rej(new Error('worker failed')); pending.clear(); };
} catch (e) { worker = null; }
function work(msg) {
  if (!worker) return Promise.reject(new Error('no worker'));
  return new Promise((res, rej) => { const id = ++wid; pending.set(id, { res, rej }); worker.postMessage({ ...msg, id }); });
}
async function generateAsync(w, h, opts) {
  try { return await work({ kind: 'gen', W: w, H: h, opts }); }
  catch (e) {
    const nw = generateWorld(w, h, opts);
    return { ground: nw.ground, cover: nw.cover, objects: nw.objects, labels: nw.labels, nextId: nw.nextId, ms: nw.meta.genMs };
  }
}
let forgeJob = 0;
async function forge(quiet = false) {
  const seedText = $('#seed').value || '1';
  const seed = strToSeed(seedText);
  const job = ++forgeJob;
  world.meta.seedText = seedText;
  const query = forgeQuery(); // settings that actually built this world
  $('#busy').hidden = false;
  const [w, h] = S.size;
  const t0 = performance.now();
  const r = await generateAsync(w, h, genOpts(seed));
  if (job !== forgeJob) return; // a newer forge superseded this one
  const gms = performance.now() - t0;
  if (world && world.w === w && world.h === h) {
    if (!quiet) { history.begin('Forge world'); history.touch(0, 0, w, h); }
    world.ground.set(r.ground); world.cover.set(r.cover); world.paint.fill(0);
    world.objects = r.objects; world.labels = r.labels; world.nextId = r.nextId; world.seed = seed;
    if (!quiet) history.end();
    fullRender();
  } else {
    const nw = new World(w, h);
    nw.ground.set(r.ground); nw.cover.set(r.cover); nw.objects = r.objects; nw.labels = r.labels; nw.nextId = r.nextId; nw.seed = seed;
    history.reset(); setWorld(nw); fit();
  }
  world.meta.seedText = seedText;
  world.meta.query = query;
  writeHash();
  $('#stTime').textContent = `forged ${Math.round(gms)}ms`;
}

// ---- shareable links: the hash fully reproduces a generated world
const SIZE_KEYS = { '1024x768': 'S', '1536x1152': 'M', '2048x1536': 'L', '2560x1920': 'XL' };
function forgeQuery() {
  return new URLSearchParams({
    seed: world.meta.seedText || String(world.seed), arch: S.arch, size: SIZE_KEYS[S.size.join('x')] || 'M', theme: S.theme,
    land: $('#sLand').value, mtn: $('#sMtn').value, riv: $('#sRiv').value, feat: $('#sFeat').value, frost: $('#sCold').value,
    autumn: $('#cAutumn').checked ? 1 : 0, names: $('#cNames').checked ? 1 : 0,
  }).toString();
}
function writeHash() {
  if (!world.meta.query) return;
  try { window.history.replaceState(null, '', '#' + world.meta.query); } catch (e) { /* sandboxed */ }
}
function readHash(explicit) {
  const src = explicit || (location.hash.length > 2 ? location.hash.slice(1) : '');
  if (!src) return false;
  const q = new URLSearchParams(src);
  if (!q.get('seed')) return false;
  $('#seed').value = q.get('seed');
  if (ARCHETYPES[q.get('arch')]) { S.arch = q.get('arch'); $$('.arch').forEach(x => x.classList.toggle('on', x.dataset.arch === S.arch)); }
  const sz = Object.entries(SIZE_KEYS).find(([, v]) => v === q.get('size'));
  if (sz) { S.size = sz[0].split('x').map(Number); $$('#sizeSeg button').forEach(x => x.classList.toggle('on', x.dataset.size === sz[0])); $('#sizePeek').textContent = q.get('size'); }
  if (THEME_NAMES.includes(q.get('theme'))) { S.theme = q.get('theme'); pal = compileTheme(S.theme); }
  for (const [k, id] of [['land', 'sLand'], ['mtn', 'sMtn'], ['riv', 'sRiv'], ['feat', 'sFeat'], ['frost', 'sCold']]) {
    if (q.has(k)) { $('#' + id).value = q.get(k); $('#' + id).dispatchEvent(new Event('input')); }
  }
  if (q.has('autumn')) $('#cAutumn').checked = q.get('autumn') === '1';
  if (q.has('names')) $('#cNames').checked = q.get('names') === '1';
  return true;
}
$('#shareBtn').onclick = async () => {
  if (!world.meta.query) { toast('Forge a world first — hand-made maps travel as saved files'); return; }
  const url = location.href.split('#')[0] + '#' + world.meta.query;
  writeHash();
  try { await navigator.clipboard.writeText(url); toast('World link copied'); }
  catch (e) { toast('Copy the address bar to share'); }
};
$('#genBtn').onclick = () => forge();
$('#diceBtn').onclick = () => { $('#seed').value = randomSeedWord(); forge(); };
$('#seed').addEventListener('keydown', e => { if (e.key === 'Enter') forge(); });

const SYL = ['ka', 'zo', 'mir', 'el', 'dra', 'go', 'lun', 'ae', 'thar', 'vy', 'sol', 'ren', 'ix', 'or', 'mu', 'fa', 'quel', 'bas', 'ny', 'tor'];
function randomSeedWord() {
  let s = ''; const n = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < n; i++) s += SYL[Math.floor(Math.random() * SYL.length)];
  return s.toUpperCase() + '-' + Math.floor(Math.random() * 900 + 100);
}

// archetype cards with live mini-generated thumbnails
function buildArchs() {
  const box = $('#archs'); box.innerHTML = '';
  for (const k in ARCHETYPES) {
    const b = document.createElement('button'); b.className = 'arch' + (k === S.arch ? ' on' : ''); b.dataset.arch = k;
    b.innerHTML = `<canvas width="160" height="120"></canvas><span>${ARCHETYPES[k].label}</span>`;
    b.onclick = () => { S.arch = k; $$('.arch').forEach(x => x.classList.toggle('on', x === b)); $('#sLand').value = Math.round(ARCHETYPES[k].land * 100); $('#sLand').dispatchEvent(new Event('input')); forge(); };
    box.appendChild(b);
  }
  buildArchThumbs();
}
let thumbJob = 0;
function buildArchThumbs() {
  const job = ++thumbJob;
  const keys = Object.keys(ARCHETYPES);
  let k = 0;
  const step = () => {
    if (job !== thumbJob || k >= keys.length) return;
    if (strips.length || drag) { setTimeout(step, 120); return; }
    const key = keys[k++];
    const opts = { seed: 1000 + k * 77, arch: key, features: 0, rivers: 0.6, names: false };
    const paint = (buf) => {
      if (job !== thumbJob) return;
      const c = document.querySelector(`.arch[data-arch="${key}"] canvas`);
      const tmp = document.createElement('canvas'); tmp.width = 320; tmp.height = 240;
      tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.buffer), 320, 240), 0, 0);
      const cx = c.getContext('2d'); cx.imageSmoothingEnabled = true; cx.drawImage(tmp, 0, 0, 160, 120);
      setTimeout(step, 16);
    };
    work({ kind: 'thumb', opts, theme: S.theme, cliffs: S.cliffs }).then(r => paint(r.buf)).catch(() => {
      const w = generateWorld(320, 240, opts), buf = new Uint32Array(320 * 240);
      renderRect(w, pal, buf, 0, 0, 320, 240, { cliffs: S.cliffs, labels: false }); paint(buf);
    });
  };
  setTimeout(step, 400);
}

// material swatches rendered by the real renderer
function swatchCanvas(kind, id) {
  const N = 40, w = new World(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const d = Math.hypot(x - N / 2 + 0.5, y - N / 2 + 2) + (vnoise(x / 4, y / 4, 3) - 0.5) * 6;
    if (kind === 'ground') { w.ground[i] = id === G.WATER ? (d > 15 ? G.GRASS : G.WATER) : (d < 17 ? id : G.WATER); }
    else { w.ground[i] = d < 19 ? (id === C.PINE || id === C.SNOWPEAK ? G.SNOW : G.GRASS) : G.WATER; if (d < 12) w.cover[i] = id; }
  }
  const buf = new Uint32Array(N * N);
  renderRect(w, pal, buf, 0, 0, N, N, { cliffs: false });
  const c = document.createElement('canvas'); c.width = N - 8; c.height = N - 8;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.buffer), N, N), -4, -4);
  return c;
}
function buildSwatches() {
  const mk = (box, list, kind) => {
    box.innerHTML = '';
    for (const info of list) {
      const b = document.createElement('button'); b.className = 'sw'; b.title = info.name;
      b.dataset.kind = kind; b.dataset.id = info.id;
      b.appendChild(swatchCanvas(kind, info.id));
      const s = document.createElement('span'); s.textContent = info.name; b.appendChild(s);
      b.onclick = () => { S.material = { kind, id: info.id }; updSwatchSel(); };
      box.appendChild(b);
    }
  };
  mk($('#groundSw'), GROUND_INFO, 'ground');
  mk($('#coverSw'), COVER_INFO, 'cover');
  updSwatchSel();
  // pixel palette from the theme
  const pb = $('#pixSw'); pb.innerHTML = '';
  const cols = new Set();
  for (const grp of ['water', 'grass', 'meadow', 'sand', 'snow', 'forest', 'mountain', 'crags']) for (const k in pal[grp]) cols.add(pal[grp][k]);
  [...cols].slice(0, 48).forEach(c => {
    const b = document.createElement('button'); b.style.background = toHex(c); b.title = toHex(c);
    b.onclick = () => setPix(c); pb.appendChild(b);
  });
}
function updSwatchSel() { $$('.sw').forEach(b => b.classList.toggle('on', b.dataset.kind === S.material.kind && +b.dataset.id === S.material.id)); }

const spriteCache = {};
function spriteCanvas(k) {
  if (spriteCache[k]) return spriteCache[k];
  const s = SPRITES[k], c = document.createElement('canvas'); c.width = s.w; c.height = s.h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(s.px.slice().buffer), s.w, s.h), 0, 0);
  return (spriteCache[k] = c);
}
function buildFeatures() {
  const box = $('#featureGrid'); box.innerHTML = '';
  const cats = {};
  for (const k of SPRITE_KEYS) (cats[SPRITE_META[k].cat] ||= []).push(k);
  for (const cat in cats) {
    const sub = document.createElement('details'); sub.className = 'sub'; sub.open = true; sub.dataset.key = 'feat-' + cat;
    const h = document.createElement('summary'); h.textContent = cat; sub.appendChild(h); box.appendChild(sub);
    const g = document.createElement('div'); g.className = 'fgrid';
    for (const k of cats[cat]) {
      const b = document.createElement('button'); b.className = 'feat' + (SPRITE_META[k].water ? '' : ' land'); b.dataset.k = k; b.title = SPRITE_META[k].name;
      const c = spriteCanvas(k), cc = document.createElement('canvas'); cc.width = c.width; cc.height = c.height;
      cc.getContext('2d').drawImage(c, 0, 0); cc.style.height = Math.min(40, c.height * 2.5) + 'px';
      b.appendChild(cc);
      const s = document.createElement('span'); s.textContent = SPRITE_META[k].name; b.appendChild(s);
      b.onclick = () => { S.stamp = k; $$('.feat').forEach(x => x.classList.toggle('on', x === b)); };
      g.appendChild(b);
    }
    sub.appendChild(g);
  }
  $$('.feat').forEach(x => x.classList.toggle('on', x.dataset.k === S.stamp));
}

// craft-pane land tools
$('#autoBiomeBtn').onclick = () => {
  $('#busy').hidden = false;
  setTimeout(() => {
    history.begin('Grow biomes');
    history.touch(0, 0, world.w, world.h);
    autoBiome(world, { ...genOpts(strToSeed($('#seed').value) + 101), features: $('#cAutoFeat').checked ? +$('#sFeat').value / 10 : 0 });
    history.end();
    fullRender();
  }, 30);
};
$('#roughAllBtn').onclick = () => {
  history.begin('Naturalize map'); history.touch(0, 0, world.w, world.h);
  naturalizeRect(0, 0, world.w, world.h, () => 1, 3.5, natSeed++);
  history.end(); fullRender();
};
$('#clearFeatBtn').onclick = () => {
  history.begin('Remove all features'); world.objects = []; dropOrphans(); history.end(); fullRender();
};

// ------------------------------------------------------------------ autosave
let saveT = 0, savePending = false;
function saveNow() {
  clearTimeout(saveT); savePending = false;
  if (!world) return;
  try { localStorage.setItem('overworld-forge:last', serialize(world, { theme: S.theme, query: world.meta.query || '', seedText: world.meta.seedText || '' })); } catch (e) { /* quota: ignore */ }
}
function scheduleAutosave() {
  clearTimeout(saveT); savePending = true;
  saveT = setTimeout(saveNow, 1500);
}
// never lose the last edit when the tab is hidden or closed
document.addEventListener('visibilitychange', () => { if (document.hidden && savePending) saveNow(); });
window.addEventListener('pagehide', () => { if (savePending) saveNow(); });

// ------------------------------------------------------------------ logo + boot
function drawLogo() {
  const c = $('#logoIcon'), s = SPRITES.castle;
  c.width = s.w; c.height = s.h; c.style.width = s.w * 2 + 'px'; c.style.height = s.h * 2 + 'px';
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(s.px.slice().buffer), s.w, s.h), 0, 0);
}
function boot() {
  drawLogo();
  $$('[data-ico]').forEach(el => { const i = el.tagName === 'I' ? el : el.querySelector('i'); i.innerHTML = ''; i.appendChild(iconCanvas(el.dataset.ico)); });
  buildArchs(); buildSwatches(); buildFeatures(); wireSections();
  setBrush(S.brush); setPix(S.pix); updHistBtns();
  $('#seed').value = randomSeedWord();
  let restored = false;
  const urlQuery = location.hash.length > 2 ? location.hash.slice(1) : '';
  let fromHash = false;
  try {
    const saved = localStorage.getItem('overworld-forge:last');
    let parsed = saved ? deserialize(saved) : null;
    // a link to a different world wins over the autosave; the same link restores your edits
    if (parsed && urlQuery && parsed.data.query !== urlQuery) parsed = null;
    if (!parsed) fromHash = readHash();
    if (parsed) {
      const { world: w, data } = parsed;
      w.meta.query = data.query || ''; w.meta.seedText = data.seedText || '';
      if (data.query) { readHash.call(null, data.query); }
      if (data.theme && THEME_NAMES.includes(data.theme)) { S.theme = data.theme; pal = compileTheme(S.theme); buildSwatches(); }
      setWorld(w); restored = true;
      $('#seed').value = w.meta.seedText || String(w.seed);
      toast('Restored your last map');
    }
  } catch (e) { restored = false; }
  themeSel.value = S.theme;
  if (fromHash) { buildSwatches(); buildArchThumbs(); }
  if (!restored) {
    const [w, h] = S.size;
    $('#busy').hidden = false;
    setWorld(new World(w, h));
    forge(true);
  }
  requestAnimationFrame(() => fit());
  window.__forgeReady = true;
}
boot();
