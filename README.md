# Overworld Forge

A fast, dependency-free browser app for making 16-bit JRPG-style world maps.

**▶ Live app: https://semajyllek.github.io/overworld-forge/**  
Source: https://github.com/semajyllek/overworld-forge

![Overworld Forge: a generated Classic Realms world in Forge mode](docs/screenshot.jpg)

## Run

ES modules need to be served over HTTP:

```sh
cd worldmapgen
python3 -m http.server 8765
# open http://127.0.0.1:8765
```

## Modes

**I · Forge.** Generate whole worlds from a seed. The archetypes are Classic Realms, Inner Sea, Twin Continents, Pangaea, Archipelago and Shattered World. Sliders set land %, mountain %, rivers, feature density and frost.

**II · Craft.** Edit by hand, down to single pixels.

| Key | Tool |
|---|---|
| H / Space | Pan |
| B | Brush terrain. Right-click paints sea or clears cover |
| L | Lasso a landmass in the chosen ground or cover type. Right-drag carves sea |
| F | Fill a region |
| N | Naturalize: scrub over coasts and borders to roughen them |
| S | Stamp features. Click places, drag moves, right-click removes, Alt keeps trees |
| E | Erase features, cover, pixels, or back to sea |
| P / I | Pixel pencil and eyedropper. Right-click restores the generated art |
| T | Labels: click to write, click a label to edit, drag to move, right-click to delete |
| G, 0, [ ] | Grid, fit to view, brush size |
| M | Minimap (off by default; appears only when zoomed in) |
| ? | Shortcut help |
| Ctrl/⌘+Z | Undo. Add Shift to redo |

**Grow biomes on land** runs the generator's climate, mountain, river and feature passes on any shape you drew.

**Place names.** Every generated world invents its own language and uses it to name continents (gold), seas, towns and dungeons. Labels are drawn in a hand-made 5×7 pixel font and placed so they never cover a sprite. **Name everything** re-rolls the language, and the Text tool lets you write your own.

**Tidy panel.** Every panel section (Shape, Map size, Land tools, each feature category, and so on) folds away with a click on its heading, and the app remembers which ones you left open.

**Share a world.** The address bar always holds the seed and settings. **Copy world link** gives you a URL that regenerates the same world (hand edits aren't included; use **File → Save** for those).

## Maps from a description (for LLMs and scripts)

Describe a map as a JSON **recipe**: continents, regions, mountain ranges, rivers, named castles
and towns, seas and labels. The forge fills in everything else:

```sh
node tools/forge.mjs examples/two-kingdoms.json -o map.png --save map.json
```

It prints a JSON report with any warnings and a description of the result: landmasses, biomes,
and every place with its position. An LLM can check that report against the brief and adjust.
Recipes also open directly in the app (File → Open map…) for finishing by hand.
[AGENTS.md](AGENTS.md) is the full guide for agents, and [llms.txt](llms.txt) points to it.

## Architecture

- `js/world.js`: per-pixel class layers (ground and cover), sparse feature stamps, a pixel-override layer, and save/load.
- `js/render.js`: a pure function from layers to RGBA. Every visual (foam lines, shelf water, cliffs, rims, tree canopies, mountain ranges) is derived from class plus neighbourhood, using distance fields and jittered sprite lattices. Any edit therefore re-renders only a dirty rectangle, and the art around it heals itself.
- `js/generate.js`: the generator pipeline:
  - continents built from lobes and bays;
  - domain-warped fBm, with sea level chosen by percentile;
  - mountain spines that follow each continent's principal axis;
  - a rain-shadow climate;
  - biomes cleaned up with majority filtering;
  - priority-flood rivers;
  - noise-warped upsampling;
  - terrain-scored feature placement.
- `js/sprites.js`: original hand-authored feature sprites, outlined automatically.
- `js/labels.js`: the pixel font, label rendering, and the per-world name generator.
- `js/worker.js`: runs generation and archetype thumbnails in a background thread, so large worlds don't freeze the UI.
- `js/icons.js`: the 11×11 pixel-art tool icons.
- `js/palette.js`: three themes (Classic, Ruin, Twilight).

The reference screenshots were used only to measure palettes and proportions: land is about 25–35% of these maps, and mountains and bare dirt are roughly 35–50% of the land. No game art is copied.
