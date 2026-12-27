'use strict';
/* global THREE, game, WALL, DOOR, BUTTON_REACH, COLORS, scene, raycaster, renderer, keys, audio, createDoor, setDoor,
   updateDoor, findDoorButton, headPosition, drawBoxes, addPanel, camera, createTexture, createRandom, font, playTones,
   createShutdownPuzzle, createPistonsPuzzle, industrial, Parts, createStationMaterial, ATLAS, pistonAt, PISTON_RISE, createJudge, hint */

// The engine room: a circular walkway, called the Ring, around a floating crystal that powers the
// station. The consoles stand around the crystal. Its puzzles all follow one beat. Loaded before game.js, which calls
// engineRoom.build() once everything used here exists.

const RING = {
  sides: 16,                         // the outer wall is made of flat panels
  radius: 5.2,                       // from the middle to the front of each panel
  rail: 2.25,                        // from the middle to the railing around the crystal
  keepOut: 2.75,                     // how close to the middle you can walk
  height: 3.7,
};
const RING_STEP = (Math.PI * 2) / RING.sides;
// It lines up with the cargo bay's door, DOOR, which is defined later.
// Side 0 is the way in, and the numbers go clockwise from there. Side 8 is straight across.
const RING_CENTER = { x: 2.4, z: -6.005 - RING.radius };
const ENTRY_SIDE = 0;
const EXIT_SIDE = RING.sides / 2;

// The consoles face outwards. The shutdown pair is on the far side, so that it hides from the way in.
const CONSOLE = {
  distance: 2.5,                     // from the middle of the room to the front of a console
  width: 1.2, depth: 0.5,
  boardHeight: 0.95,                 // the middle of the buttons
  screenWidth: 1.06, screenHeight: 0.64, screenY: 1.54, screenZ: -0.3,
};
const SHUTDOWN_ANGLES = [Math.PI + 0.272, Math.PI - 0.272]; // the left console, then the right one

// Where the next puzzles rise out of the floor, each once the one before it is finished. Both spots
// are in view from the shutdown consoles. Pistons is at the first; the second is for the puzzle after it.
const HATCH_SIDES = [5, 11];
const HATCH = { width: 1.5, depth: 0.66, out: 2.23 }; // out is from the middle of the room to the middle of the hatch
const RISE = {
  seconds: 3, depth: 1.75,
  open: 0.25,                        // the part of that time in which the hatch slides open
  within: 0.85,                      // it then waits until you are this close, in radians around the crystal, and look at it
};
const EXIT_BUTTON_OUT = 0.4;         // how far its button stands out from the wall
const PUZZLE_REACH = 3;              // walk further away than this and the puzzle waits for you

// The crystal and what surrounds it. Its glow is its own colour, not a light.
const CRYSTAL = {
  y: 1.95,                           // the middle of the crystal and of its force field
  field: { radius: 1.3, height: 1.48, detail: 4, line: 0.013 },
  tendrils: 3,                       // for each stage of every puzzle, up to MOST_TENDRILS in all; finishing a stage cuts them off
};
const LANE = 0.21;                   // between the middles of two buttons, and of the symbols that fall towards them
const FALL = {
  beats: 2.5,                        // how long a symbol is in view before it has to be pressed
  size: 0.094, controllerSize: 0.15, // of a key, and of a picture of a controller
  line: 0.09, header: 0.09,          // from the bottom of the screen to the line, and from the top to where they appear
  most: 48,                          // drawn at once on one screen
};
const RESUME_DELAY = 0.4;            // seconds between the end of a pause and the count in
const LOOK_AHEAD = 0.25;             // seconds of sound planned in advance, so a slow frame cannot delay a beat
const LONGEST_LAG = 0.15;            // seconds of delay that the game makes up for

// What each lane is played with: the left console with the left hand, and the right with the right.
const LANES = 4;
const KEY_LANES = [['KeyA', 'KeyS', 'KeyD', 'KeyF'], ['KeyH', 'KeyJ', 'KeyK', 'KeyL']];
const HAND_LANES = [['grip', 'trigger', 'X', 'Y'], ['A', 'B', 'trigger', 'grip']];
const LANE_COLORS = ['#6fe3ff', '#ffd166', '#ff8fc7', '#b79bff'];
const PLAY_SYMBOL = 'M26 10L88 50L26 90Z';                                            // on a 100 by 100 square
// The pictures of the lanes share one image of 8 by 2 cells: the lanes, then a plain square and the start symbol.
const PLAIN_CELL = LANES * 2;
const START_CELL = PLAIN_CELL + 1;
const ARROW = 'M8 38H52V14L94 50L52 86V62H8Z';
const LANE_TONES = [262, 330, 392, 523];

const sideAngle = (side) => side * RING_STEP;

// The place of a side: x runs along it to the right, y up, and z out from the wall into the room.
function sideMatrix(side) {
  const angle = sideAngle(side);
  return new THREE.Matrix4().makeRotationY(Math.PI - angle)
    .setPosition(-Math.sin(angle) * RING.radius, 0, Math.cos(angle) * RING.radius);
}

// The place of a console, facing outwards: x runs to the right of someone in front of it, and z towards them.
function consoleMatrix(angle) {
  return new THREE.Matrix4().makeRotationY(-angle)
    .setPosition(-Math.sin(angle) * CONSOLE.distance, 0, Math.cos(angle) * CONSOLE.distance);
}

function drawSymbol(ctx, path, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(path), 'evenodd');
  ctx.restore();
}

// The pictures of the keys, in white and dark, to be tinted. With tiles, each has one behind it, for
// the buttons on the console.
function createKeyTexture(tiles) {
  return createTexture(1024, 256, (ctx) => {
    if (tiles) {
      ctx.fillStyle = '#4b5a6c';
      ctx.fillRect(0, 0, 1024, 256);
    }
    const at = (cell) => [(cell % 8) * 128, Math.floor(cell / 8) * 128];
    const addTile = (cell) => {
      const [x, y] = at(cell);
      ctx.strokeStyle = '#8fa3b8';
      ctx.lineWidth = 6;
      if (tiles) ctx.strokeRect(x + 5, y + 5, 118, 118);
    };
    const size = tiles ? 70 : 104;
    ctx.font = font(size * 0.75, 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    KEY_LANES.flat().forEach((code, cell) => {
      const [x, y] = at(cell);
      addTile(cell);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 64 - size / 2, y + 64 - size / 2, size, size);
      ctx.fillStyle = '#0d1826';
      ctx.fillText(code.slice(-1), x + 64, y + 64 + size * 0.05);
    });
    addTile(START_CELL);
    drawSymbol(ctx, PLAY_SYMBOL, at(START_CELL)[0] + 26, at(START_CELL)[1] + 26, 76, '#ffffff');
    if (!tiles) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(...at(PLAIN_CELL), 128, 128);
    }
  });
}

// ---------------------------------------------------------------- the room

// Colours of the parts. They are muted, and none of them glow, so that nothing looks like part of a puzzle.
const PAINT = {
  frame: 0x5c5a57, dark: 0x35343a, case: 0x626a66, pale: 0x9a958c, steel: 0x86868a, rail: 0x7d7468,
  copper: 0x8f5f45, pipe: 0x6b7478, rubber: 0x18171a, black: 0x1d1c21, wire: 0x4a2b28,
};
const LAMP_SIDES = [1, 5, 7, 9, 11, 13, 15];
const BROKEN_LAMP = 3;
const LAMP = { length: 1.1, out: 1.02, y: 3.44 }; // out is from the wall

// The place of something that faces outwards, at an angle around the crystal.
function placeAround(angle, out, y = 0) {
  return new THREE.Matrix4().makeRotationY(-angle).setPosition(-Math.sin(angle) * out, y, Math.cos(angle) * out);
}
const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const lying = (x, y, z) => new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z);  // a cylinder that points along z
const sideways = (x, y, z) => new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(x, y, z); // and one along x

// Walls, floor and ceiling. Every flat piece has its own area, called a chart, in the picture with the baked light.
function createRingShell(openings) {
  const charts = [];
  const plates = new Parts();
  const floor = new Parts();
  const spots = { plates: [], floor: [] };
  const white = new THREE.Color(1, 1, 1);
  const half = RING.radius * Math.tan(RING_STEP / 2);

  // corner, right and up are where the area lies in the room.
  const addChart = (x, y, width, height, corner, right, up) => {
    const chart = { x, y, width, height, corner, right, up, normal: right.clone().cross(up).normalize() };
    charts.push(chart);
    return chart;
  };
  // Corners go anticlockwise, seen from the side that shows.
  const addFace = (name, chart, corners, textureAt) => {
    const parts = name === 'floor' ? floor : plates;
    const list = corners.map((corner) => {
      const inside = corner.clone().sub(chart.corner);
      const [u, v] = [chart.right, chart.up].map((side) => inside.dot(side) / side.lengthSq());
      // From the middle of the first pixel to the middle of the last, so that neighbours never leak in.
      spots[name].push((chart.x + 0.5 + u * (chart.width - 1)) / ATLAS, (chart.y + 0.5 + v * (chart.height - 1)) / ATLAS);
      return parts.corner(corner, chart.normal, ...textureAt(corner, u, v), white);
    });
    for (let i = 2; i < list.length; i++) parts.index.push(list[0], list[i - 1], list[i]);
  };

  for (let side = 0; side < RING.sides; side++) {
    const matrix = sideMatrix(side);
    const spot = (x, y, z = 0) => new THREE.Vector3(x, y, z).applyMatrix4(matrix);
    const chartFrom = (x, y, width, height, a, b, d) => addChart(x, y, width, height, a, b.clone().sub(a), d.clone().sub(a));
    const wall = chartFrom((side % 8) * 128, 512 + Math.floor(side / 8) * 192, 128, 192, spot(-half, 0), spot(half, 0), spot(-half, RING.height));
    // One plate is as wide as a side, so its joints fall behind the ribs.
    const addWall = (x1, x2, y1, y2) => {
      if (x2 > x1 && y2 > y1) {
        addFace('plates', wall, [spot(x1, y1), spot(x2, y1), spot(x2, y2), spot(x1, y2)], (_, u, v) => [u + side * 0.5, v * RING.height / 2 + (side % 4) * 0.5]);
      }
    };
    const opening = openings[side];
    if (opening) {
      const { width, height, depth } = opening;
      const x1 = -width / 2;
      const x2 = width / 2;
      addWall(-half, x1, 0, RING.height);
      addWall(x2, half, 0, RING.height);
      addWall(x1, x2, height, RING.height);
      if (depth) {
        [
          [spot(x1, 0, -depth), spot(x2, 0, -depth), spot(x2, height, -depth), spot(x1, height, -depth)],
          [spot(x1, 0, 0), spot(x1, 0, -depth), spot(x1, height, -depth), spot(x1, height, 0)],
          [spot(x2, 0, -depth), spot(x2, 0, 0), spot(x2, height, 0), spot(x2, height, -depth)],
          [spot(x1, 0, 0), spot(x2, 0, 0), spot(x2, 0, -depth), spot(x1, 0, -depth)],
          [spot(x1, height, -depth), spot(x2, height, -depth), spot(x2, height, 0), spot(x1, height, 0)],
        ].forEach((corners, i) => {
          const chart = chartFrom(i * 128, 896, 128, 128, corners[0], corners[1], corners[3]);
          addFace(i === 3 ? 'floor' : 'plates', chart, corners, (_, u, v) => [u * chart.right.length() / 2, v * chart.up.length() / 2]);
        });
      }
    } else {
      addWall(-half, half, 0, RING.height);
    }
  }

  // The floor and the ceiling are seen from above and below.
  const reach = 5.32;
  const flat = (point) => [point.x / 2, point.z / 2];
  const ground = addChart(0, 0, 512, 512, new THREE.Vector3(-reach, 0, reach), new THREE.Vector3(reach * 2, 0, 0), new THREE.Vector3(0, 0, -reach * 2));
  const top = addChart(512, 0, 512, 512, new THREE.Vector3(-reach, RING.height, -reach), new THREE.Vector3(reach * 2, 0, 0), new THREE.Vector3(0, 0, reach * 2));
  for (let side = 0; side < RING.sides; side++) {
    const edge = [-half, half].map((x) => new THREE.Vector3(x, 0, 0).applyMatrix4(sideMatrix(side)));
    addFace('floor', ground, [new THREE.Vector3(), edge[1], edge[0]], flat);
    addFace('plates', top, [new THREE.Vector3(), ...edge].map((point) => point.setY(RING.height)), flat);
  }

  const shell = [
    new THREE.Mesh(plates.build({ spot: spots.plates }), createStationMaterial('wall', 'atlas')),
    new THREE.Mesh(floor.build({ spot: spots.floor }), createStationMaterial('floor', 'atlas')),
  ];
  for (const mesh of shell) mesh.renderOrder = 1; // after what stands in front, which saves painting it twice
  return { shell, charts };
}

// Many copies of one shape, each with its own place and colour, drawn in one go.
function drawCopies(parent, geometry, copyMaterial, list) {
  const mesh = new THREE.InstancedMesh(geometry, copyMaterial, list.length);
  list.forEach(({ matrix, color }, i) => {
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, new THREE.Color(color));
  });
  parent.add(mesh);
  return mesh;
}

const placed = (x, y, z, width, height, depth) => new THREE.Matrix4().makeScale(width, height, depth).setPosition(x, y, z);

// ---- what hangs on the walls. x runs along a side, y up and z into the room.

const wallFeatures = {
  // An air vent with slats. A broken one hangs from one corner, with some slats gone.
  vent(parts, x, y, broken = false) {
    const [width, height] = [0.86, 0.56];
    parts.box(PAINT.black, at(x, y, 0.004), width - 0.06, height - 0.06, 0.008, { bevel: 0 });
    const tilt = at(x, y, 0.035);
    if (broken) tilt.multiply(at(-width / 2, height / 2, 0.02)).multiply(new THREE.Matrix4().makeRotationZ(-0.16)).multiply(at(width / 2, -height / 2, 0));
    const add = (color, px, py, ...size) => parts.box(color, tilt.clone().multiply(at(px, py, 0)), ...size);
    for (const side of [-1, 1]) {
      add(PAINT.frame, side * (width / 2 - 0.025), 0, 0.05, height, 0.06);
      add(PAINT.frame, 0, side * (height / 2 - 0.025), width, 0.05, 0.06);
      for (const end of [-1, 1]) parts.disc(PAINT.steel, tilt.clone().multiply(lying(side * (width / 2 - 0.025), end * (height / 2 - 0.025), 0.033)), 0.011, 0.01, 6);
    }
    for (let i = 0; i < 7; i++) {
      if (broken && (i === 2 || i === 5)) continue;
      const slat = tilt.clone().multiply(at(0, (i - 3) * 0.064, 0)).multiply(new THREE.Matrix4().makeRotationX(0.65));
      parts.box(PAINT.frame, slat, width - 0.1, 0.05, 0.008, { bevel: 0.002 });
    }
  },

  // Two or three upright pipes with flanges and brackets.
  risers(parts, x, colors) {
    colors.forEach((color, i) => {
      const px = x + (i - (colors.length - 1) / 2) * 0.21;
      const radius = i % 2 ? 0.035 : 0.055;
      parts.bar(color, [px, 0.3, 0.1], [px, RING.height, 0.1], radius, 12);
      for (const y of [0.62, 2.3]) {
        for (const dy of [-0.012, 0.014]) parts.disc(PAINT.steel, at(px, y + dy, 0.1), radius + 0.028, 0.02);
        for (let k = 0; k < 6; k++) {
          const angle = k / 6 * Math.PI * 2;
          parts.disc(PAINT.dark, at(px + Math.cos(angle) * (radius + 0.016), y, 0.1 + Math.sin(angle) * (radius + 0.016)), 0.006, 0.062, 6);
        }
      }
    });
    for (const y of [1.2, 1.9, 2.75]) parts.box(PAINT.dark, at(x, y, 0.09), colors.length * 0.21 + 0.06, 0.045, 0.16);
    // A valve wheel on the first of them, long seized.
    const px = x - (colors.length - 1) / 2 * 0.21;
    parts.bar(PAINT.steel, [px, 1.55, 0.1], [px, 1.55, 0.25], 0.014);
    parts.disc(PAINT.steel, at(px, 1.55, 0.1), 0.075, 0.13);
    parts.shape(PAINT.rail, at(px, 1.55, 0.25), new THREE.TorusGeometry(0.095, 0.011, 8, 24), 0.6, 0.07);
    for (let k = 0; k < 3; k++) {
      const [dx, dy] = [Math.cos(k * 2.09 + 0.3) * 0.093, Math.sin(k * 2.09 + 0.3) * 0.093];
      parts.bar(PAINT.rail, [px, 1.55, 0.25], [px + dx, 1.55 + dy, 0.25], 0.007, 6);
    }
  },

  // A fuse box with tubes for the wires running up from it.
  junction(parts, x, y) {
    parts.box(PAINT.case, at(x, y, 0.07), 0.46, 0.62, 0.14, { bevel: 0.014 });
    parts.box(PAINT.frame, at(x, y, 0.145), 0.38, 0.54, 0.014);
    parts.box(PAINT.steel, at(x + 0.15, y, 0.16), 0.025, 0.1, 0.03);
    for (const dy of [-0.2, 0.2]) parts.bar(PAINT.steel, [x - 0.195, y + dy - 0.04, 0.15], [x - 0.195, y + dy + 0.04, 0.15], 0.012);
    for (const [i, dx] of [-0.15, -0.05, 0.05, 0.15].entries()) {
      parts.tube(PAINT.steel, [[x + dx, y + 0.3, 0.06], [x + dx, 2.45, 0.06], [x + dx, 2.62, 0.075 + i * 0.002], [x + dx, 2.92, 0.12]], 0.014, { sides: 8, pieces: 10 });
      parts.disc(PAINT.steel, at(x + dx, y + 0.325, 0.06), 0.022, 0.03, 6);
    }
    for (const at_ of [1.95, 2.3]) parts.box(PAINT.dark, at(x, at_, 0.045), 0.4, 0.03, 0.09);
  },

  // A big service hatch, bolted shut.
  access(parts, x, y) {
    parts.box(PAINT.frame, at(x, y, 0.015), 1.2, 1.5, 0.03);
    parts.box(PAINT.case, at(x, y, 0.035), 1.08, 1.38, 0.03, { bevel: 0.012 });
    for (const dy of [-0.32, 0.32]) parts.box(PAINT.case, at(x, y + dy, 0.052), 0.86, 0.5, 0.016, { bevel: 0.008 });
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, -0.33, 0.33, 1]) {
        if (dx || Math.abs(dy) === 1) parts.disc(PAINT.steel, lying(x + dx * 0.505, y + dy * 0.655, 0.055), 0.017, 0.016, 6);
      }
    }
    for (const dx of [-0.3, 0.3]) parts.tube(PAINT.steel, [[x + dx, y - 0.09, 0.05], [x + dx, y - 0.08, 0.1], [x + dx, y + 0.08, 0.1], [x + dx, y + 0.09, 0.05]], 0.011, { pieces: 10 });
  },

  // One whose cover has come off, with the wires hanging out. The cover leans on the wall below.
  torn(parts, x, y) {
    const [width, height] = [0.9, 0.7];
    parts.box(PAINT.black, at(x, y, 0.004), width, height, 0.008, { bevel: 0 });
    for (const side of [-1, 1]) {
      parts.box(PAINT.frame, at(x + side * (width / 2 + 0.02), y, 0.03), 0.06, height + 0.1, 0.06);
      parts.box(PAINT.frame, at(x, y + side * (height / 2 + 0.02), 0.03), width + 0.1, 0.06, 0.06);
    }
    for (let i = 0; i < 4; i++) parts.box(i % 2 ? PAINT.steel : PAINT.case, at(x - 0.32 + i * 0.2, y + 0.12, 0.03), 0.13, 0.28, 0.05);
    const random = createRandom(5);
    for (let i = 0; i < 8; i++) {
      const from = x - 0.36 + i * 0.1;
      const drop = 0.25 + random() * 0.55;
      const out = 0.1 + random() * 0.12;
      const drift = (random() - 0.5) * 0.25;
      parts.tube(i % 3 ? PAINT.rubber : PAINT.wire, [[from, y + 0.02, 0.04], [from, y - 0.12, 0.09], [from + drift * 0.4, y - height / 2, out], [from + drift, y - height / 2 - drop, out * 0.75]], 0.008, { sides: 5, pieces: 10 });
    }
    const cover = at(x + 0.12, 0.44, 0.2).multiply(new THREE.Matrix4().makeRotationX(-0.24)).multiply(new THREE.Matrix4().makeRotationZ(0.05));
    parts.box(PAINT.case, cover, width, height, 0.02);
    parts.box(PAINT.case, cover.clone().multiply(at(0, 0, 0.014)), width - 0.2, height - 0.2, 0.012);
  },
};
const FEATURES = {
  1: (parts) => wallFeatures.risers(parts, 0.25, [PAINT.pipe, PAINT.copper, PAINT.pipe]),
  2: (parts) => wallFeatures.access(parts, 0, 1.35),
  3: (parts) => wallFeatures.vent(parts, 0, 1.75, true),
  4: (parts) => wallFeatures.junction(parts, -0.25, 1.45),
  5: (parts) => wallFeatures.vent(parts, 0, 1.75),
  6: (parts) => wallFeatures.risers(parts, -0.35, [PAINT.copper, PAINT.pipe]),
  7: (parts) => wallFeatures.vent(parts, 0, 0.85),
  9: (parts) => wallFeatures.access(parts, 0, 1.35),
  10: (parts) => wallFeatures.risers(parts, 0.3, [PAINT.pipe, PAINT.pipe]),
  11: (parts) => wallFeatures.torn(parts, 0, 1.55),
  12: (parts) => wallFeatures.junction(parts, 0.2, 1.45),
  13: (parts) => wallFeatures.vent(parts, 0, 1.75),
  14: (parts) => wallFeatures.access(parts, 0, 1.35),
  15: (parts) => wallFeatures.risers(parts, -0.2, [PAINT.copper, PAINT.pipe, PAINT.pipe]),
};

function addWallParts(parts, openings) {
  const half = RING.radius * Math.tan(RING_STEP / 2);
  for (let side = 0; side < RING.sides; side++) {
    const opening = openings[side];
    // A steel beam in every corner: two flanges with a web between them.
    parts.base = placeAround(sideAngle(side) + RING_STEP / 2, RING.radius / Math.cos(RING_STEP / 2));
    parts.box(PAINT.frame, at(0, RING.height / 2, -0.03), 0.24, RING.height, 0.05);
    parts.box(PAINT.dark, at(0, RING.height / 2, -0.09), 0.07, RING.height, 0.1);
    parts.box(PAINT.frame, at(0, RING.height / 2, -0.15), 0.19, RING.height, 0.03);
    parts.box(PAINT.frame, at(0, 0.09, -0.1), 0.3, 0.18, 0.2, { bevel: 0.015 });
    for (const y of [0.4, 1.6, 2.8]) for (const x of [-0.065, 0.065]) parts.disc(PAINT.steel, lying(x, y, -0.168), 0.013, 0.014, 6);

    parts.base = sideMatrix(side);
    if (!opening) {
      // Skirting with a channel above it for the strip of light.
      parts.box(PAINT.dark, at(0, 0.14, 0.03), half * 2 - 0.1, 0.28, 0.07, { bevel: 0.012 });
      parts.box(PAINT.frame, at(0, 0.405, 0.025), half * 2 - 0.2, 0.05, 0.07);
    }
    // A girder above the doors, which carries the pipes.
    parts.box(PAINT.frame, at(0, 3.02, 0.03), half * 2 - 0.1, 0.05, 0.06);
    if (FEATURES[side]) FEATURES[side](parts);
  }
  // The frame of the way in, and of the exit, which matches the cargo bay's door.
  parts.base = sideMatrix(ENTRY_SIDE);
  const x = DOOR.width / 2 + 0.06;
  for (const dx of [-x, x]) parts.box(PAINT.pale, at(dx, DOOR.height / 2, 0.04), 0.12, DOOR.height, 0.12, { bevel: 0.012 });
  parts.box(PAINT.pale, at(0, DOOR.height + 0.06, 0.04), DOOR.width + 0.26, 0.12, 0.13, { bevel: 0.012 });
  parts.box(PAINT.dark, at(0, 0.005, 0), DOOR.width, 0.03, 0.2);
  parts.base = sideMatrix(EXIT_SIDE);
  for (const side of [-1, 1]) parts.box(PAINT.pale, at(side * (DOOR.width / 2 + 0.09), DOOR.height / 2, 0.045), 0.18, DOOR.height, 0.1, { bevel: 0.012 });
  parts.box(PAINT.pale, at(0, DOOR.height + 0.09, 0.045), DOOR.width + 0.37, 0.18, 0.1, { bevel: 0.012 });
  // The exit's button stands on a post, clear of the corner.
  const post = -DOOR.width / 2 - 0.4;
  parts.box(PAINT.case, at(post, 0.79, EXIT_BUTTON_OUT - 0.1), 0.3, 1.5, 0.2, { bevel: 0.015 });
  parts.box(PAINT.dark, at(post, 0.04, EXIT_BUTTON_OUT - 0.1), 0.4, 0.08, 0.3, { bevel: 0.012 });
}

function addCeilingParts(parts) {
  parts.base = new THREE.Matrix4();
  const circle = (radius, y, wave = 0) => Array.from({ length: 48 }, (_, i) => {
    const angle = i / 48 * Math.PI * 2;
    return [Math.sin(angle) * radius, y + Math.sin(i * 1.9) * wave, Math.cos(angle) * radius];
  });
  const round = { pieces: 96, closed: true };
  // Pipes around the wall, above the doors, and a fat air duct nearer to the crystal.
  parts.tube(PAINT.copper, circle(5.02, 2.93), 0.045, { ...round, sides: 10 });
  parts.tube(PAINT.pipe, circle(5.0, 3.16), 0.075, { ...round, sides: 12 });
  parts.tube(PAINT.steel, circle(5.08, 3.31), 0.02, round);
  parts.tube(PAINT.rubber, circle(5.05, 3.4, 0.02), 0.018, round);
  parts.tube(PAINT.case, circle(3.05, 3.42), 0.14, { ...round, sides: 14 });
  for (let side = 0; side < RING.sides; side++) {
    const corner = sideAngle(side) + RING_STEP / 2;
    // Beams across the ceiling, and what holds the pipes to them.
    parts.base = placeAround(corner, 0);
    parts.box(PAINT.frame, at(0, 3.66, 3.3), 0.16, 0.07, 3.8);
    parts.box(PAINT.dark, at(0, 3.6, 3.3), 0.05, 0.08, 3.8);
    parts.box(PAINT.frame, at(0, 3.555, 3.3), 0.13, 0.025, 3.8);
    parts.shape(PAINT.dark, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 3.42, 3.05), new THREE.TorusGeometry(0.147, 0.014, 6, 18), 0.9, 0.08);
    // Flanges on the wide pipe, and sleeves on the narrow one.
    const along = side % 2 ? 0.3 : -0.25;
    parts.base = placeAround(corner + along / 5, 5.0, 3.16);
    for (const dx of [-0.013, 0.013]) parts.disc(PAINT.steel, sideways(dx, 0, 0), 0.105, 0.022, 16);
    parts.base = placeAround(corner + along / 9, 5.02, 2.93);
    parts.disc(PAINT.steel, sideways(0, 0, 0), 0.056, 0.09, 12);
    parts.base = new THREE.Matrix4();
    // Cables that sag from beam to beam.
    const sag = 0.14 + (side * 7 % 5) * 0.05;
    const between = (part, out, y) => {
      const angle = corner + part * RING_STEP;
      return [-Math.sin(angle) * out, y, Math.cos(angle) * out];
    };
    const out = 3.75 + (side % 3) * 0.12;
    parts.tube(PAINT.rubber, [between(0, out, 3.54), between(0.25, out, 3.54 - sag * 0.75), between(0.5, out, 3.54 - sag), between(0.75, out, 3.54 - sag * 0.75), between(1, out + ((side + 1) % 3 - side % 3) * 0.12, 3.54)], 0.015, { pieces: 10 });
  }

  // The lamps, in long housings under the ceiling. One has come loose and hangs by one end.
  for (const side of [...LAMP_SIDES, BROKEN_LAMP]) {
    parts.base = sideMatrix(side).multiply(at(0, LAMP.y, LAMP.out));
    const { length } = LAMP;
    const broken = side === BROKEN_LAMP;
    for (const end of broken ? [-1] : [-1, 1]) parts.bar(PAINT.steel, [end * 0.45, 0.06, 0], [end * 0.45, 0.26, 0], 0.01, 6);
    if (broken) {
      parts.base.multiply(at(-0.45, 0.1, 0)).multiply(new THREE.Matrix4().makeRotationZ(-0.26)).multiply(at(0.45, -0.1, 0));
      parts.bar(PAINT.steel, [-length / 2 + 0.05, 0, 0], [length / 2 - 0.05, 0, 0], 0.018);
    }
    parts.box(PAINT.dark, at(0, 0.06, 0), length + 0.12, 0.05, 0.2);
    for (const z of [-1, 1]) parts.box(PAINT.dark, at(0, 0.035, z * 0.1), length + 0.12, 0.07, 0.014);
    for (const end of [-1, 1]) parts.box(PAINT.dark, at(end * (length / 2 + 0.03), 0, 0), 0.05, 0.09, 0.18);
  }
}

function addMiddleParts(parts) {
  const open = [EXIT_SIDE, ...HATCH_SIDES].flatMap((side) => [side - 1, side, side + 1]);
  const railHalf = RING.rail * Math.tan(RING_STEP / 2);
  for (let side = 0; side < RING.sides; side++) {
    if (open.includes(side)) continue;
    // A railing around the crystal, left open where consoles stand or will rise from the floor.
    parts.base = sideMatrix(side).multiply(at(0, 0, RING.radius - RING.rail));
    parts.bar(PAINT.rail, [-railHalf, 1, 0], [railHalf, 1, 0], 0.026, 10);
    parts.bar(PAINT.rail, [-railHalf, 0.55, 0], [railHalf, 0.55, 0], 0.016);
    parts.box(PAINT.dark, at(0, 0.06, 0), railHalf * 2, 0.12, 0.014);
    for (const end of open.includes((side + 1) % RING.sides) ? [-1, 1] : [-1]) {
      parts.bar(PAINT.rail, [end * railHalf, 0, 0], [end * railHalf, 1, 0], 0.022, 10);
      parts.shape(PAINT.rail, at(end * railHalf, 1, 0), new THREE.SphereGeometry(0.034, 10, 8), 0.2, 0.1);
      parts.disc(PAINT.steel, at(end * railHalf, 0.55, 0), 0.03, 0.05, 10);
      parts.disc(PAINT.steel, at(end * railHalf, 0.01, 0), 0.06, 0.02, 12);
    }
  }
  // Frames of the hatches in the floor. createHatches makes the halves that shut them.
  for (const side of HATCH_SIDES) {
    parts.base = sideMatrix(side).multiply(at(0, 0, RING.radius - HATCH.out));
    parts.box(PAINT.black, at(0, 0.002, 0), HATCH.width, 0.004, HATCH.depth, { bevel: 0 });
    for (const end of [-1, 1]) {
      parts.box(PAINT.frame, at(0, 0.008, end * (HATCH.depth / 2 + 0.035)), HATCH.width + 0.14, 0.016, 0.07, { bevel: 0.005 });
      parts.box(PAINT.frame, at(end * (HATCH.width / 2 + 0.035), 0.008, 0), 0.07, 0.016, HATCH.depth, { bevel: 0.005 });
    }
  }

  // The base under the crystal, and what the energy comes from on the ceiling.
  parts.base = new THREE.Matrix4();
  parts.lathe(PAINT.dark, at(0, 0, 0), [[1.62, 0], [1.62, 0.07], [1.5, 0.1], [1.42, 0.24], [1.3, 0.28], [1.05, 0.28], [1.02, 0.2], [0.78, 0.2], [0.72, 0.34], [0.5, 0.36], [0.42, 0.3], [0, 0.3]], 40);
  const upsideDown = new THREE.Matrix4().makeRotationX(Math.PI).setPosition(0, RING.height, 0);
  parts.lathe(PAINT.dark, upsideDown, [[1.6, 0], [1.6, 0.05], [1.4, 0.12], [1.3, 0.2], [0.9, 0.2], [0.8, 0.12], [0.5, 0.12], [0.42, 0.26], [0.2, 0.3], [0, 0.3]], 40);
  for (const [radius, y] of [[1.35, 3.53], [1.05, 3.47], [0.62, 3.55]]) {
    parts.shape(PAINT.copper, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, y, 0), new THREE.TorusGeometry(radius, 0.035, 8, 48), radius * 6.3, 0.22);
  }
  for (let i = 0; i < 8; i++) {
    const angle = (i + 0.5) / 8 * Math.PI * 2;
    // Claws that hold the base down, with bolts and a cable each, and clamps around the coils above.
    parts.base = placeAround(angle, 1.36);
    parts.box(PAINT.case, at(0, 0.2, 0), 0.2, 0.26, 0.34, { bevel: 0.02 });
    parts.box(PAINT.frame, at(0, 0.36, -0.16), 0.13, 0.1, 0.42, { bevel: 0.02 });
    parts.box(PAINT.steel, at(0, 0.05, 0.27), 0.28, 0.06, 0.16);
    for (const dx of [-0.09, 0.09]) parts.disc(PAINT.steel, at(dx, 0.09, 0.27), 0.022, 0.03, 6);
    parts.base = placeAround(angle, 1.18, RING.height);
    parts.box(PAINT.frame, at(0, -0.17, 0), 0.09, 0.2, 0.56, { bevel: 0.012 });
    parts.base = placeAround(angle + 0.2, 0);
    parts.tube(PAINT.rubber, [[0, 0.16, 1.4], [0.03, 0.15, 1.62], [0.02, 0.09, 1.74], [0.01, -0.02, 1.78]], 0.032, { sides: 8, pieces: 12 });
    parts.disc(PAINT.frame, at(0.012, 0.012, 1.775), 0.06, 0.024, 16);
  }
}

function buildRing(group) {
  const openings = {
    [ENTRY_SIDE]: { width: DOOR.width, height: DOOR.height },
    [EXIT_SIDE]: { width: DOOR.width, height: DOOR.height, depth: WALL },
  };
  const { shell, charts } = createRingShell(openings);
  group.add(...shell);

  const parts = new Parts('ring');
  addWallParts(parts, openings);
  addCeilingParts(parts);
  addMiddleParts(parts);
  const still = new THREE.Mesh(parts.build(), createStationMaterial('metal', 'baked'));
  group.add(still);

  // The tubes of the lamps, and strips of light above the skirting, which blink on the beat.
  const tube = new THREE.CylinderGeometry(0.022, 0.022, LAMP.length - 0.08, 10).rotateZ(Math.PI / 2);
  const lamps = LAMP_SIDES.map((side) => sideMatrix(side).multiply(at(0, LAMP.y, LAMP.out)));
  drawCopies(group, tube, new THREE.MeshBasicMaterial(), lamps.map((matrix) => ({ color: new THREE.Color(3, 2.8, 2.5), matrix })));
  const width = RING.radius * Math.tan(RING_STEP / 2) * 2 - 0.3;
  const strips = [];
  for (let side = 0; side < RING.sides; side++) {
    if (!openings[side]) strips.push(sideMatrix(side).multiply(at(0, 0.33, 0.012)));
  }
  const glow = drawCopies(group, new THREE.BoxGeometry(width, 0.05, 0.03), new THREE.MeshBasicMaterial(), strips.map((matrix) => ({ color: 0xffffff, matrix })));
  // For tools/bake-light.js.
  const lights = { lamps, lampLength: LAMP.length, strips, stripLength: width };
  return { shell, still, glow, charts, lights };
}

// The body of a shutdown console and the case of its screen. board is the place of the sloping
// board that its buttons are on.
function addConsoleParts(parts, middle, board) {
  const { width, depth, boardHeight, screenWidth, screenHeight, screenY, screenZ } = CONSOLE;
  parts.base = middle;
  const top = boardHeight - 0.26;
  // The cabinet: a body between two side plates, with a vent, bolts and a plinth.
  parts.box(PAINT.case, at(0, top / 2 + 0.03, -depth / 2 - 0.02), width - 0.16, top - 0.06, depth - 0.08, { bevel: 0.012, piece: 0.2 });
  parts.box(PAINT.dark, at(0, 0.05, -depth / 2 - 0.02), width - 0.06, 0.1, depth - 0.02, { bevel: 0.012 });
  for (const end of [-1, 1]) {
    parts.box(PAINT.frame, at(end * (width / 2 - 0.065), top / 2 + 0.05, -depth / 2 - 0.02), 0.05, top - 0.02, depth - 0.03, { bevel: 0.01, piece: 0.2 });
    for (const y of [0.18, 0.4, 0.6]) parts.disc(PAINT.steel, lying(end * (width / 2 - 0.065), y, -0.032), 0.012, 0.012, 6);
  }
  parts.box(PAINT.black, at(0, 0.33, -0.058), 0.66, 0.34, 0.006, { bevel: 0 });
  for (let i = 0; i < 6; i++) {
    parts.box(PAINT.frame, at(0, 0.2 + i * 0.053, -0.045).multiply(new THREE.Matrix4().makeRotationX(0.6)), 0.68, 0.036, 0.008, { bevel: 0.002, piece: 0.25 });
  }
  // The screen: a deep case with a frame around the glass, on a stand with cables behind it.
  parts.box(PAINT.dark, at(0, screenY, screenZ - 0.07), screenWidth + 0.08, screenHeight + 0.08, 0.12, { bevel: 0.02 });
  for (const end of [-1, 1]) {
    parts.box(PAINT.case, at(end * (screenWidth / 2 + 0.035), screenY, screenZ - 0.01), 0.07, screenHeight + 0.14, 0.09, { bevel: 0.014, piece: 0.2 });
    parts.box(PAINT.case, at(0, screenY + end * (screenHeight / 2 + 0.035), screenZ - 0.01), screenWidth, 0.07, 0.09, { bevel: 0.014, piece: 0.2 });
    for (const up of [-1, 1]) parts.disc(PAINT.steel, lying(end * (screenWidth / 2 + 0.035), screenY + up * (screenHeight / 2 + 0.035), screenZ + 0.038), 0.012, 0.01, 6);
    parts.bar(PAINT.steel, [end * 0.26, 0.6, screenZ - 0.13], [end * 0.26, screenY + 0.1, screenZ - 0.13], 0.03, 10);
    parts.tube(PAINT.rubber, [[end * 0.1, screenY - 0.1, screenZ - 0.12], [end * 0.12, screenY - 0.3, screenZ - 0.24], [end * 0.18, 0.9, screenZ - 0.26], [end * 0.2, 0.5, screenZ - 0.19]], 0.018, { pieces: 12 });
    parts.tube(PAINT.rubber, [[end * 0.3, 0.3, -depth + 0.03], [end * 0.3, 0.2, -depth - 0.1], [end * 0.24, 0.03, -depth - 0.22], [end * 0.2, 0.03, -0.92]], 0.03, { sides: 8, pieces: 12 });
  }
  for (let i = 0; i < 5; i++) parts.box(PAINT.dark, at((i - 2) * 0.19, screenY + 0.08, screenZ - 0.14), 0.03, 0.4, 0.03);
  parts.base = middle.clone().multiply(board);
  parts.box(PAINT.dark, at(0, 0, -0.05), width - 0.1, 0.56, 0.1, { bevel: 0.016, piece: 0.16 });
  for (const end of [-1, 1]) parts.box(PAINT.frame, at(end * (width / 2 - 0.05), 0, -0.035), 0.05, 0.6, 0.13, { bevel: 0.012, piece: 0.2 });
}

// The halves that shut the hatches, drawn in one go. They slide apart over the floor.
function createHatches(group) {
  const place = (side, half, open) => (
    sideMatrix(side).multiply(at(half * HATCH.width * (0.25 + open * 0.5), 0.018, RING.radius - HATCH.out))
  );
  const plate = new Parts().box(0xffffff, new THREE.Matrix4(), HATCH.width / 2 - 0.02, 0.022, HATCH.depth - 0.01, { bevel: 0.006, piece: 2, worn: 1.4 }).build();
  const plain = new THREE.Color(0.6, 0.58, 0.56);
  const mesh = drawCopies(group, plate, createStationMaterial('floor', 'guess'),
    HATCH_SIDES.flatMap((side) => [-1, 1].map((half) => ({ color: plain, matrix: place(side, half, 0) }))));
  return {
    setOpen(index, open) {
      [-1, 1].forEach((half, i) => mesh.setMatrixAt(index * 2 + i, place(HATCH_SIDES[index], half, open)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
    // Lights up a hatch, to show that something is coming.
    setGlow(index, glow) {
      const color = plain.clone().lerp(new THREE.Color(1, 3.2, 4), glow);
      for (const i of [0, 1]) mesh.setColorAt(index * 2 + i, color);
      mesh.instanceColor.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- the crystal

// A long six-sided crystal with splinters floating around it, as flat faces without an index.
function createCrystalShape() {
  const random = createRandom(9);
  const positions = [];
  const addGem = (rings, sides, middle) => {
    // Each ring is a height and a radius. Corners are pushed about a little, for a rough cut.
    const corners = rings.map(([y, radius]) => Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * Math.PI * 2;
      const size = radius * (0.88 + random() * 0.24);
      return [middle[0] + Math.sin(angle) * size, middle[1] + y, middle[2] + Math.cos(angle) * size];
    }));
    for (let k = 1; k < rings.length; k++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const [a, b, c, d] = [corners[k - 1][i], corners[k - 1][j], corners[k][j], corners[k][i]];
        if (rings[k - 1][1]) positions.push(...a, ...b, ...c);
        if (rings[k][1]) positions.push(...a, ...c, ...d);
      }
    }
  };
  addGem([[-1.05, 0], [-0.5, 0.34], [0.4, 0.44], [1.05, 0]], 6, [0, 0, 0]);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + random() * 0.5;
    const size = 0.09 + random() * 0.08;
    const distance = 0.68 + random() * 0.14;
    addGem([[-size * 1.8, 0], [0, size * 0.7], [size * 1.8, 0]], 4,
      [Math.sin(angle) * distance, (random() - 0.5) * 1.1, Math.cos(angle) * distance]);
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// A net of thin six-sided meshes on a ball. Only the lines exist, so the gaps cost nothing to
// draw, even when the force field fills the view.
function createFieldShape({ detail, line }) {
  const ball = new THREE.IcosahedronGeometry(1, detail).attributes.position;
  const corner = (i) => new THREE.Vector3().fromBufferAttribute(ball, i);
  const key = (v) => v.toArray().map((value) => Math.round(value * 1e4)).join();
  // Joining the middles of neighbouring triangles gives the six-sided pattern.
  const middles = new Map();
  const positions = [];
  for (let i = 0; i < ball.count; i += 3) {
    const triangle = [corner(i), corner(i + 1), corner(i + 2)];
    const middle = triangle[0].clone().add(triangle[1]).add(triangle[2]).normalize();
    for (let k = 0; k < 3; k++) {
      const edge = [key(triangle[k]), key(triangle[(k + 1) % 3])].sort().join('|');
      const other = middles.get(edge);
      if (!other) {
        middles.set(edge, middle);
        continue;
      }
      const side = new THREE.Vector3().subVectors(middle, other).cross(middle).setLength(line / 2);
      const [a, b] = [other.clone().add(side), other.clone().sub(side)];
      const [c, d] = [middle.clone().sub(side), middle.clone().add(side)];
      for (const point of [a, b, c, a, c, d]) positions.push(point.x, point.y, point.z);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
}

// Ribbons from the ceiling to the crystal. The graphics chip bends them, and turns them to face you.
function createTendrilShape(count) {
  const random = createRandom(21);
  const steps = 22;
  const data = { position: [], from: [], to: [], style: [] };
  for (let i = 0; i < count; i++) {
    const angle = ((i + random() * 0.5) / count) * Math.PI * 2;
    const inner = angle + 0.5 + random() * 0.7;
    const from = [Math.sin(angle) * 1.05, RING.height - 0.2 - CRYSTAL.y, Math.cos(angle) * 1.05];
    const to = [Math.sin(inner) * 0.3, 0.1 + random() * 0.6, Math.cos(inner) * 0.3];
    // A thick strand and a thin one that wanders more.
    for (const [width, wander] of [[0.013, 0.09], [0.006, 0.2]]) {
      const seed = random() * 50;
      for (let k = 0; k < steps; k++) {
        for (const [along, side] of [[k, -1], [k, 1], [k + 1, 1], [k, -1], [k + 1, 1], [k + 1, -1]]) {
          data.position.push(along / steps, side * width, i);
          data.from.push(...from);
          data.to.push(...to);
          data.style.push(seed, wander);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, values] of Object.entries(data)) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, name === 'style' ? 2 : 3));
  }
  // The positions are not places, so say where it is, to skip it when it is out of view.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 1.6);
  return geometry;
}

const MOST_TENDRILS = 12;

function createCrystal(group) {
  const uniforms = {
    time: { value: 0 },
    beat: { value: 0 },              // 1 on the beat, fading to 0
    power: { value: 1 },             // of the whole crystal
    stagePower: { value: new Array(MOST_TENDRILS).fill(1) }, // of each stage's tendrils
    stages: { value: 1 },
    around: industrial.uniforms.around,
  };
  const glowing = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };

  const gem = new THREE.Mesh(createCrystalShape(), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vSeen;
      varying vec3 vPlace;
      void main() {
        vPlace = position;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 place = modelMatrix * vec4(position, 1.0);
        vSeen = place.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * place;
      }`,
    fragmentShader: `
      uniform float time;
      uniform float beat;
      uniform float power;
      uniform samplerCube around;
      varying vec3 vNormal;
      varying vec3 vSeen;
      varying vec3 vPlace;
      void main() {
        vec3 eye = normalize(vSeen);
        vec3 facing = normalize(vNormal);
        float edge = pow(1.0 - max(0.0, -dot(eye, facing)), 3.0);
        // Looks into it: the view bends at each face, so every face shows another part of the glow inside.
        vec3 inside = refract(eye, facing, 0.65);
        vec3 deep = vPlace + inside * 0.35;
        float core = exp(-dot(deep.xz, deep.xz) * 9.0) * smoothstep(1.2, 0.1, abs(deep.y));
        float veins = pow(0.5 + 0.5 * sin(deep.y * 9.0 + sin(deep.x * 13.0 + time * 0.7) * 2.0 + deep.z * 11.0), 5.0);
        vec3 mirror = textureCube(around, reflect(eye, facing), 1.0).rgb;
        vec3 lit = mix(vec3(0.1, 0.012, 0.32), vec3(0.62, 0.2, 1.0), core) + vec3(0.7, 0.35, 1.0) * veins * core * 0.5;
        lit = lit * (0.75 + 0.5 * beat) + vec3(0.6, 0.35, 1.0) * edge * 0.6;
        vec3 dark = vec3(0.02, 0.016, 0.035) + vec3(0.04, 0.035, 0.06) * core;
        vec3 color = mix(dark, lit, power) + mirror * (0.12 + 0.6 * edge);
        gl_FragColor = vec4(1.0 - exp(-color * 1.7), 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  // A haze of light around it, in place of the glow that a camera would see. It always faces you.
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.8), new THREE.ShaderMaterial({
    ...glowing,
    vertexShader: `
      varying vec2 vSpot;
      void main() {
        vSpot = uv * 2.0 - 1.0;
        vec4 seen = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        seen.xy += position.xy;
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform float beat;
      uniform float power;
      varying vec2 vSpot;
      void main() {
        float fade = max(0.0, 1.0 - dot(vSpot, vSpot));
        gl_FragColor = vec4(vec3(0.3, 0.1, 0.65) * fade * fade * fade * (0.22 + 0.2 * beat) * power, 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  const { field } = CRYSTAL;
  const shield = new THREE.Mesh(createFieldShape(field), new THREE.ShaderMaterial({
    ...glowing,
    vertexShader: `
      uniform float time;
      uniform float beat;
      uniform float power;
      varying vec3 vColor;
      void main() {
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        // Brighter around the outline, and in rings that run down from the top on the beat.
        float facing = abs(dot(normalize(normalMatrix * position), normalize(seen.xyz)));
        float edge = pow(1.0 - facing, 2.0);
        float ring = pow(0.5 + 0.5 * sin(position.y * 7.0 + time * 2.4), 6.0);
        float flicker = 0.85 + 0.15 * sin(time * 9.0 + position.x * 31.0 + position.z * 17.0);
        vColor = vec3(0.3, 0.45, 1.0) * (0.1 + 0.55 * edge + 0.35 * ring + 0.12 * beat) * flicker * power;
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  shield.scale.set(field.radius, field.height, field.radius);

  const tendrils = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    ...glowing,
    vertexShader: `
      attribute vec3 from;
      attribute vec3 to;
      attribute vec2 style;          // a random number, and how far it wanders
      uniform float time;
      uniform float beat;
      uniform float stages;
      uniform float stagePower[${MOST_TENDRILS}];
      varying float vBright;
      vec3 path(float t) {
        // Straight down from the ceiling, then in towards the crystal.
        vec3 bend = vec3(from.x * 1.15, mix(from.y, to.y, 0.6), from.z * 1.15);
        vec3 place = mix(mix(from, bend, t), mix(bend, to, t), t);
        float a = style.x + time * 2.2;
        vec3 wave = vec3(
          sin(t * 9.0 + a) + 0.6 * sin(t * 23.0 - a * 2.7),
          0.5 * sin(t * 13.0 + a * 1.7),
          sin(t * 11.0 - a * 1.3) + 0.6 * sin(t * 19.0 + a * 3.1));
        return place + wave * style.y * sin(t * 3.14159);
      }
      void main() {
        float t = position.x;
        float power = stagePower[int(mod(position.z, stages) + 0.5)];
        vec4 seen = modelViewMatrix * vec4(path(t), 1.0);
        vec3 ahead = (modelViewMatrix * vec4(path(t + 0.02), 1.0)).xyz - seen.xyz;
        vec3 side = normalize(cross(ahead, seen.xyz));
        float surge = pow(0.5 + 0.5 * sin(t * 12.0 - time * 9.0 + style.x), 4.0);
        seen.xyz += side * position.y * (0.6 + 0.6 * surge + 0.7 * beat) * power;
        vBright = (0.45 + 0.6 * surge + 0.5 * beat) * power;
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      varying float vBright;
      void main() {
        gl_FragColor = vec4(vec3(0.75, 0.5, 1.0) * vBright, 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  const middle = new THREE.Group();
  middle.position.y = CRYSTAL.y;
  middle.add(gem, haze, shield, tendrils);
  group.add(middle);
  let turn = 0;

  return {
    group: middle,
    setTendrils(stages) {
      if (uniforms.stages.value === stages && tendrils.geometry.attributes.position) return;
      uniforms.stages.value = stages;
      tendrils.geometry.dispose();
      tendrils.geometry = createTendrilShape(Math.min(stages * CRYSTAL.tendrils, MOST_TENDRILS));
    },

    // heat is the power left for each stage.
    update(heat, beat, dt) {
      const power = heat.reduce((sum, value) => sum + value, 0) / heat.length;
      // Wraps at a point where the pattern is not in the middle of anything noticeable.
      uniforms.time.value = (uniforms.time.value + dt) % 1000;
      uniforms.beat.value = beat * Math.min(1, power * 2);
      uniforms.power.value = power;
      heat.forEach((value, i) => { uniforms.stagePower.value[i] = value; });
      // It turns more slowly as the power goes, and sinks a little once it is off.
      turn += dt * (0.05 + 0.45 * power);
      gem.rotation.y = turn;
      gem.position.y = Math.sin(uniforms.time.value * 0.9) * 0.05 * power - (1 - power) * 0.12;
      haze.visible = shield.visible = tendrils.visible = power > 0.01;
    },
  };
}

// ---------------------------------------------------------------- the beat

// One steady beat for sound, lights and scoring. Times are in seconds, on the clock that also
// stamps mouse and key presses. It does not depend on the frame rate.
const pulse = {
  origin: 0,
  secondsPerBeat: 1,
  volume: 1,
  planned: 0,                        // the next beat that has no sound yet
  offset: null,                      // audio clock minus our clock
  tones: new Set(),                  // sounds that are playing or planned
  now: () => performance.now() / 1000,
  timeOf(beat) { return this.origin + beat * this.secondsPerBeat; },
  beatAt(time) { return (time - this.origin) / this.secondsPerBeat; },
  // 1 on the beat, fading to 0 before the next.
  strength(time) {
    const beat = this.beatAt(time);
    return Math.exp(-4 * (beat - Math.floor(beat)));
  },

  setTempo(bpm) {
    this.secondsPerBeat = 60 / bpm;
    this.origin = this.now();
    this.planned = 0;
  },

  update(time) {
    if (audio) {
      // The audio clock moves in small jumps, so follow the most advanced reading.
      const reading = audio.currentTime - time;
      const jumped = this.offset === null || reading < this.offset - 0.1;
      this.offset = jumped ? reading : Math.max(reading, this.offset - 0.00001);
    }
    // After a pause, skip the beats that were missed.
    this.planned = Math.max(this.planned, Math.ceil(this.beatAt(time)));
    while (this.timeOf(this.planned) < time + LOOK_AHEAD) {
      this.sound(this.timeOf(this.planned), { from: 95, to: 42, length: 0.16, volume: 0.32 * this.volume });
      this.planned += 1;
    }
  },

  // Plays a tone that is heard at the given time, making up for the delay of the speakers.
  sound(time, { from, to = from, length, volume, type = 'sine' }) {
    if (!audio || audio.state !== 'running' || volume <= 0) return;
    const delay = Math.min(audio.outputLatency || audio.baseLatency || 0, LOOK_AHEAD - 0.05);
    const start = Math.max(audio.currentTime, time + this.offset - delay);
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.type = type;
    tone.frequency.setValueAtTime(from, start);
    if (to !== from) tone.frequency.exponentialRampToValueAtTime(to, start + length);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + length);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + length);
    this.tones.add(tone);
    tone.onended = () => this.tones.delete(tone);
  },

  silence() {
    for (const tone of this.tones) tone.stop();
    this.tones.clear();
  },

  // Moves the beat, so that this one falls at the given time.
  moveTo(beat, time) {
    this.origin = time - beat * this.secondsPerBeat;
    this.planned = Math.ceil(this.beatAt(this.now()));
  },
};

// The pictures of the keys. Made once, for all puzzles.
let madeKeyPictures = null;
function keyPictures() {
  madeKeyPictures = madeKeyPictures || { tiles: createKeyTexture(true), falling: createKeyTexture(false) };
  return madeKeyPictures;
}

// ---------------------------------------------------------------- pictures of a controller

// Where the parts of a Touch controller are, as the player sees the right one in their hand. The
// left one is its mirror image. The order from left to right is the real one too: grip, B, A and trigger.
const PARTS = ['grip', 'upper', 'lower', 'trigger'];
const PART_COLORS = { grip: '#b79bff', upper: '#ffd166', lower: '#6fe3ff', trigger: '#ff8fc7' };
// 'stick' stands for pushing the stick in, which no puzzle uses.
const partOf = (name) => ({ A: 'lower', X: 'lower', B: 'upper', Y: 'upper' }[name] || name);

// The small picture that falls: a whole controller, on a 100 by 100 square, with one part lit up
// and larger than it really is.
const ICON = {
  body: 'M17 57A33 33 0 1 1 74 80L76 99H50L49 90A33 33 0 0 1 17 57Z',
  trigger: 'M25 20Q25 2 40 2H60Q75 2 75 20Q50 13 25 20Z',
  triggerLit: 'M17 25Q17 0 38 0H62Q83 0 83 25Q50 13 17 25Z',
  grip: 'M12 71Q12 66 17 66H24Q29 66 31 71L36 88Q37 95 30 95H20Q12 95 12 87Z',
  gripLit: 'M2 66Q2 58 10 58H24Q33 58 35 66L42 88Q44 98 34 98H12Q2 98 2 88Z',
  upper: [39, 42], lower: [55, 66], stick: [70, 42],
  press: 'M-4 -11H4V0H11L0 12L-11 0H-4Z',  // an arrow down, for pushing the stick in
};

function drawControllerIcon(ctx, name, hand, x, y, size) {
  const lit = partOf(name);
  ctx.save();
  ctx.translate(x + (hand ? 0 : size), y);
  ctx.scale((hand ? 1 : -1) * size / 100, size / 100);
  const fill = (color, path) => {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
  };
  const dot = (color, [cx, cy], radius) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  const dim = '#6e6e6e';
  if (lit !== 'trigger') fill(dim, ICON.trigger);
  if (lit !== 'grip') fill(dim, ICON.grip);
  fill('#3a3a3a', ICON.body);
  dot('#2a2a2a', ICON.stick, 9);
  for (const part of ['upper', 'lower']) if (part !== lit) dot(dim, ICON[part], 7);
  if (lit === 'trigger') fill('#ffffff', ICON.triggerLit);
  else if (lit === 'grip') fill('#ffffff', ICON.gripLit);
  else {
    dot('#1a1a1a', ICON[lit], 21);
    dot('#ffffff', ICON[lit], 18);
    if (lit === 'stick') {
      ctx.translate(...ICON.stick);
      fill('#0d1826', ICON.press);
      ctx.restore();
      return;
    }
    // The letter is on the real button too. It must not be mirrored.
    ctx.translate(...ICON[lit]);
    ctx.scale(hand ? 1 : -1, 1);
    ctx.fillStyle = '#0d1826';
    ctx.font = font(28, 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 0, 2);
  }
  ctx.restore();
}

// The large controller on the console, in metres from the middle of the board. Its buttons are
// separate, so that they can light up and move.
const FIGURE = {
  size: 0.56,
  disc: { x: 0, y: 0.02, radius: 0.15 },
  stick: { x: 0.08, y: 0.045, radius: 0.036 },
  upper: { x: -0.062, y: 0.055, radius: 0.044 },
  lower: { x: -0.002, y: -0.055, radius: 0.044 },
  trigger: { x: -0.01, y: 0.21, path: [[-0.085, -0.035], [-0.06, 0.04], [0.06, 0.04], [0.085, -0.035]] },
  grip: { x: -0.078, y: -0.19, path: [[-0.04, 0.05], [0.03, 0.06], [0.045, -0.055], [-0.02, -0.055]] },
};

function createFigureTexture() {
  return createTexture(512, 512, (ctx) => {
    ctx.translate(256, 256);
    ctx.scale(512 / FIGURE.size, -512 / FIGURE.size);
    const circle = ({ x, y, radius }, color, extra = 0) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, radius + extra, 0, Math.PI * 2);
      ctx.fill();
    };
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#6b7484';
    ctx.lineWidth = 0.11;
    ctx.beginPath();
    ctx.moveTo(0.02, -0.08);
    ctx.lineTo(0.035, -0.24);
    ctx.stroke();
    circle(FIGURE.disc, '#6b7484');
    circle(FIGURE.disc, '#4b5362', -0.012);
    for (const part of ['upper', 'lower']) circle(FIGURE[part], '#23262f', 0.007);
    circle(FIGURE.stick, '#23262f', 0.01);
    circle(FIGURE.stick, '#6b7484');
    circle(FIGURE.stick, '#4b5362', -0.01);
  });
}

// A raised part of the large controller. Its front shows a cell of the picture of caps.
function createPartShape(part, hand, cell) {
  const { radius, path } = FIGURE[part];
  const flip = hand ? 1 : -1;
  const shape = new THREE.Shape();
  if (radius) shape.absarc(0, 0, radius, 0, Math.PI * 2);
  else {
    // Rounded corners: the curves run from the middle of each edge to that of the next.
    const points = path.map(([x, y]) => new THREE.Vector2(x * flip, y));
    const between = (i) => points[i % 4].clone().lerp(points[(i + 1) % 4], 0.5);
    shape.moveTo(between(3).x, between(3).y);
    points.forEach((point, i) => {
      const near = point.clone().lerp(between(i + 3), 0.45);
      const far = point.clone().lerp(between(i), 0.45);
      shape.lineTo(near.x, near.y);
      shape.quadraticCurveTo(point.x, point.y, far.x, far.y);
    });
    shape.closePath();
  }
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -0.02);
  const { position, normal, uv } = geometry.attributes;
  const across = (radius || 0.1) * 2;
  for (let i = 0; i < uv.count; i++) {
    const front = normal.getZ(i) > 0.5;
    if (front) uv.setXY(i, (cell % 8 + 0.5 + position.getX(i) / across * 0.98) / 8, (1.5 + position.getY(i) / across * 0.98) / 2);
    else uv.setXY(i, 0.99, 0.1);     // a grey corner, to make the sides stand out
  }
  return geometry;
}

// The pictures for the headset: the ones that fall, and the caps of the parts.
let madeControllerPictures = null;
function controllerPictures() {
  if (madeControllerPictures) return madeControllerPictures;
  const falling = createTexture(2048, 512, (ctx) => {
    HAND_LANES.flat().forEach((name, cell) => drawControllerIcon(ctx, name, Math.floor(cell / LANES), cell * 256 + 6, 6, 244));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 256, 256, 256);  // PLAIN_CELL
  });
  const caps = createTexture(1024, 256, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 1024, 128);
    ctx.fillStyle = '#777777';
    ctx.fillRect(0, 128, 1024, 128);
    ctx.fillStyle = '#0d1826';
    ctx.font = font(84, 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    HAND_LANES.flat().forEach((name, cell) => {
      if (name.length === 1) ctx.fillText(name, cell * 128 + 64, 70);
    });
  });
  madeControllerPictures = { falling, caps, figure: createFigureTexture() };
  return madeControllerPictures;
}

// ---------------------------------------------------------------- what the puzzles share

// How a puzzle is started, played, failed and cleared. Each puzzle adds its own looks to this.
const rhythmPuzzle = {
  state: 'idle',                     // then 'count', 'play', and 'missed' or 'cleared'; 'done' at the end
  stage: 0,
  stages: [],
  rhythm: null,
  game: 0,                           // counts new games
  inVr: false,                       // whether to show controller buttons or keys
  startButton: null,
  countFrom: 0,                      // beats on which the parts of this attempt start
  playFrom: 0,
  goAt: 0,                           // the beat on which the count in ends: later than playFrom after a pause
  resumeAt: 0,                       // the beat on which the next attempt starts by itself
  plan: [],                          // sounds still to come
  judge: null,
  stoppedAt: 0,                      // the beat of the last mistake, where everything stops moving
  held: null,                        // what keeps a button down: a hand, or the name of a key
  lag: { key: 0, hand: 0 },          // how late presses usually arrive, learned as you play, in all puzzles together

  // ---- building

  // Pictures of buttons that move, drawn in one go. Only their places and colours change. They
  // fade in below the height called top.
  addSymbols(place, top, most) {
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: { shapes: { value: keyPictures().falling }, top: { value: top } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float cell;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vHeight;
        void main() {
          // Away from the edges of a cell, so that its neighbour never shows.
          float row = floor(cell / 8.0);
          vUv = vec2((cell - row * 8.0 + 0.02 + uv.x * 0.96) / 8.0, (1.02 - row + uv.y * 0.96) / 2.0);
          vColor = instanceColor;
          vec4 spot = instanceMatrix * vec4(position, 1.0);
          vHeight = spot.y;
          gl_Position = projectionMatrix * modelViewMatrix * spot;
        }`,
      fragmentShader: `
        uniform sampler2D shapes;
        uniform float top;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vHeight;
        void main() {
          // They fade in at the top of the screen.
          vec4 picture = texture2D(shapes, vUv);
          gl_FragColor = vec4(picture.rgb * vColor, picture.a * smoothstep(top, top - 0.05, vHeight));
          #include <colorspace_fragment>
        }`,
    }), most);
    mesh.geometry.setAttribute('cell', new THREE.InstancedBufferAttribute(new Float32Array(most), 1));
    mesh.setColorAt(0, new THREE.Color());
    mesh.count = 0;
    mesh.frustumCulled = false;      // it draws nothing unless the puzzle is being played
    place.add(mesh);
    this.symbols.push(mesh);
    return mesh;
  },

  // Buttons share one picture; only their colour changes.
  addButton(board, cell, x, y, size) {
    const geometry = new THREE.BoxGeometry(size, size, 0.05);
    const { uv } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      // The front shows the symbol, and the other sides a plain corner of the picture.
      const front = i >= 16 && i < 20;
      if (front) uv.setXY(i, ((cell % 8) + uv.getX(i)) / 8, (1 - Math.floor(cell / 8) + uv.getY(i)) / 2);
      else uv.setXY(i, 0.99, 0.1);
    }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: keyPictures().tiles }));
    mesh.position.set(x, y, 0.025);
    board.add(mesh);
    return { mesh, pressed: 0, flash: 0, hit: 0, flashColor: new THREE.Color() };
  },

  // Shows controller buttons in the headset, and keys on a laptop.
  setPictures(inVr) {
    if (this.inVr === inVr) return;
    this.inVr = inVr;
    const { falling } = inVr ? controllerPictures() : keyPictures();
    for (const symbols of this.symbols) symbols.material.uniforms.shapes.value = falling;
  },

  newGame(level, random) {
    this.rhythm = level.rhythm;
    this.stages = this.makeStages(level, random);
    this.game += 1;
    this.restarting = false;
    this.stage = 0;
    this.stop();
  },

  // ---- playing

  get current() { return this.stages[Math.min(this.stage, this.stages.length - 1)]; },
  get running() { return !['idle', 'done'].includes(this.state); },

  stop() {
    this.state = this.stage < this.stages.length ? 'idle' : 'done';
    this.plan = [];
    this.judge = null;
    this.held = null;
  },

  // Plans a whole attempt. The first symbols are already falling while four beats are counted in.
  start(beat) {
    for (const code of this.keyLanes.flat()) keys.delete(code); // stop walking with keys that now play
    this.playFrom = beat + 4;
    this.judge = createJudge(this.current.notes, pulse.secondsPerBeat, this.rhythm.window);
    this.countIn(beat);
  },

  countIn(beat) {
    this.state = 'count';
    this.countFrom = beat;
    this.goAt = beat + 4;
    this.held = null;
    this.plan = [0, 1, 2, 3].map((i) => (
      { time: pulse.timeOf(beat + i), from: i === 3 ? 1320 : 880, length: 0.06, volume: 0.12 }
    ));
  },

  // Picks up after a pause that began at pausedAt. An attempt goes back to the start of the beat that
  // was interrupted, or of the bar that was being held, and is counted in again.
  resume(time, pausedAt) {
    const beat = pulse.beatAt(pausedAt);
    if (!['count', 'play'].includes(this.state)) {
      pulse.moveTo(beat, time);
      return;
    }
    const { notes, next, holding } = this.judge;
    const due = holding || notes[next];
    const from = Math.max(0, Math.floor(Math.min(beat - this.playFrom, due ? due.beat : Infinity)));
    this.judge.rewind(from);
    const goAt = this.playFrom + from;
    pulse.moveTo(goAt - 4, time + RESUME_DELAY);
    this.countIn(goAt - 4);
  },

  flash(button, color, length = 0.25) {
    button.flash = length;
    button.flashColor.setRGB(...color);
  },

  pressStart(time) {
    this.startButton.pressed = 1;
    // Not during your turn, or it would be a way around a mistake.
    if (this.state === 'idle') this.start(Math.ceil(pulse.beatAt(time)) + 1);
  },

  // kind says how it was pressed, because each way has its own delay.
  press(button, time, kind, source) {
    button.pressed = 1;
    const { panelIndex, index } = button;
    if (!this.takes(button)) return;
    if (['count', 'play', 'missed'].includes(this.state)) {
      const sincePlay = time - pulse.timeOf(this.playFrom);
      this.learnLag(panelIndex, index, sincePlay, kind);
      if (this.state === 'missed') return;
      // Fidgeting during the count in does no harm.
      const result = this.state === 'count' ? 'ignored' : this.judge.press(panelIndex, index, sincePlay - this.lag[kind]);
      if (result === 'miss') {
        this.flash(button, [4, 0.4, 0.3], 0.5);
        this.miss();
        return;
      }
      if (result === 'hit') button.hit = 1;
      if (result === 'hit' && this.judge.holding) this.held = { source, kind, button };
    }
    this.flash(button, [0.5, 3, 4]);
    pulse.sound(pulse.now(), this.toneOf(panelIndex, index));
  },

  release(source, time) {
    if (!this.held || this.held.source !== source) return;
    this.judge.release(time - pulse.timeOf(this.playFrom) - this.lag[this.held.kind]);
    this.held = null;
    if (this.judge.failed) this.miss();
  },

  // Follows how late the right presses are, because a controller takes a moment to report one. A press that came too late counts as well, so the next attempt is judged fairly.
  learnLag(panel, index, time, kind) {
    const note = this.judge.notes[this.judge.next];
    if (!note || note.panel !== panel || note.button !== index) return;
    const late = time - this.judge.timeOf(note);
    if (late < -0.1 || late > 0.35) return;
    this.lag[kind] = THREE.MathUtils.clamp(this.lag[kind] + (late - this.lag[kind]) * 0.3, 0, LONGEST_LAG);
  },

  miss() {
    this.state = 'missed';
    this.stoppedAt = pulse.beatAt(pulse.now());
    this.held = null;
    this.plan = [];
    playTones([170, 120], 0.3, 'sawtooth');
    if (this.rhythm.restart === 'puzzle') this.restarting = true;
    this.resumeAt = Math.ceil(pulse.beatAt(pulse.now())) + 4;
  },

  clear() {
    this.stage += 1;
    this.held = null;
    if (this.stage === this.stages.length) {
      this.stop();
      return;
    }
    this.state = 'cleared';
    this.resumeAt = Math.ceil(pulse.beatAt(pulse.now())) + 4;
    playTones([392, 523, 784], 0.25);
  },

  update(time, near) {
    const beat = pulse.beatAt(time);
    // Walking off stops everything but your turn, where it simply counts as a mistake. A count in
    // after a pause is part of your turn.
    if (!near && this.state === 'count' && this.goAt > this.playFrom) this.miss();
    if (!near && ['count', 'cleared'].includes(this.state)) this.stop();
    if (this.state === 'count' && beat >= this.goAt - 0.5) this.state = 'play';
    if (this.state === 'play') {
      const kind = this.held ? this.held.kind : this.lastKind;
      // Leave room for a press that is still on its way.
      this.judge.tick(time - pulse.timeOf(this.playFrom) - (this.lag[kind] || 0));
      if (!this.judge.holding) this.held = null;
      if (this.judge.failed) this.miss();
      else if (this.judge.done) this.clear();
    }
    if ((this.state === 'missed' || this.state === 'cleared') && beat >= this.resumeAt - 1) {
      if (this.restarting) this.stage = 0;
      this.restarting = false;
      if (near) this.start(this.resumeAt);
      else this.stop();
    }
    while (this.plan.length && this.plan[0].time < time + LOOK_AHEAD) {
      const next = this.plan.shift();
      pulse.sound(next.time, next);
    }
  },

  // ---- drawing

  // The number of beats counted in so far, up to four.
  counted(beat) { return this.state === 'count' ? Math.floor(beat - this.countFrom) + 1 : 0; },

  // Moves and colours the start button and, where the puzzle has them, the buttons to play with.
  drawButtons(time, holders, dt) {
    const aimed = holders.map(({ target }) => target && target.item);
    const paint = (button, live) => {
      button.pressed = Math.max(0, button.pressed - dt * 6);
      button.flash = Math.max(0, button.flash - dt);
      button.hit = Math.max(0, button.hit - dt * 4);
      const down = this.held && this.held.button === button;
      button.mesh.position.z = 0.025 - (down ? 1 : button.pressed) * 0.025;
      const { color } = button.mesh.material;
      if (button.flash || down) {
        if (down) color.setRGB(0.5, 3, 4);
        else color.copy(button.flashColor);
      } else {
        color.setScalar(live ? 0.75 : 0.16);
        if (aimed.includes(button) && live) color.setScalar(1.5);
        if (button.tint) color.set(button.tint).multiplyScalar(live ? 0.4 + 0.9 * this.nearness(button, time) : 0.1);
      }
    };
    for (const button of this.buttons) {
      if (button.mesh) paint(button, this.takes(button));
    }
    paint(this.startButton, this.state === 'idle');
    const strength = pulse.strength(time);
    if (this.state === 'idle' && !aimed.includes(this.startButton)) this.startButton.mesh.material.color.setRGB(0.6, 1.2 + strength, 1.6 + strength);
  },
};

// ---------------------------------------------------------------- the shutdown puzzle

// Two panels side by side, one for each hand. The buttons to press on the controller, or the keys,
// fall down the screens. Each has to be pressed as it reaches the line at the bottom.
// Stages use one hand or both, and a panel that is not in use stays dark.
const shutdown = {
  __proto__: rhythmPuzzle,
  hint: 'Click the blue button, then press the keys on the line · R stops · N new game · P pause · Esc menu',
  keyLanes: KEY_LANES,
  handLanes: HAND_LANES,
  buttons: [],                       // of both panels
  symbols: [],
  panels: [],
  figures: [],                       // a controller on each board, for the headset
  lamps: null,
  still: null,                       // the parts that never move
  drawn: '',

  // ---- building

  build(group) {
    const parts = new Parts('shutdown');
    const lamps = [];
    this.panels = SHUTDOWN_ANGLES.map((angle) => {
      const { boardHeight, screenWidth, screenHeight, screenY, screenZ } = CONSOLE;
      const place = new THREE.Group();
      const middle = consoleMatrix(angle);
      place.applyMatrix4(middle);
      group.add(place);
      // The board leans back a little, to face someone standing in front of it.
      const board = new THREE.Group();
      board.position.set(0, boardHeight, -0.2);
      board.rotation.x = -0.42;
      place.add(board);
      board.updateMatrix();
      addConsoleParts(parts, middle, board.matrix);
      lamps.push({ color: 0xffffff, matrix: middle.clone().multiply(board.matrix).multiply(placed(0.44, -0.15, 0.01, 0.12, 0.12, 0.03)) });

      const screen = addPanel(screenWidth, screenHeight, 700, place);
      screen.mesh.position.set(0, screenY, screenZ - 0.005);
      const falling = this.addSymbols(place, screenY + screenHeight / 2 - FALL.header, FALL.most);
      falling.position.z = screenZ + 0.002;
      return { place, board, screen, falling };
    });
    this.still = new THREE.Mesh(parts.build(), createStationMaterial('metal', 'baked'));
    group.add(this.still);
    const lampShape = new THREE.CylinderGeometry(0.5, 0.5, 1, 20).rotateX(Math.PI / 2);
    this.lamps = drawCopies(group, lampShape, new THREE.MeshBasicMaterial(), lamps);
    this.startButton = this.addButton(this.panels[1].board, START_CELL, 0, -0.15, 0.17);
    this.buttons = this.panels.flatMap((panel, panelIndex) => Array.from({ length: LANES }, (_, index) => (
      Object.assign(this.addButton(panel.board, panelIndex * LANES + index, this.laneX(index, panelIndex), 0.1, 0.19), { panelIndex, index })
    )));

    // In the headset a large controller takes the place of the row of keys.
    const { caps, figure } = controllerPictures();
    this.figures = this.panels.map(({ board }, hand) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(FIGURE.size, FIGURE.size),
        new THREE.MeshBasicMaterial({ map: figure, transparent: true, side: THREE.DoubleSide }));
      mesh.position.z = 0.002;
      mesh.scale.x = hand ? 1 : -1;
      mesh.visible = false;
      board.add(mesh);
      return mesh;
    });
    for (const button of this.buttons) {
      const { panelIndex, index, mesh } = button;
      const part = partOf(HAND_LANES[panelIndex][index]);
      const { x, y } = FIGURE[part];
      button.looks = [
        { geometry: mesh.geometry, map: mesh.material.map, x: mesh.position.x, y: mesh.position.y, tint: null },
        { geometry: createPartShape(part, panelIndex, panelIndex * LANES + index), map: caps, x: panelIndex ? x : -x, y, tint: PART_COLORS[part] },
      ];
    }
  },

  // Keys on a laptop, and a controller for each hand in the headset.
  setPictures(inVr) {
    if (this.inVr === inVr) return;
    super.setPictures(inVr);
    for (const button of this.buttons) {
      const { geometry, map, x, y, tint } = button.looks[inVr ? 1 : 0];
      button.mesh.geometry = geometry;
      button.mesh.material.map = map;
      button.mesh.position.set(x, y, 0.025);
      button.tint = tint;
    }
    for (const mesh of this.figures) mesh.visible = inVr;
    // The start button makes room for the controller.
    this.startButton.mesh.position.set(inVr ? -0.36 : 0, inVr ? 0 : -0.15, 0.025);
  },

  // ---- what this puzzle does its own way

  makeStages: (level, random) => createShutdownPuzzle(level.shutdown, random),
  isLive(panelIndex) { return this.current.panels.includes(panelIndex); },
  takes({ panelIndex }) { return this.isLive(panelIndex); },

  get places() { return this.panels.map(({ place }) => place); },
  setRise() {},                      // it is up from the start

  // The second panel sounds an octave lower.
  toneOf(panel, button) {
    return {
      from: LANE_TONES[button] / (panel ? 2 : 1), type: panel ? 'triangle' : 'sine', volume: panel ? 0.24 : 0.16, length: 0.25,
    };
  },

  // ---- drawing

  draw(time, holders, dt) {
    const beat = pulse.beatAt(time);
    const strength = pulse.strength(time);
    this.drawButtons(time, holders, dt);

    // The lamps blink on the beat.
    const lampColor = new THREE.Color();
    this.panels.forEach((_, i) => {
      const live = this.isLive(i) && this.state !== 'done';
      lampColor.setRGB(1, 0.75, 0.55).multiplyScalar(live ? 0.12 + strength : 0.06);
      this.lamps.setColorAt(i, lampColor);
    });
    this.lamps.instanceColor.needsUpdate = true;

    this.panels.forEach(({ falling }, i) => this.drawFalling(falling, i, this.state === 'missed' ? this.stoppedAt : beat));

    // The screens are only painted again when something on them changes.
    const counted = this.counted(beat);
    const wanted = [this.state, this.stage, counted, this.game, this.inVr].join();
    if (wanted === this.drawn) return;
    this.drawn = wanted;
    this.panels.forEach(({ screen }, i) => screen.draw((ctx, w, h) => this.drawScreen(ctx, w, h, i, counted)));
  },

  // The lanes are in the order of the keys, or of the parts of the controller.
  laneX(index, panel) {
    let slot = index;
    if (this.inVr) {
      slot = PARTS.indexOf(partOf(HAND_LANES[panel][index]));
      if (panel === 0) slot = LANES - 1 - slot;
    }
    return (slot - (LANES - 1) / 2) * LANE;
  },
  laneColor(index, panel) { return this.inVr ? PART_COLORS[partOf(HAND_LANES[panel][index])] : LANE_COLORS[index]; },
  get symbolSize() { return this.inVr ? FALL.controllerSize : FALL.size; },

  // From 0 to 1 over the beat before a button has to be pressed, if it is the next one.
  nearness({ panelIndex, index }, time) {
    if (!this.judge || !['count', 'play'].includes(this.state)) return 0;
    const note = this.judge.notes[this.judge.next];
    if (!note || note.panel !== panelIndex || note.button !== index) return 0;
    return THREE.MathUtils.clamp(1 - (this.playFrom + note.beat - pulse.beatAt(time)), 0, 1);
  },

  drawFalling(mesh, panel, beat) {
    const { screenY, screenHeight } = CONSOLE;
    const line = screenY - screenHeight / 2 + FALL.line;
    const top = screenY + screenHeight / 2 - FALL.header;
    const perBeat = (top - line) / FALL.beats;
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    let count = 0;
    const add = (cell, x, y, width, height) => {
      if (count === FALL.most) return;
      mesh.setMatrixAt(count, matrix.makeScale(width, height, 1).setPosition(x, y, 0));
      mesh.setColorAt(count, color);
      mesh.geometry.attributes.cell.setX(count, cell);
      count += 1;
    };

    if (this.judge && ['count', 'play', 'missed'].includes(this.state)) {
      const { notes, next, holding } = this.judge;
      // From the last to the next, which ends up on top where they overlap.
      for (let i = notes.length - 1; i >= 0; i--) {
        const note = notes[i];
        if (note.panel !== panel || (i < next && note !== holding)) continue;
        // A symbol that is being held stays on the line while its bar runs out.
        const y = Math.max(line + (this.playFrom + note.beat - beat) * perBeat, note === holding ? line : -Infinity);
        if (y > top || y < line - FALL.line) continue;
        const x = this.laneX(note.button, panel);
        const wrong = this.state === 'missed' && i === next;
        if (note.length) {
          const end = Math.min(top, line + (this.playFrom + note.beat + note.length - beat) * perBeat);
          color.set(wrong ? COLORS.red : this.laneColor(note.button, panel)).multiplyScalar(0.45);
          if (end > y) add(PLAIN_CELL, x, (y + end) / 2, FALL.size * 0.4, end - y);
        }
        color.set(wrong ? COLORS.red : this.laneColor(note.button, panel));
        add(panel * LANES + note.button, x, y, this.symbolSize, this.symbolSize);
      }
    }
    // A press in time makes the symbol on the line swell and fade.
    for (const button of this.buttons) {
      if (button.panelIndex !== panel || !button.hit) continue;
      color.set(COLORS.green).multiplyScalar(button.hit);
      const size = this.symbolSize * (1.7 - 0.6 * button.hit);
      add(panel * LANES + button.index, this.laneX(button.index, panel), line, size, size);
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.geometry.attributes.cell.needsUpdate = true;
  },

  drawScreen(ctx, width, height, panel, counted) {
    if (!this.isLive(panel) && this.state !== 'done') return;
    const pixels = width / CONSOLE.screenWidth;
    const lit = '#6fe3ff';
    const dim = '#3b4a5e';

    // Along the top: the count in, and the stages.
    const middle = (FALL.header / 2) * pixels;
    if (this.state === 'count') {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i < counted ? lit : dim;
        ctx.beginPath();
        ctx.arc(width / 2 + (i - 1.5) * 50, middle, 15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.stages.forEach((_, i) => {
      ctx.lineWidth = 4;
      ctx.strokeStyle = i === this.stage ? lit : dim;
      ctx.fillStyle = i < this.stage ? COLORS.green : COLORS.background;
      ctx.beginPath();
      ctx.arc(width - 34 - (this.stages.length - 1 - i) * 42, middle, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    if (this.state === 'done') {
      drawSymbol(ctx, 'M12 52L26 38L42 54L76 18L90 32L42 82Z', width / 2 - 90, height / 2 - 75, 180, COLORS.green);
      // The screen nearest to the next puzzle points the way there.
      if (panel === 1) drawSymbol(ctx, ARROW, width / 2 + 165, height / 2 - 35, 100, lit);
      return;
    }

    // A lane for each button, and the line with the outlines that the symbols have to reach.
    const line = height - FALL.line * pixels;
    const size = this.symbolSize * pixels;
    for (let i = 0; i < LANES; i++) {
      const x = width / 2 + this.laneX(i, panel) * pixels;
      ctx.fillStyle = '#142234';
      ctx.fillRect(x - LANE * pixels * 0.46, FALL.header * pixels, LANE * pixels * 0.92, height);
    }
    ctx.fillStyle = '#24364c';
    const band = FALL.size * pixels * 1.44;
    ctx.fillRect(0, line - band / 2, width, band);
    const { image } = (this.inVr ? controllerPictures() : keyPictures()).falling;
    const cell = image.width / 8;
    ctx.globalAlpha = 0.3;
    for (let i = 0; i < LANES; i++) {
      const x = width / 2 + this.laneX(i, panel) * pixels - size / 2;
      ctx.drawImage(image, (panel * LANES + i) * cell, 0, cell, cell, x, line - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  },
};

// ---------------------------------------------------------------- the pistons puzzle

// Four pistons in a row, two for each hand. Each pumps on its own beats, in a pattern that comes
// round again and again. A piston's button has to be pressed as its cap reaches the ring. Two caps
// on one piston need two quick presses. Pistons that are not in use stay down and dark.
const PISTON = {
  gap: 0.27,                         // between the middles of two pistons
  z: -0.24,
  low: 0.93, ring: 1.36,             // the height of a cap at rest, and at the ring
  cap: 0.078, thick: 0.1,
  symbol: 0.092, controllerSymbol: 0.17, // the size of a key, and of a picture of a controller
  tones: [196, 262, 330, 392],
};
const PISTON_KEYS = [['KeyD', 'KeyF'], ['KeyJ', 'KeyK']];
// The hands mirror each other, with the triggers on the outside. More pistons would come in pairs too.
const PISTON_BUTTONS = [['trigger', 'grip'], ['grip', 'trigger']];

const pistons = {
  __proto__: rhythmPuzzle,
  hint: 'Click the blue button, then press each key as its piston reaches the ring · R stops · N new game · P pause · Esc menu',
  keyLanes: PISTON_KEYS,
  handLanes: PISTON_BUTTONS,
  hatch: 0,                          // which one it rises from
  buttons: [],                       // the pistons, from left to right
  symbols: [],
  place: null,                       // the console, which moves up and down as a whole
  still: null, metal: null, rings: null, lamps: null, labels: null,

  // ---- building

  build(group) {
    const place = new THREE.Group();
    place.applyMatrix4(consoleMatrix(sideAngle(HATCH_SIDES[this.hatch])));
    group.add(place);
    this.place = place;

    const parts = new Parts('pistons');
    const { gap, z, ring } = PISTON;
    const width = gap * 4 + 0.14;
    // The cabinet, with a vent and bolted side plates.
    parts.box(PAINT.case, at(0, 0.32, -0.27), width - 0.06, 0.64, 0.46, { bevel: 0.012, piece: 0.2 });
    parts.box(PAINT.dark, at(0, 0.05, -0.27), width + 0.02, 0.1, 0.52, { bevel: 0.012 });
    parts.box(PAINT.dark, at(0, 0.66, -0.27), width + 0.04, 0.04, 0.54, { piece: 0.2 });
    parts.box(PAINT.black, at(0, 0.3, -0.037), 0.7, 0.28, 0.006, { bevel: 0 });
    for (let i = 0; i < 5; i++) parts.box(PAINT.frame, at(0, 0.19 + i * 0.055, -0.024).multiply(new THREE.Matrix4().makeRotationX(0.6)), 0.72, 0.036, 0.008, { bevel: 0.002, piece: 0.25 });
    // A dark plate behind the pistons keeps the glow of the crystal out of the way.
    parts.box(PAINT.black, at(0, 1.13, -0.42), width, 0.94, 0.04, { piece: 0.2 });
    for (const side of [-1, 1]) {
      parts.box(PAINT.frame, at(side * (width / 2 - 0.02), 0.34, -0.27), 0.05, 0.56, 0.49, { bevel: 0.01, piece: 0.2 });
      parts.box(PAINT.frame, at(side * (width / 2), 1.13, -0.42), 0.06, 0.98, 0.1, { bevel: 0.012, piece: 0.2 });
      for (const y of [0.18, 0.5]) parts.disc(PAINT.steel, lying(side * (width / 2 - 0.02), y, -0.022), 0.012, 0.012, 6);
      for (const y of [0.75, 1.05, 1.35, 1.55]) parts.disc(PAINT.steel, lying(side * (width / 2), y, -0.367), 0.012, 0.012, 6);
      parts.tube(PAINT.rubber, [[side * 0.4, 1.5, -0.44], [side * 0.42, 1.4, -0.52], [side * 0.36, 0.9, -0.55], [side * 0.34, 0.5, -0.49]], 0.02, { pieces: 12 });
    }
    parts.box(PAINT.frame, at(0, 1.62, -0.42), width + 0.05, 0.06, 0.1, { bevel: 0.012 });
    for (let i = 0; i < 4; i++) {
      const x = this.pistonX(i);
      parts.box(PAINT.rail, at(x, ring, (z - 0.42) / 2 - 0.05), 0.03, 0.025, 0.1);
      // The cylinders that the pistons come out of.
      parts.lathe(PAINT.steel, at(x, 0.68, z), [[0.118, 0], [0.118, 0.025], [0.095, 0.03], [0.095, 0.13], [0.108, 0.135], [0.108, 0.17], [0.1, 0.18], [0.04, 0.18]], 24);
      for (let k = 0; k < 6; k++) {
        const angle = (k + 0.5) / 6 * Math.PI * 2;
        parts.disc(PAINT.dark, at(x + Math.sin(angle) * 0.107, 0.71, z + Math.cos(angle) * 0.107), 0.008, 0.02, 6);
      }
    }

    // The board leans back, to face someone standing in front of it.
    const board = new THREE.Group();
    board.position.set(0, 0.77, -0.06);
    board.rotation.x = -0.5;
    place.add(board);
    board.updateMatrix();
    parts.base = board.matrix.clone();
    parts.box(PAINT.dark, at(0, 0, -0.05), width, 0.22, 0.1, { bevel: 0.014, piece: 0.16 });
    for (const end of [-1, 1]) parts.box(PAINT.frame, at(end * (width / 2 - 0.01), 0, -0.04), 0.04, 0.25, 0.13, { bevel: 0.01 });
    parts.box(PAINT.black, at(0, 0, 0.002), 0.19, 0.19, 0.014, { bevel: 0.006 });
    this.still = new THREE.Mesh(parts.build(), createStationMaterial('metal', 'baked'));
    place.add(this.still);

    // Shafts and caps move. There can be two caps on one shaft.
    const tube = new Parts().lathe(0xffffff, at(0, 0, 0), [[0, -0.5], [0.9, -0.5], [1, -0.42], [1, 0.42], [0.9, 0.5], [0, 0.5]], 24).build();
    tube.attributes.uv.array.forEach((value, i, uv) => { uv[i] = value * 0.08; }); // the shape is far smaller than a metre
    const moving = Array.from({ length: 12 }, () => ({ color: 0xffffff, matrix: placed(0, 0, 0, 0, 0, 0) }));
    this.metal = drawCopies(place, tube, createStationMaterial('metal', 'guess'), moving);
    const hoop = new THREE.TorusGeometry(0.091, 0.008, 6, 28).rotateX(Math.PI / 2);
    this.rings = drawCopies(place, hoop, new THREE.MeshBasicMaterial(), [0, 1, 2, 3].map((i) => (
      { color: 0xffffff, matrix: placed(this.pistonX(i), ring, z, 1, 1, 1) }
    )));
    this.labels = this.addSymbols(place, 9, 8);
    this.labels.position.z = z + 0.102; // just in front of the ring, so that it never crosses the picture

    // On the board: four lamps for the count in, the start button, and a lamp for each stage.
    const lamp = new THREE.CylinderGeometry(0.5, 0.5, 1, 16).rotateX(Math.PI / 2);
    const lampAt = (x, size) => ({ color: 0xffffff, matrix: board.matrix.clone().multiply(placed(x, 0, 0.005, size, size, 0.02)) });
    this.lamps = drawCopies(place, lamp, new THREE.MeshBasicMaterial(), [
      ...[0, 1, 2, 3].map((i) => lampAt(-0.45 + i * 0.09, 0.05)), ...[0, 1, 2].map((i) => lampAt(0.27 + i * 0.09, 0.05)),
    ]);
    this.startButton = this.addButton(board, START_CELL, 0, 0, 0.17);
    this.buttons = [0, 1, 2, 3].map((i) => (
      { panelIndex: Math.floor(i / 2), index: i % 2, pressed: 0, flash: 0, hit: 0, flashColor: new THREE.Color() }
    ));
    for (const mesh of [this.metal, this.rings, this.lamps]) mesh.frustumCulled = false; // their parts move
    this.setRise(0);
  },

  pistonX: (i) => (i - 1.5) * PISTON.gap,
  get places() { return [this.place]; },

  // How far it has come up: 0 is under the floor and 1 all the way up.
  setRise(part) {
    this.place.visible = part > 0;
    industrial.uniforms.risen.value = THREE.MathUtils.smootherstep(part, 0, 1); // its shadow
    this.place.position.y = -RISE.depth * (1 - THREE.MathUtils.smootherstep(part, 0, 1));
  },

  // ---- what this puzzle does its own way

  makeStages: (level, random) => createPistonsPuzzle(level.pistons, random),
  takes({ panelIndex, index }) { return this.current.pistons.includes(panelIndex * 2 + index); },
  toneOf: (panel, button) => ({ from: PISTON.tones[panel * 2 + button], type: 'triangle', volume: 0.22, length: 0.22 }),

  // ---- drawing

  draw(time, holders, dt) {
    if (!this.place.visible) return;
    this.drawButtons(time, holders, dt);
    const beat = pulse.beatAt(time);
    const strength = pulse.strength(time);
    const moving = this.judge && ['count', 'play', 'missed'].includes(this.state);
    const missed = this.state === 'missed';
    const at = (missed ? this.stoppedAt : beat) - this.playFrom;
    const wrong = missed ? this.judge.notes[this.judge.next] : null;
    // After a pause, those from before it do not come up again.
    const strokes = moving ? this.current.strokes.filter((stroke) => stroke.beat >= this.goAt - this.playFrom) : [];
    const color = new THREE.Color();
    const matrix = new THREE.Matrix4();
    const pictures = (this.inVr ? HAND_LANES : KEY_LANES).flat();
    const { z, low, ring, cap, thick } = PISTON;
    const symbol = this.inVr ? PISTON.controllerSymbol : PISTON.symbol;
    const stroke = ring - low;
    let labels = 0;

    this.buttons.forEach((button, i) => {
      button.flash = Math.max(0, button.flash - dt);
      button.hit = Math.max(0, button.hit - dt * 3);
      const live = this.takes(button) && this.state !== 'done';
      // One that was missed stays where it should have been hit.
      const isWrong = Boolean(wrong) && wrong.panel * 2 + wrong.button === i;
      const { height, double } = moving && live ? pistonAt(strokes, i, isWrong ? Math.min(at, wrong.beat) : at) : { height: 0, double: false };
      const x = this.pistonX(i);
      const name = (this.inVr ? this.handLanes : this.keyLanes)[button.panelIndex][button.index];
      const lane = this.inVr ? PART_COLORS[partOf(name)] : LANE_COLORS[i];
      const top = low + height * stroke;
      this.metal.setMatrixAt(i, matrix.copy(placed(x, (0.7 + top) / 2, z, 0.034, top - 0.7, 0.034)));
      this.metal.setColorAt(i, color.set(live ? 0xc9c2cc : 0x4d4a55));

      // The second cap is as far below the first as a piston moves in half a beat.
      [0, 1].forEach((k) => {
        const y = top - k * 0.5 * stroke / PISTON_RISE;
        const shown = k === 0 || double;
        this.metal.setMatrixAt(4 + k * 4 + i, matrix.copy(shown ? placed(x, y, z, cap, thick, cap) : placed(x, y, z, 0, 0, 0)));
        // Darker behind the pictures of a controller, which have more to show than a key.
        color.set(isWrong ? COLORS.red : lane).multiplyScalar(!live ? 0.12 : this.inVr ? 0.2 : 0.42);
        this.metal.setColorAt(4 + k * 4 + i, color);
        if (!shown || !live) return;
        this.labels.setMatrixAt(labels, matrix.makeScale(symbol, symbol, 1).setPosition(x, y, 0));
        this.labels.setColorAt(labels, color.set(isWrong ? COLORS.red : lane));
        this.labels.geometry.attributes.cell.setX(labels, pictures.indexOf(name, button.panelIndex * LANES));
        labels += 1;
      });

      // The ring flashes green for a press in time, and red for a mistake.
      if (isWrong) color.setRGB(4, 0.3, 0.2);
      else if (button.hit) color.setRGB(0.08, 1, 0.25).multiplyScalar(0.6 + 0.6 * button.hit);
      else color.setRGB(0.75, 0.9, 1).multiplyScalar(live ? 0.75 : 0.08);
      this.rings.setColorAt(i, color);
      const size = 1 + 0.25 * button.hit;
      this.rings.setMatrixAt(i, matrix.copy(placed(x, ring, z, size, 1, size)));
    });
    this.labels.count = labels;

    const counted = this.counted(beat);
    for (let i = 0; i < 4; i++) {
      if (this.state === 'count') color.setRGB(0.43, 0.89, 1).multiplyScalar(i < counted ? 1.2 : 0.12);
      else color.setRGB(1, 0.75, 0.55).multiplyScalar(this.state === 'done' ? 0.06 : 0.06 + strength * 0.8);
      this.lamps.setColorAt(i, color);
    }
    for (let i = 0; i < 3; i++) {
      const used = i < this.stages.length;
      if (i < this.stage) color.set(COLORS.green);
      else color.setRGB(0.43, 0.89, 1).multiplyScalar(!used ? 0 : i === this.stage ? 0.7 : 0.12);
      this.lamps.setColorAt(4 + i, color);
    }
    this.labels.geometry.attributes.cell.needsUpdate = true;
    for (const mesh of [this.metal, this.rings, this.labels]) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of [this.metal, this.rings, this.labels, this.lamps]) mesh.instanceColor.needsUpdate = true;
  },
};

// ---------------------------------------------------------------- the engine room

// A door leaf with raised panels and rivets, around its own middle.
function createDoorShape(width, height, depth) {
  const parts = new Parts();
  parts.box(0xffffff, new THREE.Matrix4(), width, height, depth, { bevel: 0.01, piece: 0.5 });
  for (const y of [-1, 1]) {
    for (const x of [-1, 1]) {
      parts.box(0xffffff, at(x * width / 4, y * height / 4, 0), width / 2 - 0.12, height / 2 - 0.2, depth + 0.04, { bevel: 0.018, piece: 0.5 });
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        parts.disc(0xb0b0b0, lying(x * width / 4 + dx * (width / 4 - 0.1), y * height / 4 + dy * (height / 4 - 0.14), 0), 0.014, depth + 0.06, 6);
      }
    }
  }
  return parts.build();
}

const engineRoom = {
  group: new THREE.Group(),
  puzzles: [shutdown, pistons],      // in the order they are played
  step: 0,                           // the one being played
  rise: 1,                           // how far that one has come up out of the floor, from 0 to 1
  exit: null,                        // the door to the bridge
  shutter: 0,                        // the way in: 0 is open, 1 is shut
  crystal: null,
  heat: [],                          // the power left for each stage of the puzzles, from 1 to 0

  build() {
    const { group } = this;
    group.position.set(RING_CENTER.x, 0, RING_CENTER.z);
    scene.add(group);
    industrial.setUp();
    this.ring = buildRing(group);
    this.glow = this.ring.glow;
    this.hatches = createHatches(group);
    for (const puzzle of this.puzzles) puzzle.build(group);

    this.gate = new THREE.Mesh(createDoorShape(DOOR.width, DOOR.height, 0.08), createStationMaterial('metal', 'guess', PAINT.pipe));
    group.add(this.gate);
    this.crystal = createCrystal(group);

    // This door is placed in the coordinates of the whole station, like the cargo bay's.
    const outside = new THREE.Group();
    outside.position.copy(group.position).negate();
    group.add(outside);
    this.exit = createDoor(outside, RING_CENTER.z - RING.radius, EXIT_BUTTON_OUT);
    // The cargo bay's door, in worn metal.
    const { mesh, stripe, button } = this.exit;
    mesh.geometry = createDoorShape(DOOR.width, DOOR.height, 0.1);
    mesh.material = createStationMaterial('metal', 'guess');
    stripe.geometry = new Parts().box(0xffffff, new THREE.Matrix4(), DOOR.width, 0.12, 0.13).build();
    stripe.material = createStationMaterial('metal', 'guess');
    button.plate.material = createStationMaterial('metal', 'guess');
    button.plate.geometry = new Parts().box(0xffffff, new THREE.Matrix4(), 1, 1, 1, { bevel: 0.03, piece: 2 }).build();
    this.blockers = [...this.ring.shell, this.gate, mesh];

    // End of the passage, until the bridge exists.
    const notice = addPanel(1.3, 0.6, 320, outside);
    notice.mesh.position.set(DOOR.x, 1.5, RING_CENTER.z - RING.radius - WALL + 0.02);
    notice.draw((ctx, w) => {
      ctx.textAlign = 'center';
      ctx.fillStyle = COLORS.amber;
      ctx.font = font(44, 600);
      ctx.fillText('Bridge', w / 2, 84);
      ctx.fillStyle = COLORS.text;
      ctx.font = font(32);
      ctx.fillText('Still being built', w / 2, 140);
    });
    group.updateMatrixWorld(true);
    industrial.loadLight().then(() => { this.needsPhotograph = true; });
  },

  // For the reflections: the room without the crystal and the consoles that move.
  photograph() {
    this.needsPhotograph = false;
    industrial.photograph([this.crystal.group, pistons.place]);
  },

  get puzzle() { return this.puzzles[this.step]; },
  get hint() { return this.puzzle.hint; },

  // Where a new game puts you: just inside the door, or in front of the puzzle it starts at.
  get start() {
    if (this.step === 0) return { x: RING_CENTER.x, z: RING_CENTER.z + RING.radius - 0.9, yaw: 0 };
    const angle = sideAngle(HATCH_SIDES[this.puzzle.hatch]);
    const out = CONSOLE.distance + 1;
    return { x: RING_CENTER.x - Math.sin(angle) * out, z: RING_CENTER.z + Math.cos(angle) * out, yaw: -angle, pitch: -0.2 };
  },

  newGame(random, level) {
    pulse.setTempo(level.rhythm.bpm);
    for (const puzzle of this.puzzles) puzzle.newGame(level, random);
    const count = this.puzzles.reduce((sum, { stages }) => sum + stages.length, 0);
    this.crystal.setTendrils(count);
    this.heat = new Array(count).fill(1);
    setDoor(this.exit, 'locked');
    this.exit.slide = 0;
    this.goTo(0);
  },

  // Starts at a puzzle, with those before it finished and this one already up.
  goTo(step) {
    this.puzzles.slice(0, step).forEach((puzzle) => {
      puzzle.stage = puzzle.stages.length;
      puzzle.stop();
    });
    this.step = step;
    this.puzzles.forEach((puzzle, i) => this.setRise(puzzle, i <= step ? 1 : 0));
    this.rise = 1;
  },

  // Opens the hatch first, and then lifts the console through it.
  setRise(puzzle, part) {
    if (puzzle.hatch === undefined) return;
    if (part === 0 || part === 1) this.hatches.setGlow(puzzle.hatch, 0);
    this.hatches.setOpen(puzzle.hatch, THREE.MathUtils.smoothstep(part, 0, RISE.open));
    puzzle.setRise(THREE.MathUtils.clamp((part - RISE.open) / (1 - RISE.open), 0, 1));
  },

  // The next puzzle comes up out of the floor, with a rumble and a knock at the end.
  callNext(time) {
    this.step += 1;
    this.rise = 0;
    hint.textContent = this.hint;
    playTones([523, 659, 784], 0.25);
    pulse.sound(time, { from: 60, to: 90, length: 0.8, volume: 0.3, type: 'sawtooth' });
  },

  // Whether you would see it rise, instead of only finding it there.
  seesNext() {
    const head = headPosition(new THREE.Vector3());
    const spot = this.puzzle.places[0].position;
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
    const there = new THREE.Vector3(spot.x + RING_CENTER.x - head.x, 0, spot.z + RING_CENTER.z - head.z).normalize();
    const around = new THREE.Vector2(head.x - RING_CENTER.x, head.z - RING_CENTER.z).normalize()
      .dot(new THREE.Vector2(spot.x, spot.z).normalize());
    return around > Math.cos(RISE.within) && ahead.dot(there) > 0.75;
  },

  moveNext(time, dt) {
    const { seconds, open } = RISE;
    const waiting = this.rise === open;
    if (waiting && !this.seesNext()) {
      this.hatches.setGlow(this.puzzle.hatch, pulse.strength(time));
      return;
    }
    if (waiting) {
      this.hatches.setGlow(this.puzzle.hatch, 0);
      const left = seconds * (1 - open);
      pulse.sound(time, { from: 48, to: 85, length: left + 1, volume: 0.35, type: 'sawtooth' });
      pulse.sound(time + left, { from: 140, to: 45, length: 0.3, volume: 0.5 });
    }
    this.rise = Math.min(this.rise < open ? open : 1, this.rise + dt / seconds);
    this.setRise(this.puzzle, this.rise);
  },

  // Stops the attempt. On hard that starts the puzzle over, so it is no way around a mistake.
  reset() {
    const { puzzle } = this;
    const running = ['count', 'play', 'missed'].includes(puzzle.state);
    if (running && puzzle.rhythm.restart === 'puzzle') puzzle.stage = 0;
    puzzle.restarting = false;
    puzzle.stop();
  },

  // ---- moving around

  // How far a spot is from the middle, towards the nearest side of the wall.
  measure(x, z) {
    const dx = x - RING_CENTER.x;
    const dz = z - RING_CENTER.z;
    const side = (Math.round(Math.atan2(-dx, dz) / RING_STEP) + RING.sides) % RING.sides;
    const angle = sideAngle(side);
    return { side, across: Math.abs(dx), out: -dx * Math.sin(angle) + dz * Math.cos(angle), distance: Math.hypot(dx, dz) };
  },

  isInside({ x, z }) {
    const { out, distance } = this.measure(x, z);
    return z < RING_CENTER.z + RING.radius && distance < RING.radius + 1 && out < RING.radius - 0.55;
  },

  isBlocked(x, z) {
    const margin = 0.25;
    const { side, across, out, distance } = this.measure(x, z);
    if (distance < RING.keepOut) return true;
    if (out < RING.radius - margin) return false;
    if (across > DOOR.width / 2 - margin) return true;
    if (side === ENTRY_SIDE) return this.shutter > 0;
    return side !== EXIT_SIDE || this.exit.state !== 'open' || out > RING.radius + WALL - margin;
  },

  // ---- using things

  findTarget(origin, nearReach) {
    const toExit = findDoorButton(this.exit, this.blockers, origin, nearReach);
    if (toExit) return toExit;
    const { puzzle } = this;
    const items = this.rise === 1 ? [puzzle.startButton] : [];
    const point = new THREE.Vector3();
    const near = items.find(({ mesh }) => mesh.getWorldPosition(point).distanceTo(origin) < nearReach);
    const hit = near ? null : raycaster.intersectObjects([...this.blockers, ...items.map(({ mesh }) => mesh)], false)[0];
    const item = near || (hit && hit.distance < BUTTON_REACH && items.find(({ mesh }) => mesh === hit.object));
    if (!item) return null;
    return {
      item,
      point: hit ? hit.point : item.mesh.getWorldPosition(new THREE.Vector3()),
      press: (holder, time) => puzzle.pressStart(time),
    };
  },

  // While a puzzle is running, its buttons and keys do nothing else.
  get takesButtons() { return game.room === 'engine' && this.puzzle.running; },

  // A key, by its code. Says whether the puzzle used it.
  pressKey(code, time) {
    if (code === 'Enter' && game.room === 'engine' && this.rise === 1 && this.isNear()) this.puzzle.pressStart(time);
    return this.takesButtons && this.pressLane(this.puzzle.keyLanes, null, code, 'key', time);
  },

  // A button on a controller: 'trigger', 'grip', 'A', 'B', 'X' or 'Y'.
  pressController(handedness, name, time) {
    return this.takesButtons && this.pressLane(this.puzzle.handLanes, handedness === 'left' ? 0 : 1, name, 'hand', time);
  },

  pressLane(lanes, panel, name, kind, time) {
    const { puzzle } = this;
    const button = puzzle.buttons.find(({ panelIndex, index }) => (
      (panel === null || panel === panelIndex) && lanes[panelIndex][index] === name
    ));
    if (!button) return false;
    puzzle.lastKind = kind;
    puzzle.press(button, time, kind, panel === null ? name : `${panel} ${name}`);
    return true;
  },

  releaseKey(code, time) { this.puzzle.release(code, time); },
  releaseController(handedness, name, time) { this.puzzle.release(`${handedness === 'left' ? 0 : 1} ${name}`, time); },

  // ---- pausing. Nothing is updated during a pause.

  pause() {
    pulse.silence();
    this.puzzle.held = null;         // letting go of a bar during a pause is no mistake
  },

  resume(time, pausedAt) {
    this.puzzle.resume(time, pausedAt);
  },

  isNear() {
    const head = headPosition(new THREE.Vector3());
    return this.puzzle.places.some(({ position }) => Math.hypot(head.x - RING_CENTER.x - position.x, head.z - RING_CENTER.z - position.z) < PUZZLE_REACH);
  },

  // ---- every frame

  update(holders, dt, active) {
    const inside = game.room === 'engine';
    if (!this.group.visible) return;
    if (this.needsPhotograph) this.photograph();
    // The way in drops shut behind you.
    this.shutter = THREE.MathUtils.clamp(this.shutter + (inside ? dt : -dt) / 0.5, 0, 1);
    this.gate.position.set(0, DOOR.height * (1.5 - this.shutter), RING.radius + 0.06);
    this.gate.visible = this.shutter > 0;

    for (const puzzle of this.puzzles) puzzle.setPictures(renderer.xr.isPresenting);
    const time = pulse.now();
    const finished = () => this.puzzle.state === 'done' && this.step === this.puzzles.length - 1;
    if (inside && active) {
      pulse.volume = finished() ? 0 : 0.25 + 0.75 * (this.heat.reduce((sum, heat) => sum + heat, 0) / this.heat.length);
      pulse.update(time);
      if (this.rise < 1) this.moveNext(time, dt);
      this.puzzle.update(time, this.isNear());
      if (this.puzzle.state === 'done' && !finished()) this.callNext(time);
      if (finished() && this.exit.state === 'locked') {
        setDoor(this.exit, 'ready');
        playTones([523, 659, 784, 1047], 0.3);
      }
    } else if (this.puzzle.running) {
      this.reset(); // the menu is open
    }
    for (const puzzle of this.puzzles) puzzle.draw(time, holders, dt);
    updateDoor(this.exit, holders, dt);

    // Each finished stage cuts off some of the energy, until the crystal goes dark.
    const cleared = this.puzzles.reduce((sum, { stage }) => sum + stage, 0);
    this.heat = this.heat.map((heat, i) => THREE.MathUtils.clamp(heat + (i < cleared ? -dt : dt) / 0.8, 0, 1));
    this.crystal.update(this.heat, pulse.strength(time), dt);
    const lit = finished() ? 0.08 : 0.15 + 0.8 * pulse.strength(time);
    this.glow.material.color.setRGB(0.5, 0.2, 1).multiplyScalar(lit * 1.6);
    // The room is lit by what glows in it.
    const power = this.heat.reduce((sum, heat) => sum + heat, 0) / this.heat.length;
    const { crystalColor, stripColor } = industrial.uniforms;
    crystalColor.value.setRGB(0.5, 0.17, 1).multiplyScalar(0.85 * power * (0.72 + 0.5 * pulse.strength(time)));
    stripColor.value.setRGB(0.5, 0.17, 1).multiplyScalar(lit * 2);
  },
};
