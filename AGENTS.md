# Building maps from a description (guide for LLMs and agents)

Overworld Forge can build a 16-bit-style world map from a **recipe**: a small JSON file that
says what the map must contain. You describe the big shapes and the places that matter; the
generator fills in biomes, coastlines, forests, rivers, minor towns, dungeons and names, and the
renderer draws it.

Don't try to paint pixels. Write a recipe, render it, look at the result, and adjust the recipe.

## The loop

```sh
node tools/forge.mjs recipe.json -o map.png              # build + render; prints a JSON report
node tools/forge.mjs recipe.json -o zoom.png --crop 0.3,0.3,0.7,0.7 --scale 2   # inspect a region
node tools/forge.mjs recipe.json --save map.json          # a map file the web app opens (File → Open map…)
node tools/forge.mjs --describe map.json                  # summarise any saved map
node tools/forge.mjs --vocab                              # every valid type, terrain and style
```

No install is needed: Node 18+ and the files in this repo are enough. A medium map builds in
about a second.

The report printed to stdout contains:
- **`warnings`**: anything the builder could not do as asked. Fix these first. Examples:
  - unknown fields or words
  - continents that touched and merged
  - a place that had no room and was moved
  - a river that never reaches water
  - a name that could not be placed without overlapping something
- **`unplaced`**: requested places that found no room at all. It only appears when there are any.
- **`rivers`**: for each requested river, whether it reached water and where its mouth is.
- **`map`**: a description of the result:
  - the land share
  - `landmasses`: name, centre, bounding box and compass area of each
  - the ground and cover mix
  - `lakes`
  - `requested_places`: for each of your places, where it ended up (`at` against `asked`),
    how far it `moved`, the ground it's `on` and its `landmass`
  - `auto_places`: counts by type, plus the named ones
  - the free-standing labels

  Check `map` against the user's description before you look at the image.

Add `--image-only` to leave the `map` description out, for example on `--crop` runs.

The same recipe JSON can also be opened directly in the web app (File → Open map…). That's how a
user finishes a map by hand.

## Coordinates

Every position is a fraction of the map: `[x, y]`, with `[0, 0]` the top-left (north-west) and
`[1, 1]` the bottom-right. Sizes are fractions too: `size: [0.4, 0.3]` is 40% of the map's
width by 30% of its height.

A position (`at`, or any point in `points`) can be written three ways:
- `[0.3, 0.6]`
- a compass word: `center`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw` (or `north`, `south-west`, …)
- relative to something already named: `{ "near": "Aldenburg", "dir": "south", "dist": 0.1 }`.
  `near` can be a place, continent or lake name, or a compass word. `dist` is a fraction of
  the map's shorter side (default 0.06).
- on a shore: `{ "shore_of": "Lake Mir", "dir": "n" }` is the land just north of the lake's
  water. `{ "shore_of": "Nordheim", "dir": "s" }` is Nordheim's south coast. Works for `places`,
  `seas` and `labels`, because the land exists by the time they are placed.

**Units.**
- `size` is a fraction of width and height separately.
- `dist`, mountain `width`, `radius` and `islands.size` are fractions of the map's **shorter
  side**. So a gap of 0.04 is the same distance in any direction.
- River `width` is in **pixels**: 1 is a stream, 2–3 a river, 4 a great river. Default 2.2.

## Recipe reference

All fields are optional. An empty recipe `{}` gives a random classic world.

```jsonc
{
  "title": "Two Kingdoms",          // for you; not drawn
  "size": "M",                      // S 1024×768, M 1536×1152 (default), L 2048×1536, XL 2560×1920, or [w, h]
  "seed": "ANY-TEXT",               // same recipe + same seed = same map. Change it to get a variation
  "theme": "classic",               // classic | ruin | dusk

  // LAND. Either give continents (you control the shape) ...
  "continents": [
    { "name": "Aldenmark", "at": [0.34, 0.5], "size": [0.42, 0.62], "rotate": -12 },   // ellipse
    { "name": "Varsland", "points": [[0.62,0.22],[0.86,0.18],[0.92,0.45],[0.84,0.78],[0.66,0.72]] }, // polygon
    { "carve": true, "at": [0.36, 0.52], "size": [0.1, 0.12] },    // cut water out: inner seas, bays
    { "name": "Isle", "at": [0.8, 0.8], "size": 0.1, "roughness": 0.2 }  // smoother coast
  ],
  "islands": { "count": 8, "size": 0.025, "area": { "shape": "rect", "at": [0.5, 0.9], "size": [0.9, 0.15] } },
  // ... or leave continents out and pick a procedural layout:
  "archetype": "classic",           // classic | innersea | twin | pangaea | archipelago | shattered
  "land": 0.31,                     // share of the map that is land (procedural only)

  "climate": {                      // drives the automatic biomes
    "mountains": 0.27,              // 0 = flat, 0.5 = very mountainous
    "rivers": 1,                    // 0 = none, 2 = many
    "cold": 1,                      // 0 = no snow, 2 = icy poles
    "autumn": true, "lakes": 1
  },

  // TERRAIN EDITS, applied in this order on top of the automatic biomes
  "regions": [                      // paint ground and/or cover inside a shape (land only)
    { "ground": "sand", "at": [0.8, 0.62], "size": [0.2, 0.22] },
    { "cover": "forest", "density": 0.7, "at": [0.44, 0.3], "size": [0.14, 0.14] },
    { "ground": "swamp", "cover": "deadwood", "density": 0.5, "points": [[...], ...] },
    { "landmass": "Nordheim", "ground": "snow" }          // the whole landmass, no shape needed
  ],
  "mountains": [                    // ranges along a line
    { "points": [[0.2,0.25],[0.16,0.5],[0.22,0.68]], "width": 0.06, "snowcaps": true },
    { "points": [[0.7,0.28],[0.82,0.32]], "kind": "crags", "foothills": false }
  ],
  "lakes": [ { "name": "Lake Mir", "at": [0.4, 0.4], "size": [0.06, 0.05] } ],   // named lakes get a label
  "rivers": [                       // source first, mouth last; it keeps going until it meets water
    { "points": [[0.2,0.42],[0.3,0.47],[0.33,0.52]], "width": 2.2, "meander": 0.6 }
  ],

  // PLACES that must exist. Each snaps to the nearest spot where it fits
  "places": [
    { "type": "kaiserburg", "name": "Aldenburg", "at": [0.42, 0.44] },
    { "type": "walled", "name": "Thornwick", "at": { "near": "Aldenburg", "dir": "s", "dist": 0.12 } },
    { "type": "port", "at": { "near": "Thornwick", "dir": "e", "dist": 0.03 } },
    { "type": "kaiserburg", "name": "Kronstadt", "at": { "shore_of": "Lake Mir", "dir": "n" } },
    { "type": "lighthouse", "name": false, "at": [0.6, 0.3], "radius": 0.03 }  // name: false = no label;
  ],                                                    // radius = how far it may move to find room
  "features": 1,                    // density of extra automatic towns, dungeons, ships…; 0 = only yours
  "auto_exclude": ["volcano"],      // types the automatic pass must not add

  // NAMES
  "seas":   [ { "name": "Sea of Glass", "at": [0.55, 0.5] } ],
  "labels": [ { "text": "HERE BE DRAGONS", "at": [0.9, 0.92], "style": "red", "size": 1 } ],
  "names": true,                    // false = no invented names at all (yours are still drawn)
  "auto_names": { "lands": true, "seas": true, "places": true }
}
```

### Shapes

`continents`, `regions`, `lakes`, `islands.area` and `mountains` all take a shape:

| shape | fields | notes |
|---|---|---|
| `ellipse` (default) | `at`, `size` `[w, h]` or one number, `rotate` (degrees) | one number = round |
| `polygon` | `points` (3+) | the shape is picked automatically when you give `points` |
| `path` | `points` (2+), `width` | a thick line; `mountains` are always paths |
| `rect` | `at`, `size` | |

Every shape gets a natural, ragged edge. `roughness` (0–1.5) sets how ragged it is. Defaults:
continents 0.55, regions 0.4, lakes 0.35, mountains 0.3. Use 0 for exact edges.

### Terrain vocabulary

- **ground**: `grass`, `meadow`, `sand` (desert), `snow`, `swamp`, `waste`, `lava`, `water`
- **cover**: `none`, `forest`, `jungle`, `pine`, `autumn`, `deadwood`, `hills`, `mountain`, `snowpeak`, `crags`

Regions only change existing land; they never create land (a `ground: "water"` region floods
land). Instead of a shape, a region can name a `landmass` (a continent name or any position)
to cover that whole landmass. Setting `ground` alone also adjusts what grows there:
- deserts and lava lose their trees
- wastes get dead trees
- snow turns woods into pines and mountains into snow peaks

Tree and hill cover grows around mountains rather than over them. Add `"override": true` to
replace the mountains too; it only affects `cover`, because `ground` is always replaced.
`density` (0–1) makes cover patchy: 0.5 is about half.

Orange patches are autumn woods, not lava. Set `climate.autumn: false` to turn them off.
Lava only appears where you paint `ground: "lava"`.

### Place types

| group | types |
|---|---|
| Settlements | `castle` Castle, `schloss` Palace, `festung` Fortress, `hillburg` Crag Keep, `kaiserburg` Capital, `wasserburg` Moat Castle, `ordensburg` Brick Castle, `city` City, `town` Town, `fachwerk` Timber Town, `walled` Walled Town, `market` Market Town, `abbey` Abbey, `village` Village, `igloo` Snow Hut, `camp` Camp, `windmill` Windmill, `port` Dock *(water)* |
| Dungeons | `cave` Cave, `tower` Tower, `shrine` Shrine, `pyramid` Pyramid, `ruins` Ruins, `volcano` Volcano, `portal` Portal |
| Landmarks | `lighthouse` Lighthouse, `crystal` Crystal, `stones` Standing Stones, `oasis` Oasis, `signpost` Signpost |
| Crossings | `bridge_h` Bridge E–W *(water)*, `bridge_v` Bridge N–S *(water)* |
| Vessels | `ship` Ship *(water)*, `airship` Airship, `whirlpool` Whirlpool *(water)*, `reef` Reef *(water)* |

Types marked *(water)* are placed on water, and docks and bridges look for a shore.
The automatic pass never adds a second `kaiserburg`, `pyramid`, `volcano`, `portal` or `airship`
when you've placed one yourself; any capital it would have added becomes a plain castle. Use
`auto_exclude` to keep other types out. Land types
avoid mountains, except `cave`, `volcano`, `tower` and `hillburg`, which are happy on them.
Trees are cleared around each land place. A place searches outward up to `radius` (default 0.08
of the map) for room; if it had to move more than 3%, you get a warning.

Label styles: `white` (towns), `gold` (continents), `sea`, `red` (dungeons, danger). `size: 2`
is the big title lettering. Sea names are small by default; give an important ocean
`"size": 2` so it reads at a glance.

## Turning a description into a recipe

1. **Sketch the land first.** Decide how many landmasses there are, where they sit, and their
   rough shape. Ellipses are fine for most; use polygons for distinctive outlines (a boot, a
   crescent), or `carve` a bite out of an ellipse. Leave a margin of about 5% of the map at the
   edges. Landmasses that should be separate need a gap of at least 0.04.
2. **Put in the features the user named** ("a desert in the south-east", "a mountain wall along
   the west coast", "a great river from the northern lake to the sea") as `regions`, `mountains`,
   `lakes` and `rivers`. Leave everything the user didn't mention to the generator.
3. **Add the named places.** Use `near` to keep relationships ("the port town just south of the
   capital"). A `port` goes in the water right next to its town.
4. **Render, then read the report.** Fix the warnings, then compare `map.landmasses` and
   `map.places` with the description. Look at the PNG, and use `--crop` to check crowded areas.
5. **Iterate by editing the recipe**, not by starting over. If the user wants "another
   version", change only the `seed`.

**How stable edits are.** The automatic detail (biomes, auto mountains and rivers, extra towns
and their names) is grown from the land shape. So any change to `continents` or `islands`
re-rolls that detail, even with the same seed. Changes to `regions`, `mountains`, `lakes` and
`rivers` re-roll the automatic towns and names, but not the terrain. Your own `places`, names
and labels never change.

To lock the look of a map, settle the land shapes first, then edit everything else. If a user
cares about exactly which towns exist, set `"features": 0` and list them all in `places`.

## Gotchas

- `y` grows downward: north is small `y`.
- Sizes are fractions of width and height separately, so on a 4:3 map `size: [0.3, 0.3]` is a
  wide ellipse. A round blob is `size: 0.3` (one number).
- Small labels for towns are only drawn in the app when zoomed in past 90%. The PNG always shows
  them.
- A requested river cuts a valley: it turns peaks beside it into hills, through automatic
  mountains and your own ranges alike. It still looks best routed between ranges, not along
  their crest.
- Unknown fields are reported as warnings, never silently ignored. Check the warnings after
  every edit.
- Recipes are deterministic. The same recipe and seed give the same map on every machine and in
  the browser.

## Examples

- [`examples/two-kingdoms.json`](examples/two-kingdoms.json): two hand-shaped continents, an
  inner lake, a frozen isle, a desert, ranges, rivers, named castles and towns, seas and a
  custom label.
- [`examples/nordheim-sudmark.json`](examples/nordheim-sudmark.json): built from a one-paragraph
  brief. A snowy northern kingdom (`landmass` region) with a crag spine, a narrow strait, a
  named lake with the capital on its north shore (`shore_of`), a river to the sea, a desert
  peninsula, a fortress on the strait, and western islands.
- [`examples/pirate-isles.json`](examples/pirate-isles.json): a procedural archipelago with a
  jungle south, a named port town with a dock and ship, and landmarks at the compass points.

## Code map

- `js/recipe.js`: `buildFromRecipe(recipe)` returns `{ world, theme, warnings, places }`. Also
  `describeWorld(world)` and `vocabulary()`. It's pure JS, so it runs in browsers, workers and
  Node.
- `js/generate.js`: procedural terrain (`generateWorld`, `autoBiome`), `populate` (extra
  features around existing ones) and `nameWorld`.
- `js/render.js`: `renderRect(world, palette, out, x0, y0, x1, y1)` draws terrain, sprites and
  labels into an RGBA `Uint32Array`.
- `tools/forge.mjs`: the command-line tool. `tools/png.mjs` is its dependency-free PNG encoder.
