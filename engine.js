'use strict';
/* global THREE, game, WALL, DOOR, BUTTON_REACH, COLORS, scene, raycaster, renderer, keys, audio, createDoor, setDoor,
   updateDoor, findDoorButton, headPosition, drawBoxes, addPanel, camera, createTexture, createRandom, font, playTones,
   createShutdownPuzzle, createPistonsPuzzle, pistonAt, PISTON_RISE, createJudge, hint */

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

// The picture of a lane, in white and dark, to be tinted.
function drawLaneSymbol(ctx, name, hand, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = '#ffffff';
  // A round button, trigger or grip on the controller, or a square key.
  const side = hand ? 'R' : 'L';
  let label = name.slice(-1);
  if (name === 'trigger') {
    // Shaped like the trigger from the front: wide at the top and narrower where the finger pulls.
    label = `${side}T`;
    ctx.fill(new Path2D('M4 34Q4 4 34 4H66Q96 4 96 34L84 82Q80 96 66 96H34Q20 96 16 82Z'));
  } else if (name === 'grip') {
    // A long bar.
    label = `${side}G`;
    ctx.fill(new Path2D('M20 20H80Q99 20 99 50Q99 80 80 80H20Q1 80 1 50Q1 20 20 20Z'));
  } else {
    ctx.beginPath();
    if (name.length === 1) ctx.arc(50, 50, 46, 0, Math.PI * 2);
    else ctx.rect(6, 6, 88, 88);
    ctx.fill();
  }
  ctx.fillStyle = '#0d1826';
  ctx.font = font(label.length > 1 ? 46 : 66, 800);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 50, name === 'trigger' ? 50 : 54);
  ctx.restore();
}

// All of them in one image, with a tile behind each for the buttons on the console.
function createLaneTexture(lanes, tiles) {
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
    const inset = tiles ? 24 : 5;
    lanes.flat().forEach((name, cell) => {
      const [x, y] = at(cell);
      addTile(cell);
      drawLaneSymbol(ctx, name, Math.floor(cell / LANES), x + inset, y + inset, 128 - inset * 2);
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

// Walls, floor and ceiling in one piece, with the glow of the crystal painted into the corners'
// colours, so that it costs nothing to light.
function createRingShell(openings) {
  const positions = [];
  const colors = [];
  const uvs = [];
  const point = new THREE.Vector3();
  const half = RING.radius * Math.tan(RING_STEP / 2);

  // Corners go anticlockwise, seen from the side that shows.
  const addQuad = (matrix, corners, shades) => {
    const flat = Math.abs(corners[0][1] - corners[2][1]) < 1e-6;
    const sideways = Math.abs(corners[0][0] - corners[2][0]) < 1e-6;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [x, y, z] = corners[i];
      point.set(x, y, z).applyMatrix4(matrix);
      positions.push(point.x, point.y, point.z);
      const shade = new THREE.Color(shades[i] || shades[0]);
      colors.push(shade.r, shade.g, shade.b);
      if (flat) uvs.push(point.x, point.z);
      else uvs.push(sideways ? z : x, y);
    }
  };

  const wall = 0xb39c92;
  const inside = 0x9a8886;
  for (let side = 0; side < RING.sides; side++) {
    const matrix = sideMatrix(side);
    const addWall = (x1, x2, y1, y2) => {
      if (x2 > x1 && y2 > y1) addQuad(matrix, [[x1, y1, 0], [x2, y1, 0], [x2, y2, 0], [x1, y2, 0]], [wall]);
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
        addQuad(matrix, [[x1, 0, -depth], [x2, 0, -depth], [x2, height, -depth], [x1, height, -depth]], [inside]);
        addQuad(matrix, [[x1, 0, 0], [x1, 0, -depth], [x1, height, -depth], [x1, height, 0]], [inside]);
        addQuad(matrix, [[x2, 0, -depth], [x2, 0, 0], [x2, height, 0], [x2, height, -depth]], [inside]);
        addQuad(matrix, [[x1, 0, 0], [x2, 0, 0], [x2, 0, -depth], [x1, 0, -depth]], [inside]);
        addQuad(matrix, [[x1, height, -depth], [x2, height, -depth], [x2, height, 0], [x1, height, 0]], [inside]);
      }
    } else {
      addWall(-half, half, 0, RING.height);
    }
    // Floor and ceiling, in two steps from the wall to the crystal.
    const steps = [[RING.radius, 0x6b6a78, 0x6a6672], [3.6, 0x736880, 0x6c6480], [1.2, 0x9474bd, 0x8a6ab8]];
    for (let i = 0; i < 2; i++) {
      const [[outer, floorOuter, topOuter], [inner, floorInner, topInner]] = [steps[i], steps[i + 1]];
      const [a, b] = [outer, inner].map((radius) => radius * Math.tan(RING_STEP / 2));
      const [near, far] = [RING.radius - outer, RING.radius - inner];
      addQuad(matrix, [[a, 0, near], [-a, 0, near], [-b, 0, far], [b, 0, far]], [floorOuter, floorOuter, floorInner, floorInner]);
      const top = RING.height;
      addQuad(matrix, [[-a, top, near], [a, top, near], [b, top, far], [-b, top, far]], [topOuter, topOuter, topInner, topInner]);
    }
  }

  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  // Bolted metal plates, one metre across.
  const plates = createTexture(256, 256, (ctx, w, h) => {
    const random = createRandom(11);
    ctx.fillStyle = '#e4e4e4';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(255, 255, 255, 0.3)' : 'rgba(0, 0, 0, 0.08)';
      ctx.fillRect(random() * w, random() * h, 8 + random() * 50, 2);
    }
    ctx.strokeStyle = '#8b8b8b';
    ctx.lineWidth = 5;
    ctx.strokeRect(0, 0, w, h);
    ctx.fillStyle = '#9b9b9b';
    for (const x of [22, w - 22]) {
      for (const y of [22, h - 22]) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  plates.wrapS = plates.wrapT = THREE.RepeatWrapping;
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: plates, vertexColors: true }));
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

function buildRing(group) {
  const openings = {
    [ENTRY_SIDE]: { width: DOOR.width, height: DOOR.height },
    [EXIT_SIDE]: { width: DOOR.width, height: DOOR.height, depth: WALL },
  };
  const shell = createRingShell(openings);
  group.add(shell);

  const half = RING.radius * Math.tan(RING_STEP / 2);
  const boxes = [];
  const add = (side, color, ...place) => boxes.push({ color, matrix: sideMatrix(side).multiply(placed(...place)) });
  const trim = 0x5d5054;
  const pale = 0xd8cfc8;
  for (let side = 0; side < RING.sides; side++) {
    add(side, trim, half, RING.height / 2, 0.02, 0.2, RING.height, 0.16);
    const opening = openings[side];
    if (!opening) add(side, trim, 0, 0.15, 0.03, half * 2, 0.3, 0.06);
    if (side === ENTRY_SIDE) {
      const x = opening.width / 2 + 0.05;
      for (const at of [-x, x]) add(side, pale, at, opening.height / 2, 0.03, 0.1, opening.height, 0.1);
      add(side, pale, 0, opening.height + 0.05, 0.03, opening.width + 0.2, 0.1, 0.1);
    }
    // Lights over every other side, high up and out of the way.
    if (side % 2 === 1) add(side, new THREE.Color(9, 8, 7), 0, 3.45, 0.06, 0.9, 0.08, 0.06);
  }
  // The exit has the same frame as the cargo bay's door.
  for (const at of [-1, 1]) add(EXIT_SIDE, pale, at * (DOOR.width / 2 + 0.09), DOOR.height / 2, 0.05, 0.18, DOOR.height, 0.1);
  add(EXIT_SIDE, pale, 0, DOOR.height + 0.09, 0.05, DOOR.width + 0.36, 0.18, 0.1);
  add(ENTRY_SIDE, trim, 0, 0.005, 0, DOOR.width, 0.03, 0.2);
  // A railing around the crystal, left open where consoles stand or will rise from the floor.
  const open = [EXIT_SIDE, ...HATCH_SIDES].flatMap((side) => [side - 1, side, side + 1]);
  const railHalf = RING.rail * Math.tan(RING_STEP / 2);
  for (let side = 0; side < RING.sides; side++) {
    if (open.includes(side)) continue;
    const z = RING.radius - RING.rail;
    add(side, 0xb3a49e, 0, 1, z, railHalf * 2 + 0.02, 0.05, 0.05);
    add(side, 0x8d7f7c, 0, 0.55, z, railHalf * 2, 0.035, 0.035);
    add(side, 0x8d7f7c, -railHalf, 0.5, z, 0.05, 1, 0.05);
    if (open.includes((side + 1) % RING.sides)) add(side, 0x8d7f7c, railHalf, 0.5, z, 0.05, 1, 0.05);
  }
  // Frames of the hatches in the floor. createHatches makes the halves that shut them.
  for (const side of HATCH_SIDES) add(side, 0x16151b, 0, 0.004, RING.radius - HATCH.out, HATCH.width + 0.1, 0.008, HATCH.depth + 0.1);
  // The exit's button stands on a post, clear of the corner.
  add(EXIT_SIDE, 0x4a4247, -DOOR.width / 2 - 0.4, 0.77, EXIT_BUTTON_OUT - 0.1, 0.3, 1.54, 0.2);
  drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes);

  // Pipes: rings with as many corners as the room, running above the doors.
  const metal = new THREE.MeshLambertMaterial();
  const ring = new THREE.TorusGeometry(1, 0.016, 6, RING.sides).rotateX(Math.PI / 2).rotateY(RING_STEP / 2);
  const wide = (RING.radius - 0.14) / Math.cos(RING_STEP / 2);
  drawCopies(group, ring, metal, [
    { color: 0xb87347, matrix: placed(0, 2.98, 0, wide, wide, wide) },
    { color: 0x7e8894, matrix: placed(0, 3.2, 0, wide, wide * 0.8, wide) },
  ]);
  // The base under the crystal, and the ring on the ceiling that the energy comes from.
  drawCopies(group, new THREE.CylinderGeometry(1, 1.12, 1, RING.sides * 2), metal, [
    { color: 0x4d4348, matrix: placed(0, 0.13, 0, 1.4, 0.26, 1.4) },
    { color: 0x6d6070, matrix: placed(0, 0.3, 0, 0.9, 0.1, 0.9) },
    { color: 0x4d4348, matrix: placed(0, RING.height - 0.1, 0, 1.25, 0.2, 1.25) },
  ]);

  // Strips of light above the skirting, which blink on the beat all around the room.
  const strips = [];
  for (let side = 0; side < RING.sides; side++) {
    if (!openings[side]) strips.push({ color: 0xffffff, matrix: sideMatrix(side).multiply(placed(0, 0.34, 0.02, half * 2 - 0.3, 0.05, 0.05)) });
  }
  const glow = drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), strips);
  return { shell, glow };
}

// The halves that shut the hatches, drawn in one go. They slide apart over the floor.
function createHatches(group) {
  const place = (side, half, open) => (
    sideMatrix(side).multiply(placed(half * HATCH.width * (0.25 + open * 0.5), 0.018, RING.radius - HATCH.out, HATCH.width / 2 - 0.02, 0.02, HATCH.depth))
  );
  const mesh = drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(),
    HATCH_SIDES.flatMap((side) => [-1, 1].map((half) => ({ color: 0x7a6f80, matrix: place(side, half, 0) }))));
  return {
    setOpen(index, open) {
      [-1, 1].forEach((half, i) => mesh.setMatrixAt(index * 2 + i, place(HATCH_SIDES[index], half, open)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
    // Lights up a hatch, to show that something is coming.
    setGlow(index, glow) {
      const color = new THREE.Color(0x7a6f80).lerp(new THREE.Color(0.3, 2.2, 3), glow);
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
  };
  const glowing = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };

  const gem = new THREE.Mesh(createCrystalShape(), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying float vShade;
      varying float vHeight;
      void main() {
        // The light depends on where you look from, so the faces flash as it turns.
        vec3 seen = normalize(normalMatrix * normal);
        vShade = 0.25 + 0.35 * max(0.0, dot(seen, normalize(vec3(-0.5, 0.7, 0.5)))) + 0.75 * pow(max(0.0, dot(seen, normalize(vec3(0.45, 0.25, 0.85)))), 5.0);
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float beat;
      uniform float power;
      varying float vShade;
      varying float vHeight;
      void main() {
        vec3 dark = vec3(0.035, 0.03, 0.06) + vec3(0.1, 0.1, 0.14) * vShade;
        vec3 lit = mix(vec3(0.16, 0.02, 0.5), vec3(0.9, 0.42, 1.0), vShade * vShade) * (0.3 + vShade) * (0.8 + 0.45 * beat);
        lit += vec3(0.16, 0.05, 0.24) * smoothstep(0.7, 0.0, abs(vHeight)) * beat;
        gl_FragColor = vec4(mix(dark, lit, power), 1.0);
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
  middle.add(gem, shield, tendrils);
  group.add(middle);
  let turn = 0;

  return {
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
      shield.visible = tendrils.visible = power > 0.01;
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

// The pictures of the buttons to press: keys first, then controller buttons. Made once, for all puzzles.
let madePictures = null;
function lanePictures() {
  madePictures = madePictures || [KEY_LANES, HAND_LANES].map((lanes) => ({
    tiles: createLaneTexture(lanes, true), falling: createLaneTexture(lanes, false),
  }));
  return madePictures;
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
      uniforms: { shapes: { value: lanePictures()[0].falling }, top: { value: top } },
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
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: lanePictures()[0].tiles }));
    mesh.position.set(x, y, 0.025);
    board.add(mesh);
    return { mesh, pressed: 0, flash: 0, hit: 0, flashColor: new THREE.Color() };
  },

  // Shows controller buttons in the headset, and keys on a laptop.
  setPictures(inVr) {
    if (this.inVr === inVr) return;
    this.inVr = inVr;
    const { tiles, falling } = lanePictures()[inVr ? 1 : 0];
    for (const { mesh } of [this.startButton, ...this.buttons]) {
      if (mesh) mesh.material.map = tiles;
    }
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
  drawn: '',

  // ---- building

  build(group) {
    const boxes = [];
    const lamps = [];
    this.panels = SHUTDOWN_ANGLES.map((angle) => {
      const { width, depth, boardHeight, screenWidth, screenHeight, screenY, screenZ } = CONSOLE;
      const place = new THREE.Group();
      const middle = consoleMatrix(angle);
      place.applyMatrix4(middle);
      group.add(place);
      const add = (color, ...at) => boxes.push({ color, matrix: middle.clone().multiply(placed(...at)) });
      const top = boardHeight - 0.26;
      add(0x4a4247, 0, top / 2, -depth / 2 - 0.02, width - 0.1, top, depth - 0.06);
      add(0x2c2a33, 0, screenY, screenZ - 0.05, screenWidth + 0.08, screenHeight + 0.08, 0.08);
      add(0x4a4247, 0, screenY - 0.3, screenZ - 0.12, 0.3, 0.7, 0.08);

      // The board leans back a little, to face someone standing in front of it.
      const board = new THREE.Group();
      board.position.set(0, boardHeight, -0.2);
      board.rotation.x = -0.42;
      place.add(board);
      board.updateMatrix();
      boxes.push({ color: 0x35323c, matrix: middle.clone().multiply(board.matrix).multiply(placed(0, 0, -0.05, width - 0.1, 0.56, 0.1)) });
      lamps.push({ color: 0xffffff, matrix: middle.clone().multiply(board.matrix).multiply(placed(0.44, -0.15, 0.01, 0.12, 0.12, 0.03)) });

      const screen = addPanel(screenWidth, screenHeight, 700, place);
      screen.mesh.position.set(0, screenY, screenZ - 0.005);
      const falling = this.addSymbols(place, screenY + screenHeight / 2 - FALL.header, FALL.most);
      falling.position.z = screenZ + 0.002;
      return { place, board, screen, falling };
    });
    drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes);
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
    this.inVr = inVr;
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
    const falling = inVr ? controllerPictures().falling : lanePictures()[0].falling;
    for (const symbols of this.symbols) symbols.material.uniforms.shapes.value = falling;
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
    const { image } = this.inVr ? controllerPictures().falling : lanePictures()[0].falling;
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
  symbol: 0.092,
  tones: [196, 262, 330, 392],
};
const PISTON_KEYS = [['KeyD', 'KeyF'], ['KeyJ', 'KeyK']];
const PISTON_BUTTONS = [['grip', 'trigger'], ['trigger', 'grip']];

const pistons = {
  __proto__: rhythmPuzzle,
  hint: 'Click the blue button, then press each key as its piston reaches the ring · R stops · N new game · P pause · Esc menu',
  keyLanes: PISTON_KEYS,
  handLanes: PISTON_BUTTONS,
  hatch: 0,                          // which one it rises from
  buttons: [],                       // the pistons, from left to right
  symbols: [],
  place: null,                       // the console, which moves up and down as a whole
  metal: null, rings: null, lamps: null, labels: null,

  // ---- building

  build(group) {
    const place = new THREE.Group();
    place.applyMatrix4(consoleMatrix(sideAngle(HATCH_SIDES[this.hatch])));
    group.add(place);
    this.place = place;

    const boxes = [];
    const add = (color, ...at) => boxes.push({ color, matrix: placed(...at) });
    const { gap, z, ring } = PISTON;
    const width = gap * 4 + 0.14;
    add(0x4a4247, 0, 0.32, -0.27, width, 0.64, 0.5);
    add(0x35323c, 0, 0.66, -0.27, width + 0.04, 0.04, 0.54);
    // A dark plate behind the pistons keeps the glow of the crystal out of the way.
    add(0x24222b, 0, 1.13, -0.42, width, 0.94, 0.04);
    for (const side of [-1, 1]) add(0x5d5054, side * (width / 2), 1.13, -0.42, 0.05, 0.98, 0.09);
    add(0x5d5054, 0, 1.62, -0.42, width + 0.05, 0.05, 0.09);
    for (let i = 0; i < 4; i++) add(0x8d7f7c, this.pistonX(i), ring, (z - 0.42) / 2 - 0.05, 0.03, 0.025, 0.1);

    // The board leans back, to face someone standing in front of it.
    const board = new THREE.Group();
    board.position.set(0, 0.77, -0.06);
    board.rotation.x = -0.5;
    place.add(board);
    board.updateMatrix();
    boxes.push({ color: 0x35323c, matrix: board.matrix.clone().multiply(placed(0, 0, -0.05, width, 0.22, 0.1)) });
    drawCopies(place, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes);

    // Housings stand still. Shafts and caps, of which there can be two, move.
    const tube = new THREE.CylinderGeometry(1, 1, 1, 20);
    const housings = [0, 1, 2, 3].map((i) => ({ color: 0x6d6070, matrix: placed(this.pistonX(i), 0.76, z, 0.095, 0.2, 0.095) }));
    const moving = Array.from({ length: 12 }, () => ({ color: 0xffffff, matrix: placed(0, 0, 0, 0, 0, 0) }));
    this.metal = drawCopies(place, tube, new THREE.MeshLambertMaterial(), [...housings, ...moving]);
    const hoop = new THREE.TorusGeometry(0.091, 0.008, 6, 28).rotateX(Math.PI / 2);
    this.rings = drawCopies(place, hoop, new THREE.MeshBasicMaterial(), housings.map((_, i) => (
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
    const { z, low, ring, cap, thick, symbol } = PISTON;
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
      const top = low + height * stroke;
      this.metal.setMatrixAt(4 + i, matrix.copy(placed(x, (0.7 + top) / 2, z, 0.034, top - 0.7, 0.034)));
      this.metal.setColorAt(4 + i, color.set(live ? 0xc9c2cc : 0x4d4a55));

      // The second cap is as far below the first as a piston moves in half a beat.
      [0, 1].forEach((k) => {
        const y = top - k * 0.5 * stroke / PISTON_RISE;
        const shown = k === 0 || double;
        this.metal.setMatrixAt(8 + k * 4 + i, matrix.copy(shown ? placed(x, y, z, cap, thick, cap) : placed(x, y, z, 0, 0, 0)));
        const lane = LANE_COLORS[i];
        color.set(isWrong ? COLORS.red : lane).multiplyScalar(live ? 0.42 : 0.12);
        this.metal.setColorAt(8 + k * 4 + i, color);
        if (!shown || !live) return;
        this.labels.setMatrixAt(labels, matrix.makeScale(symbol, symbol, 1).setPosition(x, y, 0));
        this.labels.setColorAt(labels, color.set(isWrong ? COLORS.red : lane));
        const lanes = this.inVr ? this.handLanes : this.keyLanes;
        const name = lanes[button.panelIndex][button.index];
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
    const { shell, glow } = buildRing(group);
    this.glow = glow;
    this.hatches = createHatches(group);
    for (const puzzle of this.puzzles) puzzle.build(group);

    this.gate = new THREE.Mesh(new THREE.BoxGeometry(DOOR.width, DOOR.height, 0.08), new THREE.MeshLambertMaterial({ color: 0x8d7f7c }));
    group.add(this.gate);
    this.crystal = createCrystal(group);

    // This door is placed in the coordinates of the whole station, like the cargo bay's.
    const outside = new THREE.Group();
    outside.position.copy(group.position).negate();
    group.add(outside);
    this.exit = createDoor(outside, RING_CENTER.z - RING.radius, EXIT_BUTTON_OUT);
    this.blockers = [shell, this.gate, this.exit.mesh];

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
    this.glow.material.color.setRGB(0.5, 0.2, 1).multiplyScalar(lit);
  },
};
