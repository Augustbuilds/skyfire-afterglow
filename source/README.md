# SKYFIRE: AFTERGLOW (Claude's build)

An arcade "flow" flight game made with three.js. You fly a jet down the **Serpent River**, a 20 km river canyon loop carved through a procedural island at golden hour. The loop runs through red-rock slot canyons, granite gorges, autumn forests and turquoise shallows.

## Play
Double-click **PLAY.command**. It starts a tiny local server and opens Chrome at http://localhost:8765.
If macOS blocks it, right-click it, choose **Open**, then confirm. You can also start it from Terminal with `node serve.mjs` and open http://localhost:8765.

There is no build step and no `npm install`. Everything is bundled and runs offline.

## How to score
- **Rings.** Fly through the golden rings to raise your combo. A dead-centre pass counts as **PERFECT** (×2.5 points). Each ring in the combo raises the multiplier (up to ×8), and each ring chime plays one note higher than the last.
- **Skimming.** Below 32 m you build a multiplier (×2…×5). Below 11 m it becomes **DANGER CLOSE**, which earns more. Skimming water throws up a rooster tail of spray.
- **Boost** (SPACE). Breaking ~1000 km/h triggers a **SONIC BOOM** with a vapor cone and shockwave. Boost refills from rings and low flying.
- **Treetop** bonus for skimming close over trees.
- A crash ends the run. You respawn at the next ring in about 3 s, so you can go straight into "one more try". Your high score and best lap are saved.

## Controls
| Key | Action |
|---|---|
| W / S (↑ ↓) | Pitch (S = pull up). **I** inverts it |
| A / D (← →) | Bank and turn (auto-coordinated) |
| Q / E | Aileron roll (barrel rolls) |
| SPACE / Shift / Left-click | Boost |
| X / Ctrl / Right-click | Airbrake |
| Click the screen | Mouse-aim flight: the jet follows the cursor. Esc releases it |
| C | Cycle camera: chase → cockpit → wing cam → cinematic |
| V | Cinematic director; press again to skip to the next shot |
| O | Autopilot (flies the course for you, which is great for recording) |
| B | Slow-motion |
| H | Hide the HUD |
| G | Turn rings on/off (free flight) |
| T | Next time of day (Golden Hour → Pink Dawn → Clear Noon → Fire Dusk) |
| R | Restart the run |
| M | Mute |
| F | FPS counter |
| Esc / P | Pause |

A gamepad also works: left stick to fly, RT to boost, LT to brake, Y for camera, X for autopilot.

## Recording tips
- Use Chrome in full screen (⌃⌘F) at **High** or **Ultra**.
- For hands-free cinematic footage: **O** (autopilot) + **V** (cinematic director) + **H** (hide HUD). Hold SPACE now and then for boosts and sonic booms.
- For gameplay clips, keep the HUD on and fly the chase cam low over the river.
- URL options: `?q=ultra&t=dusk&jet=f14&play=1&auto=1&cam=cinema&hud=0`

## Tech
- `src/worldgen.js` (runs in a Web Worker) builds the heightfield, carves the canyon along a smoothed spline, terraces the red-rock strata, bakes soft sun shadows and AO, and places about 80k trees.
- The terrain shader uses triplanar rock, the strata palette, beaches, wet lines and snow, and blends in the baked light plus a real-time jet shadow.
- Water uses planar reflections, depth-tinted shallows, shore foam and sun glitter.
- Fog is height-based aerial perspective that matches the procedural sky (with cirrus) and the sun-lit cumulus impostors.
- Post-processing: god rays → bloom → ACES → grade (speed blur, fringe, vignette, grain) → SMAA.
- All audio is synthesised live with WebAudio: engine, wind, afterburner, sonic boom, and pentatonic ring chimes.

Credits: aircraft models by manilov.ap (Sketchfab, CC BY 4.0) · rock/grass textures from ambientCG (CC0) · water normals from three.js examples (MIT) · three.js r181 (MIT).
