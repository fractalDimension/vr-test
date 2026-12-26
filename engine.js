'use strict';
/* global THREE, game, WALL, DOOR, BUTTON_REACH, COLORS, scene, raycaster, audio, laptopHolder, createDoor, setDoor,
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
  boardHeight: 1.02,                 // the middle of the buttons
  screenWidth: 1.06, screenHeight: 0.46, screenY: 1.53, screenZ: -0.3,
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
const SLOTS_PER_ROW = 8;             // beats in one row of the screen
const LOOK_AHEAD = 0.25;             // seconds of sound planned in advance, so a slow frame cannot delay a beat
const LONGEST_LAG = 0.15;            // seconds of delay that the game makes up for

// Drawn on a 100 by 100 square.
const ENGINE_SYMBOLS = [
  'M60 4L18 57H45L36 96L82 40H54Z',                                                   // bolt
  'M50 5C62 28 81 44 81 64A31 31 0 0 1 19 64C19 44 38 28 50 5Z',                      // drop
  'M50 6L88 28V72L50 94L12 72V28Z M50 33A17 17 0 1 0 50 67A17 17 0 1 0 50 33Z',       // nut
  'M50 5L62 37L96 39L69 60L79 94L50 74L21 94L31 60L4 39L38 37Z',                      // star
  'M64 6A46 46 0 1 0 94 68A38 38 0 0 1 64 6Z',                                        // moon
];
const PLAY_SYMBOL = 'M26 10L88 50L26 90Z';
const EYE_SYMBOL = 'M4 50Q50 2 96 50Q50 98 4 50Z M50 32A18 18 0 1 0 50 68A18 18 0 1 0 50 32Z';
const HAND_SYMBOL = 'M38 14A9 9 0 0 1 56 14V44L80 51Q88 54 87 63L81 96H44L20 66Q17 57 27 57L38 65Z';
const SYMBOL_TONES = [262, 330, 392, 523, 659];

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

// Two panels side by side. The screens show a sequence, which has to be played back on the beat.
// The second panel stays dark until a stage that is split between the two.
const shutdown = {
  state: 'idle',                     // then 'show', 'count', 'play', and 'missed' or 'cleared'; 'done' at the end
  stage: 0,
  stages: [],
  settings: null,
  rhythm: null,
  buttons: [],                       // of both panels
  panels: [],
  startButton: null,
  lamps: null,
  showFrom: 0,                       // beats on which the parts of this attempt start
  countFrom: 0,
  playFrom: 0,
  resumeAt: 0,                       // the beat on which the next attempt starts by itself
  plan: [],                          // sounds still to come
  judge: null,
  missedAt: 0,
  held: null,                        // what keeps a button down: a hand, or the name of a key
  lag: { mouse: 0, key: 0, hand: 0 }, // how late presses usually arrive, learned as you play
  drawn: '',

  // ---- building

  build(group) {
    // The start symbol, then the symbols of the buttons, side by side in one picture.
    const symbols = [PLAY_SYMBOL, ...ENGINE_SYMBOLS];
    this.texture = createTexture(1024, 128, (ctx) => {
      ctx.fillStyle = '#4b5a6c';
      ctx.fillRect(0, 0, 1024, 128);
      symbols.forEach((path, i) => {
        ctx.strokeStyle = '#8fa3b8';
        ctx.lineWidth = 6;
        ctx.strokeRect(i * 128 + 5, 5, 118, 118);
        drawSymbol(ctx, path, i * 128 + 26, 26, 76, '#ffffff');
      });
    });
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
      lamps.push({ color: 0xffffff, matrix: middle.clone().multiply(board.matrix).multiply(placed(0.44, 0, 0.01, 0.12, 0.12, 0.03)) });

      const screen = addPanel(screenWidth, screenHeight, 700, place);
      screen.mesh.position.set(0, screenY, screenZ - 0.005);
      // The bar that sweeps along the beats.
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.004), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      marker.position.z = screenZ;
      marker.visible = false;
      place.add(marker);
      return { place, board, screen, marker };
    });
    drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes);
    const lampShape = new THREE.CylinderGeometry(0.5, 0.5, 1, 20).rotateX(Math.PI / 2);
    this.lamps = drawCopies(group, lampShape, new THREE.MeshBasicMaterial(), lamps);
    this.startButton = this.addButton(this.panels[0], 0, -0.45, 0, 0.16);
  },

  // Buttons share one picture; only their colour changes.
  addButton(panel, cell, x, y, size) {
    const geometry = new THREE.BoxGeometry(size, size, 0.05);
    const { uv } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      // The front shows the symbol, and the other sides a plain corner of the picture.
      const front = i >= 16 && i < 20;
      if (front) uv.setXY(i, (cell + uv.getX(i)) / 8, uv.getY(i));
      else uv.setXY(i, 0.99, 0.5);
    }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: this.texture }));
    mesh.position.set(x, y, 0.025);
    panel.board.add(mesh);
    return { mesh, panel, pressed: 0, flash: 0, flashColor: new THREE.Color() };
  },

  newGame(settings, rhythm, random) {
    if (!this.settings || this.settings.buttons !== settings.buttons) {
      for (const { mesh } of this.buttons) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      this.buttons = this.panels.flatMap((panel, index) => Array.from({ length: settings.buttons }, (_, i) => {
        // Two rows, filled from the top left.
        const columns = Math.ceil(settings.buttons / 2);
        const row = Math.floor(i / columns);
        const inRow = row ? settings.buttons - columns : columns;
        const button = this.addButton(panel, i + 1, ((i % columns) - (inRow - 1) / 2) * 0.2, row ? -0.1 : 0.1, 0.18);
        return Object.assign(button, { panelIndex: index, index: i });
      }));
    }
    this.settings = settings;
    this.rhythm = rhythm;
    this.stages = createShutdownPuzzle(settings, random);
    this.stage = 0;
    this.stop();
  },

  // ---- playing

  get current() { return this.stages[Math.min(this.stage, this.stages.length - 1)]; },
  isLive(panelIndex) { return panelIndex === 0 || this.current.split; },

  stop() {
    this.state = this.stage < this.stages.length ? 'idle' : 'done';
    this.plan = [];
    this.judge = null;
    this.held = null;
  },

  // Plans a whole attempt: the sequence is shown, four beats are counted in, then it is your turn.
  start(beat) {
    const { notes, beats } = this.current;
    const { secondsPerBeat } = pulse;
    this.state = 'show';
    this.showFrom = beat;
    this.countFrom = beat + beats + 1;
    this.playFrom = this.countFrom + 4;
    this.held = null;
    this.judge = createJudge(notes, secondsPerBeat, this.rhythm.window);
    this.plan = notes.map((note) => ({
      time: pulse.timeOf(beat + note.beat), ...this.toneOf(note.panel, note.button, note.length),
    }));
    for (let i = 0; i < 4; i++) {
      this.plan.push({ time: pulse.timeOf(this.countFrom + i), from: i === 3 ? 1320 : 880, length: 0.06, volume: 0.12 });
    }
  },

  // The second panel sounds an octave lower.
  toneOf(panel, button, length = 0) {
    return {
      from: SYMBOL_TONES[button] / (panel ? 2 : 1), type: panel ? 'triangle' : 'sine', volume: panel ? 0.24 : 0.16,
      length: length ? length * pulse.secondsPerBeat : 0.25,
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
    if (this.judge && (this.state === 'play' || this.state === 'count' || this.state === 'missed')) {
      const sincePlay = time - pulse.timeOf(this.playFrom);
      this.learnLag(panelIndex, index, sincePlay, kind);
      if (this.state === 'missed') return;
      const result = this.judge.press(panelIndex, index, sincePlay - this.lag[kind]);
      if (result === 'miss') {
        this.flash(button, [4, 0.4, 0.3], 0.5);
        this.miss();
        return;
      }
      if (result === 'hit' && this.judge.holding) this.held = { source, kind, button };
    } else if (this.state !== 'idle' && this.state !== 'done') {
      return; // watch first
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

  // Follows how late the right presses are, such as with a touchpad that takes a moment to notice
  // a tap. A press that came too late counts as well, so the next attempt is judged fairly.
  learnLag(panel, index, time, kind) {
    const note = this.judge.notes[this.judge.next];
    if (!note || note.panel !== panel || note.button !== index) return;
    const late = time - this.judge.timeOf(note);
    if (late < -0.1 || late > 0.35) return;
    this.lag[kind] = THREE.MathUtils.clamp(this.lag[kind] + (late - this.lag[kind]) * 0.3, 0, LONGEST_LAG);
  },

  miss() {
    this.state = 'missed';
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
    if (!near && ['show', 'count', 'cleared'].includes(this.state)) this.stop();
    if (this.state === 'show' && beat >= this.countFrom - 0.5) this.state = 'count';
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
    const { notes, beats } = this.current;

    // The note being shown lights up its button.
    let shown = null;
    if (this.state === 'show') {
      shown = notes.findIndex((note) => {
        const at = beat - this.showFrom - note.beat;
        return at >= 0 && at < (note.length || 0.4);
      });
    }
    const aimed = holders.map(({ target }) => target && target.item);
    const paint = (button, live) => {
      button.pressed = Math.max(0, button.pressed - dt * 6);
      button.flash = Math.max(0, button.flash - dt);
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
    for (const button of this.buttons) {
      paint(button, this.isLive(button.panelIndex));
      const note = shown !== null && notes[shown];
      if (note && note.panel === button.panelIndex && note.button === button.index) button.mesh.material.color.setRGB(0.5, 3, 4);
    }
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

    // The bar is in the middle of a slot on its beat.
    const from = { show: this.showFrom, play: this.playFrom, count: this.playFrom }[this.state];
    const at = beat - from + 0.5;
    const layout = this.layOutSlots(beats);
    const row = Math.floor(at / layout.columns);
    const visible = from !== undefined && at >= 0 && at < beats;
    this.panels.forEach(({ marker }, i) => {
      marker.visible = visible && this.isLive(i);
      if (!marker.visible) return;
      const x = layout.left + (at - row * layout.columns) * layout.size;
      const y = layout.top + (row + 0.5) * layout.size;
      marker.position.x = (x / layout.width - 0.5) * CONSOLE.screenWidth;
      marker.position.y = CONSOLE.screenY + (0.5 - y / layout.height) * CONSOLE.screenHeight;
      marker.scale.y = (layout.size / layout.height) * CONSOLE.screenHeight;
    });

    // The screens are only painted again when something on them changes.
    const counted = this.state === 'count' ? Math.floor(beat - this.countFrom) + 1 : 0;
    const wanted = [this.state, this.stage, shown, counted, this.judge && this.judge.next, this.drawnGame].join();
    if (wanted === this.drawn) return;
    this.drawn = wanted;
    this.panels.forEach(({ screen }, i) => screen.draw((ctx) => this.drawScreen(ctx, i, layout, shown, counted)));
  },

  // Where the beats go on a screen, in pixels.
  layOutSlots(beats) {
    const width = CONSOLE.screenWidth * 700;
    const height = CONSOLE.screenHeight * 700;
    const rows = Math.ceil(beats / SLOTS_PER_ROW);
    const columns = Math.ceil(beats / rows);
    const size = Math.min((width - 40) / columns, (height - 92) / rows, 125);
    return { width, height, columns, size, left: (width - size * columns) / 2, top: 76 + (height - 88 - size * rows) / 2 };
  },

  drawScreen(ctx, panel, { width, columns, size, left, top }, shown, counted) {
    if (!this.isLive(panel) && this.state !== 'done') return;
    const done = this.state === 'done';
    const { notes, beats, hidden } = this.current;
    const lit = '#6fe3ff';
    const dim = '#3b4a5e';

    // Along the top: watch or play, the count in, and the stages.
    const mode = { idle: PLAY_SYMBOL, show: EYE_SYMBOL, cleared: EYE_SYMBOL }[this.state] || HAND_SYMBOL;
    if (!done) drawSymbol(ctx, mode, 24, 14, 50, this.state === 'missed' ? COLORS.red : lit);
    if (this.state === 'count') {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i < counted ? lit : dim;
        ctx.beginPath();
        ctx.arc(width / 2 + (i - 1.5) * 50, 39, 15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.stages.forEach((_, i) => {
      const x = width - 34 - (this.stages.length - 1 - i) * 42;
      ctx.lineWidth = 4;
      ctx.strokeStyle = i === this.stage ? lit : dim;
      ctx.fillStyle = i < this.stage ? COLORS.green : COLORS.background;
      ctx.beginPath();
      ctx.arc(x, 39, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    if (done) {
      drawSymbol(ctx, 'M12 52L26 38L42 54L76 18L90 32L42 82Z', width / 2 - 70, 100, 140, COLORS.green);
      return;
    }

    const centre = (beat) => [left + (beat % columns + 0.5) * size, top + (Math.floor(beat / columns) + 0.5) * size];
    ctx.fillStyle = '#18283a';
    for (let beat = 0; beat < beats; beat++) {
      const [x, y] = centre(beat);
      ctx.fillRect(x - size / 2 + 3, y - size / 2 + 3, size - 6, size - 6);
    }
    if (this.state === 'idle' || this.state === 'cleared') return;

    // A hidden sequence is only visible while it is shown, up to the beat it has reached.
    const { next } = this.judge;
    const missed = this.state === 'missed';
    const covered = hidden && this.state !== 'show';
    const taken = new Set();
    notes.forEach((note, i) => {
      const double = note.beat % 1 !== 0 || (notes[i + 1] && notes[i + 1].beat === note.beat + 0.5);
      const slot = Math.floor(note.beat);
      taken.add(slot);
      if (note.length) taken.add(slot + 1);
      const played = this.state !== 'show' && i < next;
      const wrong = missed && i === next;
      if (covered && !played && !wrong) return;
      let [x, y] = centre(slot);
      if (double) x += (note.beat % 1 ? 0.24 : -0.24) * size;
      const color = wrong ? COLORS.red : played ? COLORS.green : i === shown ? lit : '#e8eef5';
      if (note.panel !== panel) {
        // Played on the other panel, so point at it.
        ctx.strokeStyle = dim;
        ctx.lineWidth = 7;
        const way = (note.panel ? 1 : -1) * size * 0.1;
        ctx.stroke(new Path2D(`M${x - way} ${y - size * 0.16}L${x + way} ${y}L${x - way} ${y + size * 0.16}`));
        return;
      }
      const big = size * (double ? 0.42 : 0.66);
      if (note.length) {
        // A bar for as long as the button is held.
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.5;
        const [endX, endY] = centre(slot + note.length);
        if (endY === y) {
          ctx.fillRect(x, y - size * 0.09, endX - x, size * 0.18);
        } else {
          // It carries on in the next row.
          ctx.fillRect(x, y - size * 0.09, size / 2, size * 0.18);
          ctx.fillRect(endX - size / 2, endY - size * 0.09, size / 2, size * 0.18);
        }
        ctx.fillRect(endX - 5, endY - size * 0.22, 10, size * 0.44);
        ctx.globalAlpha = 1;
      }
      drawSymbol(ctx, ENGINE_SYMBOLS[note.button], x - big / 2, y - big / 2, big, color);
    });
    if (covered) return;
    ctx.fillStyle = dim;
    for (let beat = 0; beat < beats; beat++) {
      if (taken.has(beat)) continue;
      const [x, y] = centre(beat);
      ctx.beginPath();
      ctx.arc(x, y, size * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  },
};

// ---------------------------------------------------------------- the engine room

const engineRoom = {
  hint: 'Walk around the crystal · Click the buttons, or press 1 to 0 · Q and E turn · R stops the puzzle · N for a new game · Esc for menu',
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
    const items = [shutdown.startButton, ...shutdown.buttons];
    const point = new THREE.Vector3();
    const near = items.find(({ mesh }) => mesh.getWorldPosition(point).distanceTo(origin) < nearReach);
    const hit = near ? null : raycaster.intersectObjects([...this.blockers, ...items.map(({ mesh }) => mesh)], false)[0];
    const item = near || (hit && hit.distance < BUTTON_REACH && items.find(({ mesh }) => mesh === hit.object));
    if (!item) return null;
    return {
      item,
      timed: true,
      point: hit ? hit.point : item.mesh.getWorldPosition(new THREE.Vector3()),
      press: (holder, time) => this.press(item, time, holder === laptopHolder ? 'mouse' : 'hand', holder),
    };
  },

  press(item, time, kind, source) {
    shutdown.lastKind = kind;
    if (item === shutdown.startButton) shutdown.pressStart(time);
    else shutdown.press(item, time, kind, source);
  },

  // The number keys press the buttons too, because aiming a touchpad in time is hard.
  pressKey(code, time) {
    if (code === 'Enter' && this.isNear()) this.press(shutdown.startButton, time, 'key', code);
    const match = /^(?:Digit|Numpad)(\d)$/.exec(code);
    const button = match && shutdown.buttons[(Number(match[1]) + 9) % 10];
    if (button && this.isNear()) this.press(button, time, 'key', code);
  },

  release(source, time) {
    shutdown.release(source, time);
  },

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
