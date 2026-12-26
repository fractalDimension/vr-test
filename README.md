# Space Station Escape

A WebXR escape room built with [three.js](https://threejs.org), for a VR headset's browser or a laptop with mouse and keyboard. You start locked in the cargo bay. Solve its puzzle and the engine room door opens, with a green light above it. The engine room and the bridge are not built yet.

## The puzzles

Each playthrough picks one of these at random and makes a new version that can always be solved.

- **Cargo clues:** the screen lists clues about which crate goes on which pad. There is exactly one answer. `PAD_COUNT` at the top of `game.js` (3 to 6) sets the difficulty.
- **Power routing:** turn the tiles to join up a line from the generator to the door. `ROUTE_SIZE` at the top of `game.js` sets the difficulty.

Add `?shipment=1234` to the address to replay the puzzle with that number, shown in the corner of the screen. Add `?puzzle=cargo` or `?puzzle=power` to choose the type.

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
| Turn a tile | Click it | Point and pull the trigger |
| Throw | Right-click or F | Let go while swinging |
| Put everything back | R | A or X |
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
