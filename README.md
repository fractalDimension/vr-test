# Space Station Escape

A WebXR escape room built with [three.js](https://threejs.org), for a VR headset's browser or a laptop with mouse and keyboard. You start locked in the cargo bay. Solve its puzzle and the engine room door opens, with a green light above it. The engine room and the bridge are not built yet.

## The puzzle

The screen lists clues about which crate goes on which pad. Every playthrough makes new clues, and each puzzle is checked to have exactly one answer. Set `PAD_COUNT` at the top of `game.js` (3 to 6) to change the difficulty. Add `?shipment=1234` to the address to replay the puzzle with that number, shown in the corner of the screen.

## Try it on a laptop

Open `index.html` in Chrome or Edge by double-clicking it, then press **Play with mouse and keyboard**. There is nothing to install or build.

VR itself needs an `https://` address, such as the GitHub Pages site.

## Controls

| | Laptop | Headset |
|---|---|---|
| Look | Mouse | Your head |
| Move | W A S D, Shift to run | Left stick |
| Turn | Mouse | Right stick, in steps |
| Pick up a crate | Click it | Hold grip or trigger |
| Place it | Look at a pad and click | Let go over a pad |
| Throw | Right-click or F | Let go while swinging |
| Put the crates back | R | A or X |
| New puzzle | N | Hold B or Y for a second |

## Files

- `index.html` and `style.css`: the start menu
- `puzzles.js`: makes the puzzles
- `game.js`: the rest of the game; speeds and sizes are at the top
- `tests/`: puzzle checks, run with `node --test tests/*.test.js`
- `vendor/three.min.js`: three.js 0.188.0, bundled as one plain script for older headset browsers. To rebuild it, install `three@0.188.0` and `esbuild` with npm and run:

  ```
  npx esbuild node_modules/three/build/three.module.js --bundle --minify --format=iife --global-name=THREE --target=chrome80 --legal-comments=inline --outfile=vendor/three.min.js
  ```
