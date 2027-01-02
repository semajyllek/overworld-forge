# Building maps from a description

Write a JSON **recipe** describing what the map must contain, then render it. The generator
fills in everything you leave out: coasts, biomes, forests, minor towns, dungeons and names.

## Commands

```sh
node tools/forge.mjs recipe.json -o map.png                 # build + render, print a JSON report
node tools/forge.mjs recipe.json -o zoom.png --crop 0.3,0.3,0.7,0.7 --scale 2 --image-only
node tools/forge.mjs recipe.json --save map.json            # map file for the web app
node tools/forge.mjs --describe map.json                    # report on any saved map
node tools/forge.mjs --vocab                                # all valid types and terrain
```

Needs Node 18+; nothing to install. A map builds in about a second. The web app also opens
recipes directly (File → Open map…).

## Workflow

1. Shape the land (`continents`), leaving about 5% margin at the edges.
2. Add the features the user named (`regions`, `mountains`, `lakes`, `rivers`).
3. Add named `places`. Use `near` or `shore_of` to keep relationships.
4. Render. Fix every `warnings` entry, then compare `map` in the report with the brief, then
   look at the PNG.
5. Edit the recipe and repeat. For "another version", change only `seed`.

**The report** lists:
- `warnings`
- `unplaced` places that found no room
- `rivers`: whether each reached water
- `map`:
  - `landmasses`: name, centre, bbox
  - terrain shares
  - `lakes`
  - `requested_places`: `at` vs `asked`, `moved`, `on`, `landmass`
  - `auto_places`: counts and named ones
  - `labels`

## Positions and units

- `[x, y]` fractions of the map: `[0,0]` top-left (north-west), `[1,1]` bottom-right. North is small `y`.
- A compass word: `center`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw`.
- `{ "near": "Aldenburg", "dir": "s", "dist": 0.1 }`: relative to a named place, continent or lake.
- `{ "shore_of": "Lake Mir", "dir": "n" }`: the land at that edge of a lake or continent.
  Only for `places`, `seas` and `labels`.

`size` is a fraction of width and height separately, so `size: 0.3` (one number) is round.
`dist`, `radius`, mountain `width` and `islands.size` are fractions of the shorter side.
River `width` is in pixels: 1 is a stream, 4 a great river.

## Recipe

Every field is optional; `{}` gives a random world.

```jsonc
{
  "size": "M",                 // S 1024×768 · M 1536×1152 · L 2048×1536 · XL 2560×1920 · or [w, h]
  "seed": "ANY-TEXT",          // same recipe + seed = same map
  "theme": "classic",          // classic | ruin | dusk

  // Land: either continents...
  "continents": [
    { "name": "Aldenmark", "at": [0.34, 0.5], "size": [0.42, 0.62], "rotate": -12 },
    { "name": "Varsland", "points": [[0.62,0.22],[0.86,0.18],[0.92,0.45],[0.66,0.72]] },
    { "carve": true, "at": [0.36, 0.52], "size": 0.1 }          // cut out water: bays, inner seas
  ],
  "islands": { "count": 8, "size": 0.025, "area": { "shape": "rect", "at": [0.5, 0.9], "size": [0.9, 0.15] } },
  // ...or a procedural layout
  "archetype": "classic",      // classic | innersea | twin | pangaea | archipelago | shattered
  "land": 0.31,                // land share (procedural only)

  "climate": { "mountains": 0.27, "rivers": 1, "cold": 1, "autumn": true, "lakes": 1 },

  "regions": [                 // paint existing land
    { "ground": "sand", "at": [0.8, 0.62], "size": [0.2, 0.22] },
    { "cover": "forest", "density": 0.6, "points": [[0.4,0.2],[0.5,0.2],[0.5,0.4]] },
    { "landmass": "Aldenmark", "ground": "snow" }               // a whole landmass
  ],
  "mountains": [ { "points": [[0.2,0.25],[0.16,0.5]], "width": 0.06, "kind": "crags", "snowcaps": true } ],
  "lakes": [ { "name": "Lake Mir", "at": [0.3, 0.32], "size": 0.08 } ],
  "rivers": [ { "points": [[0.2,0.42],[0.33,0.52]], "width": 2.2, "meander": 0.6 } ],  // source → mouth

  "places": [
    { "type": "kaiserburg", "name": "Kronstadt", "at": { "shore_of": "Lake Mir", "dir": "n" } },
    { "type": "port", "at": { "near": "Kronstadt", "dir": "e", "dist": 0.03 } },
    { "type": "lighthouse", "name": false, "at": [0.6, 0.3], "radius": 0.03 }
  ],
  "features": 1,               // density of automatic places; 0 = only yours
  "auto_exclude": ["volcano"], // types the automatic pass must not add

  "seas": [ { "name": "Western Reach", "at": "w", "size": 2 } ],
  "labels": [ { "text": "HERE BE DRAGONS", "at": [0.9, 0.92], "style": "red" } ],
  "names": true,               // false = no invented names
  "auto_names": { "lands": true, "seas": true, "places": true }
}
```

**Shapes.** These take `continents`, `regions`, `lakes`, `mountains` and `islands.area`:
- `ellipse`: `at`, `size`, `rotate`. This is the default.
- `polygon`: `points`.
- `path`: `points` plus `width`. Mountains are always paths.
- `rect`: `at`, `size`.

Edges are ragged. Set `roughness` from 0 (exact) to 1.5 to change that.

**Fields:**
- `name: false` leaves a place unlabelled.
- `radius` (default 0.08) is how far a place may move to find room.
- `density` (0–1) makes cover patchy.
- `override: true` lets cover replace mountains.
- `foothills: false` drops the hills around a range.

## Vocabulary

- **ground:** `grass`, `meadow`, `sand`, `snow`, `swamp`, `waste`, `lava`, `water`
- **cover:** `none`, `forest`, `jungle`, `pine`, `autumn`, `deadwood`, `hills`, `mountain`, `snowpeak`, `crags`
- **label styles:** `white`, `gold`, `sea`, `red`. `size: 2` is large.

| group | place types |
|---|---|
| Castles | `kaiserburg` Capital, `castle`, `schloss` Palace, `festung` Fortress, `hillburg` Crag Keep, `wasserburg` Moat Castle, `ordensburg` Brick Castle |
| Towns | `city`, `town`, `fachwerk` Timber Town, `walled`, `market`, `abbey`, `village`, `igloo` Snow Hut, `camp`, `windmill`, `port` Dock ᵂ |
| Dungeons | `cave`, `tower`, `shrine`, `pyramid`, `ruins`, `volcano`, `portal` |
| Landmarks | `lighthouse`, `crystal`, `stones`, `oasis`, `signpost` |
| Other | `bridge_h` ᵂ, `bridge_v` ᵂ, `ship` ᵂ, `whirlpool` ᵂ, `reef` ᵂ, `airship` |

ᵂ = placed on water. Docks and bridges look for a shore. Land places avoid mountains, except
`cave`, `volcano`, `tower` and `hillburg`.

## Behaviour to know

- Regions never create land. A `ground` change also adjusts what grows there: deserts lose
  trees, and snow turns woods to pine.
- Trees and hills grow around mountains, not over them, unless you set `override`.
- Rivers carry on until they meet water, and cut a valley through mountains.
- A `kaiserburg`, `pyramid`, `volcano`, `portal` or `airship` you place is never duplicated by
  the automatic pass.
- Orange patches are autumn woods. Set `climate.autumn: false` to remove them.
- Unknown fields and values produce warnings.
- **Stability.**
  - Changing `continents` or `islands` re-rolls all the automatic detail.
  - Other edits re-roll the automatic towns and names only.
  - Your own places and names never change.
  - To fix the exact set of towns, set `"features": 0` and list them yourself.

## Examples

- [`two-kingdoms.json`](examples/two-kingdoms.json): hand-shaped continents, an inner lake,
  ranges, rivers, named places and seas.
- [`nordheim-sudmark.json`](examples/nordheim-sudmark.json): written from a one-paragraph
  brief. Uses `landmass`, `shore_of` and a named lake.
- [`pirate-isles.json`](examples/pirate-isles.json): a procedural archipelago with named places.

## Code

- `js/recipe.js`:
  - `buildFromRecipe(recipe)` returns `{ world, theme, warnings, places, rivers }`
  - `describeWorld(world)`
  - `vocabulary()`
- `js/generate.js`: terrain generation, `populate` and `nameWorld`.
- `js/render.js`: `renderRect` renders to an RGBA `Uint32Array`.
- `tools/forge.mjs`: the CLI. `tools/png.mjs` is its PNG encoder.
