# Space Station Escape

A WebXR escape room built with [three.js](https://threejs.org), for a VR headset's browser or a laptop with mouse and keyboard. You start locked in the cargo bay. Solve its puzzle and the light above the engine room door turns green. Then press the button beside the door to open it. Shut down its crystal to open the door to the bridge, which is not built yet.

## The puzzles

Every puzzle is a new version that can always be solved. Choose easy, medium or hard in the start menu. `LEVELS` at the top of `game.js` says what each one changes.

### Cargo bay

Each playthrough picks one of these at random.

- **Cargo clues:** crates are scattered around the room, with symbols that show what is in each. Picture rules on a notepad, which you also have to find, say which pad each one goes on. Hold a button to bring the notepad up to your face. There is exactly one answer.
  - A crate, an arrow and the pads: it goes on a green pad, or not on the crossed out one.
  - Two crates side by side under a two-way arrow, in green: they are next to each other, either way round.
  - The same two crates both ways round, each crossed out in red: they are not next to each other.
  - A long arrow from one crate to another: the first is somewhere to the left of the second.
- **Power routing:** power channels wind between tiles all around the room. Walk up to the tiles and turn them to join up a line from the generator to the door.
- **Crystal scanner:** a hologram in the middle of the room shows a crystal, and one of the boxes holds it. The scanner paints the flat outline of what is inside on the side you point at, and it soon fades. One side is never enough to be sure, so walk around the boxes. Then put the right one on the loading pad.

### Engine room

The room is a ring around a floating crystal, held in a force field and fed by tendrils of energy from the ceiling. The consoles stand around it. Its puzzles follow one beat, which you hear, and see in the lamps, the strips along the wall and the crystal. They come one after another: each rises out of a hatch in the floor once the one before it is solved. Another will follow these two.

- **Shutdown:** press the blue start button. Pictures of the buttons on your controller, or of keys on a laptop, fall down the screens: the left console is for the left hand and the right one for the right hand. In the headset each falling picture is a small controller with one part lit: the trigger at the front, the grip at the side, or a letter button where it really is. The lanes follow the same order from left to right, and a large controller below them shows the next press. Press each as it reaches the line at the bottom, and keep it down while a bar follows it. The first stage is for the right hand, the second for the left, and the third for both. Later stages also have quick doubles and bars.
- **Pistons:** four pistons, two for each hand, pump in a pattern that comes round again and again. Press a piston's button as its cap reaches the ring. Two caps on one piston need two quick presses. The outer two are for the triggers and the inner two for the grips. The first stage uses only the outer two, and later ones all four.

A mistake restarts the stage, or on hard the whole puzzle, but never the puzzles before it. Each finished stage cuts off some of the tendrils, until the crystal goes dark after the last one. While a puzzle runs, its buttons and keys do nothing else. Walk away, or press R on a laptop, to stop.

Pausing freezes everything. In the engine room, a stage that was being played goes back to the start of the beat that was interrupted, and four beats are counted in before it goes on. Esc opens the menu without pausing, which stops the puzzle, unless the game is already paused.

The game learns how late your presses arrive, up to 0.15 seconds, and makes up for it.

Add `?shipment=1234` to the address to replay the puzzle with that number, shown in the corner of the screen. Add `?puzzle=cargo`, `power` or `scanner` to choose the type, `?difficulty=easy`, `medium` or `hard`, and `?room=engine` to start in the engine room, or `?room=pistons` at its second puzzle. Join several with `&`.

## Try it on a laptop

Open `index.html` in Chrome or Edge by double-clicking it, then press **Play with mouse and keyboard**. There is nothing to install or build.

VR itself needs an `https://` address, such as the GitHub Pages site.

The picture in the headset is drawn at 1.2 times the browser's own size, to be sharper on a Quest 2. If it ever stutters, add `?scale=1` to the address.

## Controls

| | Laptop | Headset |
|---|---|---|
| Look | Mouse | Your head |
| Move | W A S D, Shift to run | Left stick |
| Turn | Mouse, or Q and E | Right stick |
| Scan a box | Click it | Right trigger |
| Walk around a box | Q and E | Walk, or left stick |
| Pick up a crate | Click it | Hold grip or trigger |
| Pick up the notepad | Click it | Grip or trigger |
| Read the notepad | Hold Space | Hold X |
| Pick up a scanned box | F or right-click | Hold grip |
| Place it | Look at a pad and click | Let go over a pad |
| Turn a tile | Click it | Point and pull the trigger |
| Play the shutdown | A S D F and H J K L | X, Y, A, B, triggers and grips |
| Start the shutdown | Click the blue button, or Enter | Point and pull the trigger |
| Throw | Right-click or F | Let go while swinging |
| Open the solved door | Click the button beside it | Point at the button and pull the trigger |
| Pause, and go on | P | Push either stick in |
| Put everything back | R | A |
| New puzzle | N | Hold B or Y for a second |

## Version number

The start menu shows the version, set in one place: `#version` in `index.html`. Raise it in every pull request that changes the game, as major.minor.patch: minor for a new feature (0.8.1 to 0.9.0), patch for a fix (0.8.1 to 0.8.2). 1.0.0 is for the finished game.

## Files

- `index.html` and `style.css`: the start menu
- `puzzles.js`: makes the puzzles
- `engine.js`: the engine room and its puzzles
- `industrial.js`: the worn metal of both rooms: its textures, material and shapes
- `cargo-bay.js`: what the cargo bay is built from; `game.js` keeps plain, unseen boxes in the same places to walk into and point at
- `baked-light.js` and `baked-bay.js`: the light and soft shadows of the engine room and the cargo bay, worked out ahead of time by `tools/bake-light.js`. Run that again after changing the shape of a room, its furniture or a lamp (up to ten minutes), with `ring` for the engine room or `bay` for the cargo bay:

  ```
  npm install --no-save playwright && node tools/bake-light.js bay
  ```

- `game.js`: the rest of the game; speeds and sizes are at the top
- `tests/`: puzzle checks, run with `node --test tests/*.test.js`
- `vendor/three.min.js`: three.js 0.188.0, bundled as one plain script for older headset browsers. To rebuild it, install `three@0.188.0` and `esbuild` with npm and run:

  ```
  npx esbuild node_modules/three/build/three.module.js --bundle --minify --format=iife --global-name=THREE --target=chrome80 --legal-comments=inline --outfile=vendor/three.min.js
  ```
