'use strict';
/* global THREE, game, WALL, DOOR, BUTTON_REACH, COLORS, scene, raycaster, renderer, keys, audio, createDoor, setDoor,
   updateDoor, findDoorButton, headPosition, drawBoxes, addPanel, createTexture, createRandom, font, playTones,
   createShutdownPuzzle, createJudge */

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

// Where the next puzzles will rise out of the floor, each once the one before it is finished.
const HATCH_SIDES = [3, 13];
const EXIT_BUTTON_OUT = 0.4;         // how far its button stands out from the wall
const PUZZLE_REACH = 3;              // walk further away than this and the puzzle waits for you

// The crystal and what surrounds it. Its glow is its own colour, not a light.
const CRYSTAL = {
  y: 1.95,                           // the middle of the crystal and of its force field
  field: { radius: 1.3, height: 1.48, detail: 4, line: 0.013 },
  tendrils: 3,                       // for each stage; they are cut off as stages are finished
};
const LANE = 0.21;                   // between the middles of two buttons, and of the symbols that fall towards them
const FALL = {
  beats: 2.5,                        // how long a symbol is in view before it has to be pressed
  size: 0.094,
  line: 0.09, header: 0.09,          // from the bottom of the screen to the line, and from the top to where they appear
  most: 48,                          // drawn at once on one screen
};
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
  // Shut hatches in the floor, in two halves.
  for (const side of HATCH_SIDES) {
    const z = RING.radius - CONSOLE.distance + 0.27;
    add(side, 0x2c2a33, 0, 0.004, z, 2.3, 0.008, 0.76);
    for (const at of [-0.555, 0.555]) add(side, 0x7a6f80, at, 0.01, z, 1.08, 0.02, 0.66);
  }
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
  },
};

// ---------------------------------------------------------------- the shutdown puzzle

// Two panels side by side, one for each hand. The buttons to press on the controller, or the keys,
// fall down the screens. Each has to be pressed as it reaches the line at the bottom.
// Stages use one hand or both, and a panel that is not in use stays dark.
const shutdown = {
  state: 'idle',                     // then 'count', 'play', and 'missed' or 'cleared'; 'done' at the end
  stage: 0,
  stages: [],
  rhythm: null,
  inVr: false,                       // whether to show controller buttons or keys
  buttons: [],                       // of both panels
  panels: [],
  startButton: null,
  lamps: null,
  countFrom: 0,                      // beats on which the parts of this attempt start
  playFrom: 0,
  resumeAt: 0,                       // the beat on which the next attempt starts by itself
  plan: [],                          // sounds still to come
  judge: null,
  stoppedAt: 0,                      // the beat of the last mistake, where the symbols stop falling
  held: null,                        // what keeps a button down: a hand, or the name of a key
  lag: { key: 0, hand: 0 }, // how late presses usually arrive, learned as you play
  drawn: '',

  // ---- building

  build(group) {
    this.pictures = [KEY_LANES, HAND_LANES].map((lanes) => ({
      tiles: createLaneTexture(lanes, true), falling: createLaneTexture(lanes, false),
    }));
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
      return { place, board, screen, falling: this.addFalling(place) };
    });
    drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes);
    const lampShape = new THREE.CylinderGeometry(0.5, 0.5, 1, 20).rotateX(Math.PI / 2);
    this.lamps = drawCopies(group, lampShape, new THREE.MeshBasicMaterial(), lamps);
    this.startButton = this.addButton(this.panels[1], START_CELL, 0, -0.15, 0.17);
    this.buttons = this.panels.flatMap((panel, panelIndex) => Array.from({ length: LANES }, (_, index) => (
      Object.assign(this.addButton(panel, panelIndex * LANES + index, this.laneX(index), 0.1, 0.19), { panelIndex, index })
    )));
  },

  // The falling symbols of one screen, drawn in one go. Only their places and colours change, so
  // the screen itself does not have to be painted again for every frame.
  addFalling(place) {
    const { screenY, screenHeight, screenZ } = CONSOLE;
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: { shapes: { value: this.pictures[0].falling }, top: { value: screenY + screenHeight / 2 - FALL.header } },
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
    }), FALL.most);
    mesh.geometry.setAttribute('cell', new THREE.InstancedBufferAttribute(new Float32Array(FALL.most), 1));
    mesh.setColorAt(0, new THREE.Color());
    mesh.position.z = screenZ + 0.002;
    mesh.count = 0;
    mesh.frustumCulled = false;      // it draws nothing unless the puzzle is being played
    place.add(mesh);
    return mesh;
  },

  // Buttons share one picture; only their colour changes.
  addButton(panel, cell, x, y, size) {
    const geometry = new THREE.BoxGeometry(size, size, 0.05);
    const { uv } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      // The front shows the symbol, and the other sides a plain corner of the picture.
      const front = i >= 16 && i < 20;
      if (front) uv.setXY(i, ((cell % 8) + uv.getX(i)) / 8, (1 - Math.floor(cell / 8) + uv.getY(i)) / 2);
      else uv.setXY(i, 0.99, 0.1);
    }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: this.pictures[0].tiles }));
    mesh.position.set(x, y, 0.025);
    panel.board.add(mesh);
    return { mesh, panel, pressed: 0, flash: 0, hit: 0, flashColor: new THREE.Color() };
  },

  // Shows controller buttons in the headset, and keys on a laptop.
  setPictures(inVr) {
    if (this.inVr === inVr) return;
    this.inVr = inVr;
    const { tiles, falling } = this.pictures[inVr ? 1 : 0];
    for (const { mesh } of [this.startButton, ...this.buttons]) mesh.material.map = tiles;
    for (const panel of this.panels) panel.falling.material.uniforms.shapes.value = falling;
  },

  newGame(settings, rhythm, random) {
    this.rhythm = rhythm;
    this.stages = createShutdownPuzzle(settings, random);
    this.stage = 0;
    this.stop();
  },

  // ---- playing

  get current() { return this.stages[Math.min(this.stage, this.stages.length - 1)]; },
  isLive(panelIndex) { return this.current.panels.includes(panelIndex); },
  get running() { return !['idle', 'done'].includes(this.state); },

  stop() {
    this.state = this.stage < this.stages.length ? 'idle' : 'done';
    this.plan = [];
    this.judge = null;
    this.held = null;
  },

  // Plans a whole attempt. The first symbols are already falling while four beats are counted in.
  start(beat) {
    for (const code of KEY_LANES.flat()) keys.delete(code); // stop walking with keys that now play
    this.state = 'count';
    this.countFrom = beat;
    this.playFrom = beat + 4;
    this.held = null;
    this.judge = createJudge(this.current.notes, pulse.secondsPerBeat, this.rhythm.window);
    this.plan = [0, 1, 2, 3].map((i) => (
      { time: pulse.timeOf(beat + i), from: i === 3 ? 1320 : 880, length: 0.06, volume: 0.12 }
    ));
  },

  // The second panel sounds an octave lower.
  toneOf(panel, button) {
    return {
      from: LANE_TONES[button] / (panel ? 2 : 1), type: panel ? 'triangle' : 'sine', volume: panel ? 0.24 : 0.16, length: 0.25,
    };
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
    if (!this.isLive(panelIndex)) return;
    if (['count', 'play', 'missed'].includes(this.state)) {
      const sincePlay = time - pulse.timeOf(this.playFrom);
      this.learnLag(panelIndex, index, sincePlay, kind);
      if (this.state === 'missed') return;
      const result = this.judge.press(panelIndex, index, sincePlay - this.lag[kind]);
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
    // Walking off stops everything but your turn, where it simply counts as a mistake.
    if (!near && ['count', 'cleared'].includes(this.state)) this.stop();
    if (this.state === 'count' && beat >= this.playFrom - 0.5) this.state = 'play';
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

  draw(time, holders, dt) {
    const beat = pulse.beatAt(time);
    const strength = pulse.strength(time);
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
      }
    };
    for (const button of this.buttons) paint(button, this.isLive(button.panelIndex));
    paint(this.startButton, this.state === 'idle');
    if (this.state === 'idle' && !aimed.includes(this.startButton)) this.startButton.mesh.material.color.setRGB(0.6, 1.2 + strength, 1.6 + strength);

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
    const counted = this.state === 'count' ? Math.floor(beat - this.countFrom) + 1 : 0;
    const wanted = [this.state, this.stage, counted, this.drawnGame, this.inVr].join();
    if (wanted === this.drawn) return;
    this.drawn = wanted;
    this.panels.forEach(({ screen }, i) => screen.draw((ctx, w, h) => this.drawScreen(ctx, w, h, i, counted)));
  },

  laneX(index) { return (index - (LANES - 1) / 2) * LANE; },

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
      notes.forEach((note, i) => {
        if (note.panel !== panel || (i < next && note !== holding)) return;
        // A symbol that is being held stays on the line while its bar runs out.
        const y = Math.max(line + (this.playFrom + note.beat - beat) * perBeat, note === holding ? line : -Infinity);
        if (y > top || y < line - FALL.line) return;
        const x = this.laneX(note.button);
        const wrong = this.state === 'missed' && i === next;
        if (note.length) {
          const end = Math.min(top, line + (this.playFrom + note.beat + note.length - beat) * perBeat);
          color.set(wrong ? COLORS.red : LANE_COLORS[note.button]).multiplyScalar(0.45);
          if (end > y) add(PLAIN_CELL, x, (y + end) / 2, FALL.size * 0.4, end - y);
        }
        color.set(wrong ? COLORS.red : LANE_COLORS[note.button]);
        add(panel * LANES + note.button, x, y, FALL.size, FALL.size);
      });
    }
    // A press in time makes the symbol on the line swell and fade.
    for (const button of this.buttons) {
      if (button.panelIndex !== panel || !button.hit) continue;
      color.set(COLORS.green).multiplyScalar(button.hit);
      const size = FALL.size * (1.7 - 0.6 * button.hit);
      add(panel * LANES + button.index, this.laneX(button.index), line, size, size);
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
      return;
    }

    // A lane for each button, and the line with the outlines that the symbols have to reach.
    const line = height - FALL.line * pixels;
    const size = FALL.size * pixels;
    for (let i = 0; i < LANES; i++) {
      const x = width / 2 + this.laneX(i) * pixels;
      ctx.fillStyle = '#142234';
      ctx.fillRect(x - LANE * pixels * 0.46, FALL.header * pixels, LANE * pixels * 0.92, height);
    }
    ctx.fillStyle = '#24364c';
    ctx.fillRect(0, line - size * 0.72, width, size * 1.44);
    const { image } = this.pictures[this.inVr ? 1 : 0].falling;
    ctx.globalAlpha = 0.3;
    for (let i = 0; i < LANES; i++) {
      const x = width / 2 + this.laneX(i) * pixels - size / 2;
      ctx.drawImage(image, (panel * LANES + i) * 128, 0, 128, 128, x, line - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  },
};

// ---------------------------------------------------------------- the engine room

const engineRoom = {
  hint: 'Walk around the crystal · Click the blue button to start, then press the keys as they reach the line · R stops · N for a new game · Esc for menu',
  start: { x: RING_CENTER.x, z: RING_CENTER.z + RING.radius - 0.9 },
  group: new THREE.Group(),
  puzzle: shutdown,                  // the one being played; more will follow it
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
    shutdown.build(group);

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

  newGame(random, level) {
    pulse.setTempo(level.rhythm.bpm);
    shutdown.drawnGame = (shutdown.drawnGame || 0) + 1;
    shutdown.restarting = false;
    shutdown.newGame(level.shutdown, level.rhythm, random);
    this.crystal.setTendrils(shutdown.stages.length);
    this.heat = shutdown.stages.map(() => 1);
    setDoor(this.exit, 'locked');
    this.exit.slide = 0;
  },

  // Stops the attempt. On hard that starts the puzzle over, so it is no way around a mistake.
  reset() {
    const running = ['count', 'play', 'missed'].includes(shutdown.state);
    if (running && shutdown.rhythm.restart === 'puzzle') shutdown.stage = 0;
    shutdown.restarting = false;
    shutdown.stop();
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
    const items = [shutdown.startButton];
    const point = new THREE.Vector3();
    const near = items.find(({ mesh }) => mesh.getWorldPosition(point).distanceTo(origin) < nearReach);
    const hit = near ? null : raycaster.intersectObjects([...this.blockers, ...items.map(({ mesh }) => mesh)], false)[0];
    const item = near || (hit && hit.distance < BUTTON_REACH && items.find(({ mesh }) => mesh === hit.object));
    if (!item) return null;
    return {
      item,
      point: hit ? hit.point : item.mesh.getWorldPosition(new THREE.Vector3()),
      press: (holder, time) => shutdown.pressStart(time),
    };
  },

  // While a puzzle is running, its buttons and keys do nothing else.
  get takesButtons() { return game.room === 'engine' && shutdown.running; },

  // A key, by its code. Says whether the puzzle used it.
  pressKey(code, time) {
    if (code === 'Enter' && game.room === 'engine' && this.isNear()) shutdown.pressStart(time);
    return this.takesButtons && this.pressLane(KEY_LANES, null, code, 'key', time);
  },

  // A button on a controller: 'trigger', 'grip', 'A', 'B', 'X' or 'Y'.
  pressController(handedness, name, time) {
    return this.takesButtons && this.pressLane(HAND_LANES, handedness === 'left' ? 0 : 1, name, 'hand', time);
  },

  pressLane(lanes, panel, name, kind, time) {
    const button = shutdown.buttons.find(({ panelIndex, index }) => (
      (panel === null || panel === panelIndex) && lanes[panelIndex][index] === name
    ));
    if (!button) return false;
    shutdown.lastKind = kind;
    shutdown.press(button, time, kind, panel === null ? name : `${panel} ${name}`);
    return true;
  },

  releaseKey(code, time) { shutdown.release(code, time); },
  releaseController(handedness, name, time) { shutdown.release(`${handedness === 'left' ? 0 : 1} ${name}`, time); },

  isNear() {
    const head = headPosition(new THREE.Vector3());
    return shutdown.panels.some(({ place }) => Math.hypot(head.x - RING_CENTER.x - place.position.x, head.z - RING_CENTER.z - place.position.z) < PUZZLE_REACH);
  },

  // ---- every frame

  update(holders, dt, active) {
    const inside = game.room === 'engine';
    if (!this.group.visible) return;
    // The way in drops shut behind you.
    this.shutter = THREE.MathUtils.clamp(this.shutter + (inside ? dt : -dt) / 0.5, 0, 1);
    this.gate.position.set(0, DOOR.height * (1.5 - this.shutter), RING.radius + 0.06);
    this.gate.visible = this.shutter > 0;

    shutdown.setPictures(renderer.xr.isPresenting);
    const time = pulse.now();
    if (inside && active) {
      pulse.volume = 0.25 + 0.75 * (this.heat.reduce((sum, heat) => sum + heat, 0) / this.heat.length);
      if (shutdown.state === 'done') pulse.volume = 0;
      pulse.update(time);
      shutdown.update(time, this.isNear());
      if (shutdown.state === 'done' && this.exit.state === 'locked') {
        setDoor(this.exit, 'ready');
        playTones([523, 659, 784, 1047], 0.3);
      }
    } else if (!['idle', 'done'].includes(shutdown.state)) {
      this.reset(); // the menu is open
    }
    shutdown.draw(time, holders, dt);
    updateDoor(this.exit, holders, dt);

    // Each finished stage cuts off some of the energy, until the crystal goes dark.
    this.heat = this.heat.map((heat, i) => THREE.MathUtils.clamp(heat + (i < shutdown.stage ? -dt : dt) / 0.8, 0, 1));
    this.crystal.update(this.heat, pulse.strength(time), dt);
    const lit = shutdown.state === 'done' ? 0.08 : 0.15 + 0.8 * pulse.strength(time);
    this.glow.material.color.setRGB(0.5, 0.2, 1).multiplyScalar(lit);
  },
};
