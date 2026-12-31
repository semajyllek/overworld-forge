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
| G, 0, [ ] | Grid, fit to view, brush size |
| Ctrl/⌘+Z | Undo. Add Shift to redo |

**Grow biomes on land** runs the generator's climate, mountain, river and feature passes on any shape you drew.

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
- `js/palette.js`: three themes (Classic, Ruin, Twilight).

The reference screenshots were used only to measure palettes and proportions: land is about 25–35% of these maps, and mountains and bare dirt are roughly 35–50% of the land. No game art is copied.
