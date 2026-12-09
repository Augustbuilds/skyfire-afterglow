---
name: skyfire-afterglow
description: Build arcade "flow" flight games in Three.js — one glowing course through a procedural canyon at golden hour, combos and skimming, sonic booms and one-more-try pacing, with no build step.
---

# Skyfire: Afterglow

Make flying feel like flow, not simulation. A single looping course runs through a landscape at its most beautiful hour. The game rewards risk, keeps the screen calm, and never punishes for long: crash, and you're back at the next ring in three seconds.

## The course

Lay one closed loop (the Serpent River is about 20 km) along a smoothed spline, and carve a canyon into the terrain along it. Change the scenery as the loop goes: red-rock slot canyons with terraced strata, granite gorges, autumn forest, then turquoise shallows. Put the rings on the racing line, with a few placed to tempt the player lower or tighter.

## The look

- **Light:** golden hour by default, with pink dawn, clear noon and fire dusk one key away. The sun is low and the shadows are long.
- **Terrain:** triplanar rock with a strata palette, then beaches, wet lines and snow. Baked soft shadows and ambient occlusion are blended with a real-time shadow of the jet.
- **Water:** planar reflections, depth-tinted shallows, shore foam, sun glitter, and a rooster tail of spray when you skim it.
- **Air:** height-based fog that matches the procedural sky, high cirrus, and sun-lit cumulus impostors.
- **Post:** god rays, bloom, ACES tone mapping, a grade, speed blur, light chromatic fringe, vignette, grain and SMAA.
- **HUD:** minimal — speed, boost, combo, a small map. The landscape is the show.

## Scoring that rewards risk

- **Rings** build a combo multiplier up to ×8. A dead-centre pass is PERFECT and scores 2.5×.
- **Skimming** below 32 m builds a ×2–×5 multiplier. Below 11 m it becomes DANGER CLOSE and pays more. A treetop bonus works the same way over forest.
- **Boost** past about 1,000 km/h triggers a sonic boom, with a vapour cone and a shockwave. Boost refills from rings and low flying.
- Keep the high score and best lap in local storage.

## Feel

Banking turns automatically, and Q/E perform barrel rolls. The airbrake gives control in tight sections. Mouse-aim flight follows the cursor. Gamepad works: left stick to fly, triggers for boost and brake. Pitch can be inverted.

## Sound

All audio is synthesised: engine and wind, afterburner, the sonic boom, and pentatonic ring chimes. Each ring in a combo plays one note higher than the last, so a good run plays a melody.

## Cameras for recording

Chase, cockpit, wing cam and a cinematic director with shot changes. Autopilot flies the course on its own, and slow motion and a hidden HUD give clean footage. URL options set the quality, time of day, jet, camera and HUD, for example `?q=ultra&t=dusk&auto=1&cam=cinema&hud=0`.

## Build it

There is no build step. The source is in [source/](source/README.md): vendored three.js r181 behind an import map, world generation in a Web Worker (`src/worldgen.js` builds the heightfield, carves the canyon, terraces the strata, bakes light and places about 80k trees), and a tiny static server (`node serve.mjs`). Everything runs offline. Credit every third-party asset.

## Before you ship

- From launch to flying takes under 10 seconds.
- A crash returns you to the next ring in 3 seconds.
- The combo chimes rise in pitch.
- The world worker never blocks the frame.
- Each time of day is a complete look, not just a tint.

## Prompts

Deliver each scene prompt as branded JSON with brand, author, flavour, title and prompt fields. Keep the flavour set to "Skyfire: Afterglow" and give each new example its own title. See [Serpent River](examples/serpent-river/serpent-river.json).
