// Terrain definitions and colour palettes.
// Colours sampled/tuned from 16-bit era overworld palettes (measured from references).

export const G = { WATER: 0, GRASS: 1, MEADOW: 2, SAND: 3, SNOW: 4, SWAMP: 5, WASTE: 6, LAVA: 7 };
export const C = { NONE: 0, FOREST: 1, JUNGLE: 2, PINE: 3, AUTUMN: 4, DEADWOOD: 5, MOUNTAIN: 6, SNOWPEAK: 7, CRAGS: 8, HILLS: 9 };

export const GROUND_INFO = [
  { id: G.WATER, name: 'Sea', key: 'water' },
  { id: G.GRASS, name: 'Grassland', key: 'grass' },
  { id: G.MEADOW, name: 'Meadow', key: 'meadow' },
  { id: G.SAND, name: 'Desert', key: 'sand' },
  { id: G.SNOW, name: 'Snowfield', key: 'snow' },
  { id: G.SWAMP, name: 'Swamp', key: 'swamp' },
  { id: G.WASTE, name: 'Wasteland', key: 'waste' },
  { id: G.LAVA, name: 'Lava', key: 'lava' },
];
export const COVER_INFO = [
  { id: C.NONE, name: 'Bare', key: 'none' },
  { id: C.FOREST, name: 'Forest', key: 'forest' },
  { id: C.JUNGLE, name: 'Jungle', key: 'jungle' },
  { id: C.PINE, name: 'Pines', key: 'pine' },
  { id: C.AUTUMN, name: 'Autumn', key: 'autumn' },
  { id: C.DEADWOOD, name: 'Deadwood', key: 'deadwood' },
  { id: C.MOUNTAIN, name: 'Mountains', key: 'mountain' },
  { id: C.SNOWPEAK, name: 'Snow Peaks', key: 'snowpeak' },
  { id: C.CRAGS, name: 'Crags', key: 'crags' },
  { id: C.HILLS, name: 'Hills', key: 'hills' },
];

export function rgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return (255 << 24 | (v & 255) << 16 | ((v >> 8) & 255) << 8 | (v >> 16)) >>> 0;
}
export function toHex(c) {
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
export function mix(c1, c2, t) {
  const r = (c1 & 255) * (1 - t) + (c2 & 255) * t;
  const g = ((c1 >> 8) & 255) * (1 - t) + ((c2 >> 8) & 255) * t;
  const b = ((c1 >> 16) & 255) * (1 - t) + ((c2 >> 16) & 255) * t;
  return (255 << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
}

// Raw palette definitions (hex). Each theme fully specifies every ramp.
const THEMES = {
  classic: {
    label: 'Classic',
    water: { foam: '#d8f0f8', light: '#68b8f0', mid: '#1868d8', shelf: '#0a44b0', deep: '#00297b', deep2: '#00226a', glint: '#3f7fe0' },
    grass: { rim1: '#9ce070', rim2: '#2c9a1c', base: '#0a6a12', alt: '#005a08', speck: '#2f8f22', dark: '#004a00', cliff: '#6a4a1c', cliff2: '#3a2810' },
    meadow: { rim1: '#3aa424', rim2: '#5cc040', base: '#81c94c', alt: '#76be44', speck: '#bbd470', dark: '#4e9a2a' },
    sand: { rim1: '#be8c41', rim2: '#cfa858', base: '#d6bd6b', alt: '#dfd084', speck: '#f0e4a0', dark: '#a8803c' },
    snow: { rim1: '#9fb4d8', rim2: '#d0dcf0', base: '#eef3fb', alt: '#dfe7f6', speck: '#b4c4e4', dark: '#8fa3c8' },
    swamp: { rim1: '#2a3a26', rim2: '#3e5232', base: '#4b5e3a', alt: '#40523a', speck: '#7a8f4a', dark: '#2c3a28', pool: '#2a4a5e', poolhi: '#5c8fa0' },
    waste: { rim1: '#5a3418', rim2: '#7a4a22', base: '#946034', alt: '#87552c', speck: '#b8834a', dark: '#5e3a1c' },
    lava: { rim1: '#3a1410', rim2: '#7a2410', base: '#e05018', alt: '#f8a030', speck: '#ffe070', dark: '#801c10' },
    forest: { out: '#001908', gap: '#002a0a', shade: '#003c08', base: '#0f5a12', hi: '#2f8a22', hi2: '#5cb038', trunk: '#7b5e27' },
    jungle: { out: '#00200c', gap: '#003314', shade: '#0a5a1c', base: '#188a2a', hi: '#48b83a', hi2: '#9ce070', trunk: '#8a6a2a' },
    pine: { out: '#001a14', gap: '#00281a', shade: '#0b3a2a', base: '#165a3a', hi: '#2e7a4a', hi2: '#f0f6ff', trunk: '#5a3a18' },
    autumn: { out: '#2a0c04', gap: '#3a1806', shade: '#8a2a0c', base: '#d0541c', hi: '#f09030', hi2: '#ffd050', trunk: '#5a3418', alt1: '#b8281c', alt2: '#e8b830' },
    deadwood: { out: '#1c1410', gap: '#2a2018', shade: '#4a3a2a', base: '#6e5a44', hi: '#9a8466', hi2: '#c8b48c', trunk: '#3a2a1c' },
    mountain: { out: '#181808', fill: '#2f2f10', dark: '#4a3a14', mid: '#7b5e27', light: '#b89050', hi: '#d6bd6b', snow: '#f8f8ff', snow2: '#b8c8e8' },
    crags: { out: '#0c0c14', fill: '#26303c', dark: '#3c4656', mid: '#6a7484', light: '#a0a8b4', hi: '#d3d3c9', snow: '#f8f8ff', snow2: '#b8c8e8' },
    hills: { out: '#003a08', dark: '#0f5a12', mid: '#2c8a1c', light: '#58b040', hi: '#9ce070' },
    ui: { grid: '#ffffff' },
  },
  ruin: {
    label: 'Ruin',
    water: { foam: '#e8d8b8', light: '#a08860', mid: '#5a5a6a', shelf: '#3e3e58', deep: '#2a2a48', deep2: '#22223c', glint: '#6a6a88' },
    grass: { rim1: '#b8a060', rim2: '#8a7a3a', base: '#6a6030', alt: '#5e5428', speck: '#8a7a40', dark: '#4a4220', cliff: '#5a3418', cliff2: '#2a180c' },
    meadow: { rim1: '#8a7a3a', rim2: '#a89448', base: '#b8a458', alt: '#ae9a50', speck: '#d8c478', dark: '#8a7838' },
    sand: { rim1: '#9a5a30', rim2: '#b87a48', base: '#c89a62', alt: '#d4aa72', speck: '#e8c890', dark: '#8a5428' },
    snow: { rim1: '#8a8a9a', rim2: '#b8b8c4', base: '#d8d4d8', alt: '#ccc8cc', speck: '#a8a4b0', dark: '#7a7a88' },
    swamp: { rim1: '#2a2018', rim2: '#3a3020', base: '#4a3e2a', alt: '#40362a', speck: '#6a5a3a', dark: '#2a2218', pool: '#3a2a3a', poolhi: '#7a5a7a' },
    waste: { rim1: '#4a1a10', rim2: '#6a2a18', base: '#8a3a20', alt: '#7e341c', speck: '#b05a30', dark: '#4e1e10' },
    lava: { rim1: '#2a0a08', rim2: '#6a1808', base: '#d04010', alt: '#f08020', speck: '#ffd060', dark: '#701408' },
    forest: { out: '#1a1408', gap: '#241c0c', shade: '#3a3418', base: '#55502a', hi: '#7a7238', hi2: '#a09a50', trunk: '#4a2a14' },
    jungle: { out: '#141a08', gap: '#1c2410', shade: '#34401c', base: '#4e5c28', hi: '#6e7c38', hi2: '#a0ac58', trunk: '#4a2a14' },
    pine: { out: '#101410', gap: '#181e18', shade: '#2a3428', base: '#3e4a38', hi: '#5a6450', hi2: '#d8d4d8', trunk: '#3a2414' },
    autumn: { out: '#2a0c04', gap: '#3a1806', shade: '#6a200c', base: '#a03a18', hi: '#c86a28', hi2: '#e0a040', trunk: '#3a2414', alt1: '#802018', alt2: '#c09030' },
    deadwood: { out: '#140e0a', gap: '#201810', shade: '#3a2c20', base: '#5a4834', hi: '#806a50', hi2: '#a8946c', trunk: '#2a1c12' },
    mountain: { out: '#140a04', fill: '#2a1a0c', dark: '#4a2a14', mid: '#7a4424', light: '#a86a3a', hi: '#d09a5a', snow: '#e8e0d8', snow2: '#a89c9c' },
    crags: { out: '#0c0a0c', fill: '#241e22', dark: '#3a3036', mid: '#5e5258', light: '#8a7e80', hi: '#b8aca8', snow: '#e8e0d8', snow2: '#a89c9c' },
    hills: { out: '#2a2410', dark: '#4a4220', mid: '#6a6030', light: '#8a7e40', hi: '#b0a060' },
    ui: { grid: '#ffffff' },
  },
  dusk: {
    label: 'Twilight',
    water: { foam: '#f0d8f8', light: '#9a78e0', mid: '#4a3ab8', shelf: '#2e2490', deep: '#1c1660', deep2: '#161250', glint: '#6a58d0' },
    grass: { rim1: '#7ad0a0', rim2: '#2a8a6a', base: '#1a5a58', alt: '#164e50', speck: '#2a7a70', dark: '#0e3a40', cliff: '#4a2a5a', cliff2: '#24142e' },
    meadow: { rim1: '#2a8a70', rim2: '#48a888', base: '#6ac0a0', alt: '#60b496', speck: '#a8e0c0', dark: '#3a8a74' },
    sand: { rim1: '#b06a6a', rim2: '#d08a7a', base: '#e8a888', alt: '#f0b898', speck: '#ffd8b8', dark: '#9a5a5a' },
    snow: { rim1: '#9a9ad8', rim2: '#c8c8f0', base: '#eae6fb', alt: '#dcd8f6', speck: '#b4b0e4', dark: '#8a86c8' },
    swamp: { rim1: '#2a1a3a', rim2: '#3a2a4e', base: '#4a3a5e', alt: '#403252', speck: '#7a5a8a', dark: '#2a1e38', pool: '#3a2a6a', poolhi: '#8a6ac0' },
    waste: { rim1: '#4a1a3a', rim2: '#6a2a4a', base: '#8a3a5a', alt: '#7e3452', speck: '#b05a78', dark: '#4e1e3a' },
    lava: { rim1: '#3a0a28', rim2: '#7a1838', base: '#e03868', alt: '#f878a0', speck: '#ffd0e0', dark: '#801838' },
    forest: { out: '#060a1c', gap: '#0a1428', shade: '#10283c', base: '#1a4250', hi: '#2a6a70', hi2: '#4aa090', trunk: '#4a2a3a' },
    jungle: { out: '#061418', gap: '#0a2024', shade: '#0e3a40', base: '#16605a', hi: '#2a8a78', hi2: '#6ac0a0', trunk: '#4a2a3a' },
    pine: { out: '#06081a', gap: '#0a1024', shade: '#162038', base: '#22304e', hi: '#3a4a6e', hi2: '#eae6fb', trunk: '#2a1a2a' },
    autumn: { out: '#20061a', gap: '#300a24', shade: '#6a1a4a', base: '#b0386a', hi: '#e06a8a', hi2: '#ffb0c0', trunk: '#3a1a2a', alt1: '#8a2060', alt2: '#e8a0d0' },
    deadwood: { out: '#100a14', gap: '#1a1220', shade: '#2e2238', base: '#4a3a56', hi: '#6e5a7c', hi2: '#9a86a8', trunk: '#20142a' },
    mountain: { out: '#0c0614', fill: '#1e1430', dark: '#34224a', mid: '#58406e', light: '#8a6a9a', hi: '#c0a0c8', snow: '#f8f0ff', snow2: '#b8a8e0' },
    crags: { out: '#06060e', fill: '#181a2e', dark: '#2a2e48', mid: '#4a5070', light: '#7a80a0', hi: '#b0b4d0', snow: '#f8f0ff', snow2: '#b8a8e0' },
    hills: { out: '#0a2a30', dark: '#1a5a58', mid: '#2a7a70', light: '#48a090', hi: '#7ad0a0' },
    ui: { grid: '#ffffff' },
  },
};

export const THEME_NAMES = Object.keys(THEMES);
export function themeLabel(k) { return THEMES[k].label; }

// Compile a theme to packed Uint32 colours.
export function compileTheme(name) {
  const t = THEMES[name] || THEMES.classic;
  const out = { name, label: t.label };
  for (const k in t) {
    if (typeof t[k] !== 'object') continue;
    out[k] = {};
    for (const c in t[k]) out[k][c] = rgb(t[k][c]);
  }
  // Ground ramp lookup by id
  out.groundRamp = [out.water, out.grass, out.meadow, out.sand, out.snow, out.swamp, out.waste, out.lava];
  return out;
}

// Representative swatch colour for minimap / UI
export function swatchGround(pal, id) { return [pal.water.deep, pal.grass.base, pal.meadow.base, pal.sand.base, pal.snow.base, pal.swamp.base, pal.waste.base, pal.lava.base][id]; }
