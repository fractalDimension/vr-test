# VR Test

A small WebXR scene built with [three.js](https://threejs.org). You can walk around, pick up objects, stack them and throw them, either in a VR headset's browser or on a laptop with mouse and keyboard.

## Try it on a laptop

Open `index.html` in Chrome or Edge by double-clicking it, then press **Play with mouse and keyboard**. There is nothing to install or build.

VR itself needs an `https://` address, such as the GitHub Pages site.

## Controls

| | Laptop | Headset |
|---|---|---|
| Look | Mouse | Your head |
| Move | W A S D, Shift to run | Left stick |
| Turn | Mouse | Right stick, in steps |
| Grab | Click to pick up, click again to put down | Hold grip or trigger |
| Throw | Right-click or F | Let go while swinging |
| Reset objects | R | A or X |

## Files

- `index.html` and `style.css`: the start menu
- `game.js`: the whole game; speeds and sizes are at the top
- `vendor/three.min.js`: three.js 0.188.0, bundled as one plain script for older headset browsers. To rebuild it, install `three@0.188.0` and `esbuild` with npm and run:

  ```
  npx esbuild node_modules/three/build/three.module.js --bundle --minify --format=iife --global-name=THREE --target=chrome80 --legal-comments=inline --outfile=vendor/three.min.js
  ```
