# Skyfire: Afterglow

An [innocrafted codes](https://github.com/Augustian24/innocrafted-codes) design skill by [@Augustbuilds](https://x.com/Augustbuilds). Built with Claude.

An arcade flow flight game. Fly a jet down the Serpent River, a 20 km canyon loop at golden hour: thread rings, skim the
water, break the sound barrier. **[Play it live](https://codes.innocrafted.com/play/skyfire-afterglow/)**.

![Golden hour on the Serpent River](examples/serpent-river/poster.webp)

## Use the skill

Give your coding assistant [SKILL.md](SKILL.md) when starting a flight game. To use it in a chat, copy an example's JSON and
replace the title and scene with your idea.

| Example | JSON prompt |
|---|---|
| Serpent River | [serpent-river.json](examples/serpent-river/serpent-river.json) |
| Slot Canyon | [slot-canyon.json](examples/slot-canyon/slot-canyon.json) |

## Run the game

No build step: `cd skills/skyfire-afterglow/source && node serve.mjs`, then open http://localhost:8765. Scoring, controls
and gamepad support are in the [game's README](source/README.md).

## Credits

Aircraft models by manilov.ap (Sketchfab, CC BY 4.0), rock and grass textures from ambientCG (CC0), water normals from the
three.js examples (MIT), three.js r181 (MIT). Code: [MIT licence](LICENSE).
