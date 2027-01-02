#!/usr/bin/env node
// Overworld Forge command line: build a map from a recipe, render it to PNG, describe it.
//
//   node tools/forge.mjs recipe.json [-o map.png] [--save map.json] [--scale 2] [--crop x0,y0,x1,y1]
//   node tools/forge.mjs --describe map.json        summarise a saved map (from the app or --save)
//   node tools/forge.mjs --vocab                    list sizes, terrain, place types, label styles
//   node tools/forge.mjs -                          read the recipe from stdin
//   --image-only  skip the map description in the report (e.g. for --crop runs)   --theme classic|ruin|dusk
//
// Prints a JSON report (warnings, what was placed, a description of the result) to stdout.
import { readFileSync, writeFileSync } from 'node:fs';
import { buildFromRecipe, describeWorld, vocabulary } from '../js/recipe.js';
import { serialize, deserialize } from '../js/world.js';
import { renderRect } from '../js/render.js';
import { compileTheme, THEME_NAMES } from '../js/palette.js';
import { encodePNG } from './png.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };

if (has('--help') || has('-h') || !process.argv[2]) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split("\n").slice(1, 10).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(0);
}
if (has('--vocab')) { const v = vocabulary(); console.log('{\n' + Object.entries(v).map(([k, x]) => ` "${k}": ${JSON.stringify(x)}`).join(',\n') + '\n}'); process.exit(0); }

const describePath = flag('--describe');
const out = flag('-o') ?? flag('--out');
const save = flag('--save');
const scale = Math.max(1, Math.min(8, +(flag('--scale') ?? 1) | 0));
const crop = flag('--crop');
const themeArg = flag('--theme');
const quiet = has('--quiet');
const imageOnly = has('--image-only');   // print just warnings + image info (handy with --crop)

let world, theme = 'classic', report = {};
if (describePath) {
  const { world: w, data } = deserialize(readFileSync(describePath, 'utf8'));
  world = w; theme = data.theme || theme;
} else {
  const src = args[0];
  if (!src) { console.error('forge: give a recipe file (or - for stdin)'); process.exit(2); }
  let recipe;
  try { recipe = JSON.parse(readFileSync(src === '-' ? 0 : src, 'utf8')); }
  catch (e) { console.error('forge: could not read recipe: ' + e.message); process.exit(2); }
  const r = buildFromRecipe(recipe);
  world = r.world; theme = r.theme;
  const unplaced = r.places.filter(p => !p.placed);
  report = { warnings: r.warnings, ...(unplaced.length ? { unplaced } : {}), ...(r.rivers.length ? { rivers: r.rivers } : {}), ms: Math.round(world.meta.genMs) };
}
if (themeArg) theme = themeArg;
if (!THEME_NAMES.includes(theme)) { report.warnings = [...(report.warnings || []), `theme: unknown "${theme}" (known: ${THEME_NAMES.join(', ')})`]; theme = 'classic'; }

if (save) writeFileSync(save, serialize(world, { theme }));
if (out) {
  const W = world.w, H = world.h;
  const buf = new Uint32Array(W * H);
  renderRect(world, compileTheme(theme), buf, 0, 0, W, H, { cliffs: true });
  let [x0, y0, x1, y1] = [0, 0, W, H];
  if (crop) {
    const c = crop.split(',').map(Number);
    if (c.length === 4 && c.every(isFinite)) [x0, y0, x1, y1] = [c[0] * W, c[1] * H, c[2] * W, c[3] * H].map(Math.round);
  }
  const cw = Math.max(1, x1 - x0), chh = Math.max(1, y1 - y0);
  const ow = cw * scale, oh = chh * scale;
  const rgb = Buffer.alloc(ow * oh * 3);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const v = buf[(y0 + ((y / scale) | 0)) * W + x0 + ((x / scale) | 0)], o = (y * ow + x) * 3;
    rgb[o] = v & 255; rgb[o + 1] = (v >> 8) & 255; rgb[o + 2] = (v >> 16) & 255;
  }
  writeFileSync(out, encodePNG(rgb, ow, oh));
  report.image = { file: out, size: [ow, oh], crop: crop ? [x0, y0, x1, y1] : undefined };
}
if (save) report.saved = save;
if (!imageOnly) report.map = describeWorld(world);
// compact JSON: one object per line at the leaf level, number arrays inline
function compact(v, ind = '') {
  if (Array.isArray(v) && v.every(x => typeof x !== 'object' || x === null)) return JSON.stringify(v);
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => typeof x !== 'object' || x === null || (Array.isArray(x) && x.every(y => typeof y !== 'object')))) {
    const one = JSON.stringify(v); if (one.length < 160) return one;
  }
  if (Array.isArray(v)) return v.length ? '[\n' + v.map(x => ind + ' ' + compact(x, ind + ' ')).join(',\n') + '\n' + ind + ']' : '[]';
  if (v && typeof v === 'object') return '{\n' + Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => ind + ' ' + JSON.stringify(k) + ': ' + compact(x, ind + ' ')).join(',\n') + '\n' + ind + '}';
  return JSON.stringify(v);
}
if (!quiet) console.log(compact(report));
