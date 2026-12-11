# Skyfire: Afterglow

A design by [innocrafted codes](https://codes.innocrafted.com) · [@Augustbuilds](https://x.com/Augustbuilds). Built with Claude.

An arcade flow flight game. Fly a jet down the Serpent River, a 20 km canyon loop at golden hour: thread rings, skim the
water, break the sound barrier. **[Play it live](https://codes.innocrafted.com/play/skyfire-afterglow/)**.

![Golden hour on the Serpent River](examples/serpent-river/poster.webp)

## Features

- An arcade flow flight down the Serpent River, a 20 km canyon loop at golden hour.
- The scenery changes as you fly: red-rock slot canyons, granite gorges, autumn forest and turquoise shallows.
- Golden rings build a combo up to ×8, and each ring in a combo chimes one note higher.
- Skim the water for a multiplier, go lower for DANGER CLOSE, and boost through the sound barrier for a sonic boom.
- Crash and you're back at the next ring in three seconds.
- Four times of day: Golden Hour, Pink Dawn, Clear Noon and Fire Dusk.
- Chase, cockpit and wing cameras, a cinematic director, autopilot and slow motion. Gamepads work.

## How it's made

- **three.js r181**, vendored behind an import map. There is no build step. The source is in [source/](source/README.md).
- `src/worldgen.js` runs in a Web Worker: it builds the heightfield, carves the canyon along a smoothed spline, terraces the strata, bakes light and places about 80,000 trees.
- Water has planar reflections and depth tint, the sky is procedural, and post-processing adds god rays, bloom and ACES tone mapping.
- All audio is synthesised.

## Assets and licences

| Asset | Author | Licence |
|---|---|---|
| Aircraft models | manilov.ap (Sketchfab) | CC BY 4.0, credit required |
| Rock and grass textures | ambientCG | CC0 |
| Water normals | three.js examples | MIT |
| three.js | three.js authors | MIT |
| Game code | Original | MIT |

## Controls

| Key | Action |
|---|---|
| W / S or ↑ / ↓ | Pitch (I inverts it) |
| A / D or ← / → | Bank and turn |
| Q / E | Barrel roll |
| Space / Shift / left-click | Boost |
| X / Ctrl / right-click | Airbrake |
| Click the screen | Mouse-aim flight (Esc releases it) |
| C / V | Cameras / cinematic director |
| O / B / H | Autopilot / slow motion / hide HUD |
| T / R / M | Time of day / restart / mute |

URL options set the quality, time, jet, camera and HUD: `?q=ultra&t=dusk&jet=f14&auto=1&cam=cinema&hud=0`.

To render any example to a video on your own machine, use [innocrafted-render](https://github.com/Augustbuilds/innocrafted-render): `node render.mjs ../skyfire-afterglow --list`.

## Use the skill

Give your coding assistant [SKILL.md](SKILL.md) when starting a flight game. To use it in a chat, copy an example's JSON and
replace the title and scene with your idea.

| Example | JSON prompt |
|---|---|
| Serpent River | [serpent-river.json](examples/serpent-river/serpent-river.json) |
| Slot Canyon | [slot-canyon.json](examples/slot-canyon/slot-canyon.json) |

## Run the game

No build step: `cd source && node serve.mjs`, then open http://localhost:8765. Scoring, controls
and gamepad support are in the [game's README](source/README.md).

## Credits

Aircraft models by manilov.ap (Sketchfab, CC BY 4.0), rock and grass textures from ambientCG (CC0), water normals from the
three.js examples (MIT), three.js r181 (MIT). Code: [MIT licence](LICENSE).
