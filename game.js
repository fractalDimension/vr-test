'use strict';
/* global THREE, createRandom, shuffle, createMatchPuzzle, createRoutePuzzle, traceRoute,
   createScannerPuzzle, tileEdges, createWiring, LEFT, RIGHT, engineRoom */

// ---------------------------------------------------------------- settings

// What each difficulty changes. More of anything is harder.
const LEVELS = {
  easy: {
    name: 'Easy',
    // 3 to 6 pads; an exact clue names the pad outright; hidden allows spots under the shelves.
    cargo: { pads: 4, exactClues: 1, hidden: false },
    // Roughly where each column of tiles goes, in metres clockwise along the walls from the right
    // of the wall ahead. Every tile is then moved about at random.
    power: { columns: [1.3, 5.9, 9.9, 13.1, 18.9, 24.65], rows: 3 },
    scanner: { boxes: 3, chunks: 0 },               // 3 to 5 boxes; no chunks means simple six-sided crystals
    // The engine room's shared beat. window is how many seconds early or late still counts, and
    // restart is what a mistake sends you back to: the 'stage' or the whole 'puzzle'.
    rhythm: { bpm: 70, window: 0.2, restart: 'stage' },
    // Each stage lists the pieces its sequence is made of, the presses in a row to clear it, and
    // the hand that plays it: panel 0 is the left. With changes it swaps hands that many times.
    shutdown: {
      stages: [{ pieces: ['tap', 'rest'], hits: 6, panel: 1 }, { pieces: ['tap', 'rest'], hits: 9, panel: 0 }],
    },
    // Each stage is a pattern that comes round a number of times, its loops. taps are the strokes in
    // it and count the pistons that take part, 2 or 4, so that the hands mirror each other.
    pistons: { stages: [{ count: 2, taps: 2, loops: 3 }, { count: 4, taps: 4, rests: 1, loops: 2 }] },
  },
  medium: {
    name: 'Medium',
    cargo: { pads: 5, exactClues: 1, hidden: true },
    power: { columns: [1.3, 5.9, 9.1, 10.8, 12.5, 14.2, 15.9, 18.9, 24.65], rows: 3 },
    scanner: { boxes: 4, chunks: 5, sharedViews: 1 }, // sharedViews: outlines each decoy has in common
    rhythm: { bpm: 90, window: 0.15, restart: 'stage' },
    shutdown: {
      stages: [
        { pieces: ['tap', 'rest'], hits: 8, panel: 1 },
        { pieces: ['tap', 'rest', 'double'], hits: 12, panel: 0 },
        { pieces: ['tap', 'rest', 'double'], hits: 14, changes: 2 },
      ],
    },
    pistons: {
      stages: [
        { count: 2, taps: 4, rests: 1, loops: 2 },
        { count: 4, taps: 4, rests: 1, loops: 3 },
        { count: 4, taps: 6, rests: 1, doubles: 1, loops: 2 },
      ],
    },
  },
  hard: {
    name: 'Hard',
    cargo: { pads: 6, exactClues: 0, hidden: true },
    power: { columns: [1.3, 5.5, 6.6, 8.7, 9.8, 10.9, 12, 13.1, 14.2, 15.3, 16.4, 18.4, 19.5, 24.65], rows: 3 },
    scanner: { boxes: 5, chunks: 6, sharedViews: 2 },
    rhythm: { bpm: 110, window: 0.11, restart: 'puzzle' },
    shutdown: {
      stages: [
        { pieces: ['tap', 'rest', 'double'], hits: 10, panel: 1 },
        { pieces: ['tap', 'rest', 'double', 'hold'], hits: 14, panel: 0 },
        { pieces: ['tap', 'rest', 'double', 'hold'], hits: 18, changes: 4 },
      ],
    },
    pistons: {
      stages: [
        { count: 2, taps: 4, rests: 1, doubles: 1, loops: 2 },
        { count: 4, taps: 6, rests: 1, doubles: 1, loops: 2 },
        { count: 4, taps: 7, rests: 1, doubles: 2, loops: 2 },
      ],
    },
  },
};
const CRATE_SIZE = 0.32;      // metres
const EYE_HEIGHT = 1.6;       // metres, laptop mode only (the headset knows your real height)
const VR_LIFT = 0.15;         // metres added to your real height in a headset
const WALK_SPEED = 2.2;       // metres per second
const RUN_SPEED = 4;
const TURN_SPEED = 2;         // radians per second in a headset, with the stick pushed all the way
const REACH = 7;              // how far away a scanned box can be grabbed, or a pad used on a laptop
const CRATE_REACH = 2.6;      // the same for the crates and notepad you have to search for
const BUTTON_REACH = 2.6;     // the same for the button beside the door
const GRAVITY = 9.8;
const THROW_SPEED = 6;        // laptop mode; in VR it is your real hand speed
const MOUSE_SENSITIVITY = 0.0022;

const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- page

const menu = document.getElementById('menu');
const statusText = document.getElementById('status');
const playButton = document.getElementById('play');
const levelInputs = document.querySelectorAll('input[name="level"]');
const roomInputs = document.querySelectorAll('input[name="room"]');
const vrButton = document.getElementById('enter-vr');
const crosshair = document.getElementById('crosshair');
const hint = document.getElementById('hint');

function createRenderer() {
  try {
    return new THREE.WebGLRenderer({ antialias: true });
  } catch (error) {
    playButton.disabled = true;
    statusText.textContent = 'This browser could not start 3D graphics. Try an up-to-date Chrome or Edge.';
    throw error;
  }
}

const renderer = createRenderer();
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
// Sharper than the headset browser's own setting, which is made for weaker headsets. ?scale=1 goes back to it.
const viewScale = Number(new URLSearchParams(window.location.search).get('scale'));
renderer.xr.setFramebufferScaleFactor(viewScale >= 0.5 && viewScale <= 2 ? viewScale : 1.2);
renderer.xr.setFoveation(0.5);         // how much coarser it draws towards the edges of the view, from 0 to 1
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

// ---------------------------------------------------------------- cargo bay

const ROOM = { x: 4.5, z: 4, height: 3.7 };            // half width, half depth, height
const WALL = 2;                                         // thick, so nothing gets pushed out through a wall
const DOOR = { x: 2.4, width: 1.6, height: 2.2 };       // in the wall ahead, at z = -ROOM.z
const RACK = { x: -1.7, z: -ROOM.z + 0.4, height: 0.85, depth: 0.7, spacing: 0.6 };
const SPACE_WINDOW = { y: 2.05, z: -1.15, width: 3, height: 1.3 }; // the window, in the wall on the left

const COLORS = {
  background: '#0d1826', text: '#e8eef5', quiet: '#8fa3b8', amber: '#ffb454', green: '#4dff88', red: '#ff5a4d',
};

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05080f);
scene.add(new THREE.HemisphereLight(0xe4efff, 0x5a6472, 2.3));
const lamp = new THREE.DirectionalLight(0xffffff, 1.3);
lamp.position.set(2, 6, 4);
scene.add(lamp);
const cargoBay = new THREE.Group(); // everything in the first room, hidden once you have left it
scene.add(cargoBay);

const material = (color) => new THREE.MeshLambertMaterial({ color });

// The room is made of plain boxes, all drawn in one go to stay cheap on the headset.
// Solid boxes are things you can put objects on and cannot walk through.
const boxes = [];
const containers = []; // in the corners; drawn separately because they have a texture
const walls = [];      // the two walls with an opening in them
const solids = [];
const createBox = (color, x, y, z, width, height, depth) => ({
  color, position: new THREE.Vector3(x, y, z), half: new THREE.Vector3(width, height, depth).divideScalar(2),
});
function addBox(color, x, y, z, width, height, depth, solid = true) {
  const box = createBox(color, x, y, z, width, height, depth);
  boxes.push(box);
  if (solid) solids.push(box);
}
function addContainer(...values) {
  const box = createBox(...values);
  containers.push(box);
}

// A wall made in one piece, so there are no joints to see around the opening.
// It faces +z, with its front at z = 0. The opening is measured from the middle of the floor.
function addWallWithOpening(color, width, thickness, left, right, bottom, top) {
  const rectangle = (path, x1, y1, x2, y2) => path.moveTo(x1, y1).lineTo(x2, y1).lineTo(x2, y2).lineTo(x1, y2).closePath();
  const shape = rectangle(new THREE.Shape(), -width / 2, -0.2, width / 2, ROOM.height);
  shape.holes.push(rectangle(new THREE.Path(), left, bottom, right, top));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  const mesh = new THREE.Mesh(geometry.translate(0, 0, -thickness), material(color));
  cargoBay.add(mesh);
  walls.push(mesh);
  return mesh;
}

function buildRoom() {
  const { x, z, height } = ROOM;
  const wall = 0x8796a8;
  const trim = 0x74839a;       // close to the walls, so nothing in the room looks like a power cable
  const frame = 0x4c5b70;
  const middle = height / 2;
  const outerX = x + WALL / 2;
  const outerZ = z + WALL / 2;
  const doorLeft = DOOR.x - DOOR.width / 2;
  const doorRight = DOOR.x + DOOR.width / 2;

  addBox(0x5c6878, 0, -0.1, -WALL / 2, x * 2, 0.2, z * 2 + WALL, false);           // floor
  addBox(0x65748a, 0, height + 0.5, -WALL / 2, x * 2, 1, z * 2 + WALL);           // ceiling
  // The wall on the left looks thin, so the window is not a tunnel, but blocks as one thick wall.
  solids.push(createBox(wall, -outerX, middle, 0, WALL, height, z * 2));
  {
    const bottom = SPACE_WINDOW.y - SPACE_WINDOW.height / 2;
    const top = SPACE_WINDOW.y + SPACE_WINDOW.height / 2;
    const far = SPACE_WINDOW.z - SPACE_WINDOW.width / 2;
    const near = SPACE_WINDOW.z + SPACE_WINDOW.width / 2;
    const mesh = addWallWithOpening(wall, z * 2, 0.25, -near, -far, bottom, top);
    mesh.position.set(-x, 0, 0);
    mesh.rotation.y = Math.PI / 2;
    // Frame, and one bar across the glass.
    for (const edge of [bottom, top]) addBox(frame, -x, edge, SPACE_WINDOW.z, 0.12, 0.1, SPACE_WINDOW.width + 0.1, false);
    for (const edge of [far, near]) addBox(frame, -x, SPACE_WINDOW.y, edge, 0.12, SPACE_WINDOW.height, 0.1, false);
    addBox(frame, -x - 0.15, SPACE_WINDOW.y, SPACE_WINDOW.z + 0.5, 0.06, SPACE_WINDOW.height, 0.06, false);
  }
  addBox(wall, outerX, middle, 0, WALL, height, z * 2);
  addBox(wall, 0, middle, outerZ, x * 2, height, WALL);
  // The wall ahead, with the doorway and a short passage behind it.
  addWallWithOpening(wall, x * 2, WALL, doorLeft, doorRight, -0.1, DOOR.height).position.z = -z;
  solids.push(
    createBox(wall, (-x + doorLeft) / 2, middle, -outerZ, x + doorLeft, height, WALL),
    createBox(wall, (x + doorRight) / 2, middle, -outerZ, x - doorRight, height, WALL),
    createBox(wall, DOOR.x, (DOOR.height + height) / 2, -outerZ, DOOR.width, height - DOOR.height, WALL),
  );

  // Skirting, ribs and ceiling lights.
  for (const side of [-1, 1]) {
    addBox(trim, side * (x - 0.03), 0.15, 0, 0.06, 0.3, z * 2, false);
    for (const at of [-3.2, 0.9, 3.2]) addBox(trim, side * (x - 0.08), middle, at, 0.16, height, 0.22, false);
    addBox(new THREE.Color(14, 14, 14), side * 1.8, height - 0.03, 0, 0.35, 0.06, 5.5, false);
  }
  addBox(trim, (-x + doorLeft - 0.18) / 2, 0.15, -z + 0.03, x + doorLeft - 0.18, 0.3, 0.06, false);
  // Door frame.
  for (const side of [-1, 1]) {
    addBox(0xd5deea, DOOR.x + side * (DOOR.width / 2 + 0.09), DOOR.height / 2, -z + 0.05, 0.18, DOOR.height, 0.1, false);
  }
  addBox(0xd5deea, DOOR.x, DOOR.height + 0.09, -z + 0.05, DOOR.width + 0.36, 0.18, 0.1, false);

  // Big containers in the corners.
  addContainer(0x62b4bd, -3.6, 0.6, 3.1, 1.6, 1.2, 1.4);
  addContainer(0xe08a5c, -3.7, 1.65, 3.2, 1.2, 0.9, 1.1);
  addContainer(0xe08a5c, 3.6, 0.65, 3, 1.5, 1.3, 1.6);
  addContainer(0x8c9fe0, 3.8, 0.45, 1.5, 1, 0.9, 1);
}
buildRoom();

function drawBoxes(list, boxMaterial, parent = cargoBay) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), boxMaterial, list.length);
  list.forEach(({ color, position, half }, i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(half.x * 2, half.y * 2, half.z * 2).setPosition(position));
    mesh.setColorAt(i, new THREE.Color(color));
  });
  parent.add(mesh);
  return mesh;
}

function createTexture(width, height, paint) {
  const picture = document.createElement('canvas');
  picture.width = width;
  picture.height = height;
  paint(picture.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(picture);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// Ribbed, scuffed metal in greys, which each container tints with its own colour.
const containerTexture = createTexture(512, 512, (ctx, w, h) => {
  const random = createRandom(3);
  ctx.fillStyle = '#d0d0d0';
  ctx.fillRect(0, 0, w, h);
  // Upright ribs: a light edge, a flat face, then a dark groove.
  for (let x = 40; x < w - 40; x += 54) {
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(x, 40, 6, h - 80);
    ctx.fillStyle = '#8c8c8c';
    ctx.fillRect(x + 32, 40, 16, h - 80);
    ctx.fillStyle = '#6a6a6a';
    ctx.fillRect(x + 32, 40, 5, h - 80);
  }
  // Scratches and grime.
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = random() < 0.5 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(random() * w, random() * h, 6 + random() * 46, 2 + random() * 3);
  }
  const grime = ctx.createLinearGradient(0, h * 0.55, 0, h);
  grime.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grime.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
  ctx.fillStyle = grime;
  ctx.fillRect(0, 0, w, h);
  // Frame, corner plates and bolts.
  ctx.strokeStyle = '#a4a4a4';
  ctx.lineWidth = 40;
  ctx.strokeRect(20, 20, w - 40, h - 40);
  ctx.strokeStyle = '#5c5c5c';
  ctx.lineWidth = 5;
  ctx.strokeRect(40, 40, w - 80, h - 80);
  ctx.strokeRect(3, 3, w - 6, h - 6);
  for (const x of [0, w - 76]) {
    for (const y of [0, h - 76]) {
      ctx.fillStyle = '#bdbdbd';
      ctx.fillRect(x, y, 76, 76);
      ctx.strokeRect(x + 3, y + 3, 70, 70);
      ctx.fillStyle = '#4a4a4a';
      ctx.beginPath();
      ctx.arc(x + 38, y + 38, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  }
});

const boxMesh = drawBoxes(boxes, new THREE.MeshLambertMaterial());
const containerMesh = drawBoxes(containers, new THREE.MeshLambertMaterial({ map: containerTexture }));

// Floor panel lines.
{
  const points = [];
  for (let x = -4; x <= 4; x++) points.push(x, 0, -ROOM.z, x, 0, ROOM.z);
  for (let z = -3; z <= 3; z++) points.push(-ROOM.x, 0, z, ROOM.x, 0, z);
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x475262 }));
  lines.position.y = 0.004;
  cargoBay.add(lines);
}

// ---------------------------------------------------------------- outside the window

// Real objects, far enough away that the view through the window shifts correctly as you move.
// They ignore the lights, and need only one draw call each.
{
  const random = createRandom(7);
  const points = [];
  const colors = [];
  for (let i = 0; i < 1200; i++) {
    // Only on the window's side of the station.
    const direction = new THREE.Vector3(-random(), random() * 2 - 1, random() * 2 - 1);
    if (direction.lengthSq() > 1 || direction.lengthSq() < 0.01) continue;
    direction.setLength(90);
    points.push(...direction.toArray());
    const brightness = 0.25 + random() ** 2 * 0.75;
    colors.push(brightness, brightness, brightness * (0.85 + random() * 0.15));
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  cargoBay.add(new THREE.Points(geometry, new THREE.PointsMaterial({ size: 2.5, sizeAttenuation: false, vertexColors: true })));

  // The day and night sides are painted on, so the planet costs nothing to light.
  const surface = createTexture(1024, 512, (ctx, w, h) => {
    ctx.fillStyle = '#2f7fb5';
    ctx.fillRect(0, 0, w, h);
    const blob = (color, x, y, width, height) => {
      ctx.fillStyle = color;
      // Drawn again on either side, so nothing is cut where the picture's ends meet.
      for (const shift of [-w, 0, w]) {
        ctx.beginPath();
        ctx.ellipse(x + shift, y, width, height, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    for (let i = 0; i < 16; i++) {
      const x = random() * w;
      const y = h * (0.2 + random() * 0.6);
      const color = random() < 0.6 ? '#5f9a5a' : '#b59a62';
      for (let j = 0; j < 14; j++) blob(color, x + (random() - 0.5) * 130, y + (random() - 0.5) * 80, 8 + random() * 28, 6 + random() * 18);
    }
    for (let i = 0; i < 150; i++) {
      blob('rgba(255, 255, 255, 0.28)', random() * w, h * (0.08 + random() * 0.84), 20 + random() * 60, 2 + random() * 6);
    }
    ctx.fillStyle = '#eef6fa';
    ctx.fillRect(0, 0, w, h * 0.07);
    ctx.fillRect(0, h * 0.93, w, h * 0.07);
    const night = ctx.createLinearGradient(0, 0, w, 0);
    night.addColorStop(0, 'rgba(2, 5, 14, 0.96)');
    night.addColorStop(0.18, 'rgba(2, 5, 14, 0.85)');
    night.addColorStop(0.4, 'rgba(2, 5, 14, 0)');
    night.addColorStop(0.7, 'rgba(2, 5, 14, 0)');
    night.addColorStop(0.9, 'rgba(2, 5, 14, 0.85)');
    night.addColorStop(1, 'rgba(2, 5, 14, 0.96)');
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, w, h);
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(12, 48, 32), new THREE.MeshBasicMaterial({ map: surface }));
  planet.position.set(-54, -1, -25);
  planet.rotation.set(0.25, -1.75, 0.3);
  cargoBay.add(planet);
}

// ---------------------------------------------------------------- signs and screens

// A flat picture in the scene. Call draw() with a function that paints it.
function addPanel(width, height, pixelsPerMetre, parent = cargoBay) {
  const picture = document.createElement('canvas');
  picture.width = Math.round(width * pixelsPerMetre);
  picture.height = Math.round(height * pixelsPerMetre);
  const ctx = picture.getContext('2d');
  const texture = new THREE.CanvasTexture(picture);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }));
  parent.add(mesh);
  const draw = (paint) => {
    ctx.fillStyle = COLORS.background;
    ctx.fillRect(0, 0, picture.width, picture.height);
    paint(ctx, picture.width, picture.height);
    texture.needsUpdate = true;
  };
  return { mesh, draw };
}

const font = (size, weight = 400) => `${weight} ${size}px system-ui, "Segoe UI", Roboto, sans-serif`;

// Main screen above the rack.
const screen = addPanel(3.2, 1.8, 320);
screen.mesh.position.set(RACK.x, 2.4, -ROOM.z + 0.05);

// VR controls, because the web page is not visible inside the headset.
const helpSign = addPanel(2.2, 1.3, 320);
helpSign.mesh.position.set(ROOM.x - 0.05, 2.05, -1.1);
helpSign.mesh.rotation.y = -Math.PI / 2;

function drawHelpSign(lines) {
  helpSign.draw((ctx) => {
    ctx.fillStyle = COLORS.amber;
    ctx.font = font(42, 600);
    ctx.fillText('Headset controls', 36, 66);
    ctx.fillStyle = COLORS.text;
    ctx.font = font(32);
    [
      ...lines,
      'Left stick: move',
      'Right stick: turn',
      'A: put everything back',
      'Hold B or Y: new puzzle',
    ].forEach((line, i) => ctx.fillText(line, 36, 118 + i * 46));
    // Pushing a stick in pauses the game.
    ctx.fillStyle = '#4d6078';
    ctx.fillRect(532, 8, 156, 80);
    drawControllerIcon(ctx, 'stick', 1, 540, 12, 72);
    drawSymbol(ctx, PAUSE_SYMBOL, 620, 20, 56, COLORS.text);
  });
}

// ---------------------------------------------------------------- doors

// A soft round glow, to be tinted by whatever uses it.
function createGlowTexture() {
  return createTexture(64, 64, (ctx) => {
    const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  });
}

// A sliding door with a light above it and a button beside it, in a wall that faces the player's
// start. All doors are the same size and at the same x; wallZ is the front of the wall,
// and the button may stand out from it.
function createDoor(parent, wallZ, buttonOut = 0) {
  const door = {
    state: 'locked', // then 'ready' once the puzzle is solved, and 'open' once the button is pressed
    dead: false, // without power
    time: 0,
    slide: 0, // 0 is shut, 1 is fully open
    // While shut, the whole passage counts as solid.
    solid: {
      position: new THREE.Vector3(DOOR.x, DOOR.height / 2, wallZ - WALL / 2),
      half: new THREE.Vector3(DOOR.width / 2, DOOR.height / 2, WALL / 2),
    },
    light: new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 12), new THREE.MeshBasicMaterial()),
    mesh: new THREE.Mesh(new THREE.BoxGeometry(DOOR.width, DOOR.height, 0.1), material(0xa9b8cc)),
    stripe: new THREE.Mesh(new THREE.BoxGeometry(DOOR.width, 0.12, 0.11), material(0x8c9db3)),
  };
  door.mesh.add(door.stripe);
  // Light strips set into the door frame.
  const side = DOOR.width / 2 + 0.09;
  door.strips = drawBoxes([
    createBox(0xffffff, DOOR.x - side, DOOR.height / 2 + 0.05, wallZ + 0.1, 0.05, DOOR.height - 0.1, 0.02),
    createBox(0xffffff, DOOR.x + side, DOOR.height / 2 + 0.05, wallZ + 0.1, 0.05, DOOR.height - 0.1, 0.02),
    createBox(0xffffff, DOOR.x, DOOR.height + 0.09, wallZ + 0.1, DOOR.width + 0.23, 0.05, 0.02),
  ], new THREE.MeshBasicMaterial(), parent);
  door.mesh.position.set(DOOR.x, DOOR.height / 2, wallZ - 0.08);
  door.light.position.set(DOOR.x, DOOR.height + 0.5, wallZ + 0.1);

  door.glow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({
    map: createGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  door.glow.position.copy(door.light.position);
  parent.add(door.mesh, door.light, door.glow);

  const position = new THREE.Vector3(DOOR.x - DOOR.width / 2 - 0.4, 1.35, wallZ + buttonOut + 0.12);
  const { x, y, z } = position;
  door.button = {
    position,
    pressed: 0,                      // 1 when just pushed in, then back to 0
    refused: 0,                      // seconds left of the red flash
    plate: drawBoxes([
      createBox(0x4a586c, x, y, z - 0.09, 0.26, 0.26, 0.06),
      createBox(0x222d3d, x, y, z - 0.055, 0.2, 0.2, 0.02),
    ], new THREE.MeshLambertMaterial(), parent),
    cap: new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.07, 20).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial()),
    glow: new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), door.glow.material.clone()),
  };
  door.button.cap.position.copy(position);
  door.button.glow.position.set(x, y, z + 0.04);
  parent.add(door.button.cap, door.button.glow);
  return door;
}

const cargoDoor = createDoor(cargoBay, -ROOM.z); // leads to the engine room

function pressDoorButton(door) {
  door.button.pressed = 1;
  if (door.state === 'ready') {
    setDoor(door, 'open');
    if (door === cargoDoor) drawScreen();
    playTones([392, 587, 784], 0.25);
  } else if (door.state === 'locked') {
    door.button.refused = door.dead ? 0 : 0.6;
    playTones(door.dead ? [110] : [180, 140], 0.2, door.dead ? 'triangle' : 'sawtooth');
  }
}

// The button, if the raycaster points at it or a hand is close to it, and nothing is in the way.
function findDoorButton(door, blockers, origin, nearReach) {
  if (door.state === 'open') return null;
  const target = { button: true, door, point: door.button.position, press: () => pressDoorButton(door) };
  if (origin.distanceTo(door.button.position) < nearReach) return target;
  const hit = raycaster.intersectObjects([...blockers, door.button.plate, door.button.cap], false)[0];
  return hit && hit.distance < BUTTON_REACH && (hit.object === door.button.plate || hit.object === door.button.cap) ? target : null;
}

function setDoor(door, state, dead = false) {
  door.state = state;
  const listed = solids.indexOf(door.solid);
  if (state === 'open' && listed >= 0) solids.splice(listed, 1);
  if (state !== 'open' && listed < 0) solids.push(door.solid);
  door.dead = dead;
  let color = state === 'locked' ? COLORS.red : COLORS.green;
  if (door.dead) color = '#2a3340';
  door.light.material.color.set(color);
  door.strips.material.color.set(color);
  door.glow.material.color.set(color);
  door.glow.visible = !door.dead;
  door.mesh.material.color.set(door.dead ? 0x4d596a : 0xa9b8cc);
  door.stripe.material.color.set(door.dead ? 0x3b4655 : 0x8c9db3);
}

function updateDoor(door, holders, dt) {
  door.time += dt;
  // Without power the lights are out, but stutter now and then.
  if (door.dead) {
    const stutter = Math.sin(door.time * 1.7) > 0.75 && Math.sin(door.time * 47) > 0;
    door.strips.material.color.set(stutter ? 0x66768c : 0x2a3340);
  }

  // The button pulses green while it is waiting to be pressed.
  door.button.pressed = Math.max(0, door.button.pressed - dt * 4);
  door.button.refused = Math.max(0, door.button.refused - dt);
  door.button.cap.position.z = door.button.position.z - door.button.pressed * 0.04;
  const ready = door.state === 'ready';
  const aimed = holders.some(({ target }) => target && target.button && target.door === door);
  let color = 0x7d2d2b;
  if (door.dead) color = 0x39465a;
  if (door.button.refused) color = COLORS.red;
  if (door.state !== 'locked') color = COLORS.green;
  const strength = 0.75 + 0.25 * Math.sin(door.time * 6);
  door.button.cap.material.color.set(color);
  if (ready) door.button.cap.material.color.multiplyScalar(strength);
  if (aimed) door.button.cap.material.color.lerp(new THREE.Color(0xffffff), 0.45);
  door.button.glow.visible = ready || door.button.refused > 0;
  door.button.glow.material.color.set(color).multiplyScalar(strength);

  door.slide = THREE.MathUtils.clamp(door.slide + (door.state === 'open' ? dt : -dt) / 1.2, 0, 1);
  // It slides sideways into the wall.
  door.mesh.position.x = DOOR.x + THREE.MathUtils.smoothstep(door.slide, 0, 1) * DOOR.width * 0.98;
}

// ---------------------------------------------------------------- sound

let audio = null;

// Browsers only allow sound after a click, so this runs from the start buttons.
function startAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!audio && AudioContext) audio = new AudioContext();
  if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
}

function playTones(frequencies, length, type = 'sine') {
  if (!audio) return;
  frequencies.forEach((frequency, i) => {
    const start = audio.currentTime + i * length * 0.7;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = type;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.12, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + length);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + length);
  });
}

// ---------------------------------------------------------------- things you can pick up

// The objects of the puzzle being played.
const objects = [];
const shadowGeometry = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

function createObject(group, mesh, size) {
  const shadow = new THREE.Mesh(shadowGeometry, new THREE.MeshBasicMaterial({
    color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false,
  }));
  group.add(mesh, shadow);
  return {
    mesh, shadow, size,
    position: mesh.position,
    half: new THREE.Vector3(),       // half the size of its upright bounding box
    velocity: new THREE.Vector3(),
    spin: new THREE.Vector3(),
    home: new THREE.Vector3(),
    holder: null,                    // the hand carrying it
    pad: null,                       // the pad it sits on
  };
}

function letGoOf(object) {
  if (object.holder) object.holder.held = null;
  object.holder = null;
}

function sendHome(object) {
  object.position.copy(object.home);
  object.mesh.quaternion.identity();
  object.velocity.set(0, 0, 0);
  object.spin.set(0, 0, 0);
}

// A place that an object settles into when it is let go there. x, y and z are the middle of its top.
function createPad(group, index, x, y, z, width, depth, objectSize) {
  const plate = new THREE.Mesh(new THREE.BoxGeometry(objectSize + 0.14, 0.02, objectSize + 0.14), new THREE.MeshBasicMaterial());
  plate.position.set(x, y + 0.01, z);
  group.add(plate);
  return {
    index, plate, width, depth,
    position: new THREE.Vector3(x, y + 0.02 + objectSize / 2, z),
    // The area that counts as pointing at this pad, including the label below it.
    area: new THREE.Box3(
      new THREE.Vector3(x - width / 2, y - 0.35, z - depth / 2),
      new THREE.Vector3(x + width / 2, y + 0.5, z + depth / 2),
    ),
    object: null,
  };
}

function clearPad(object) {
  if (object.pad) object.pad.object = null;
  object.pad = null;
}

function placeOnPad(object, pad) {
  object.pad = pad;
  pad.object = object;
  object.position.copy(pad.position);
  object.mesh.quaternion.identity();
  object.velocity.set(0, 0, 0);
  object.spin.set(0, 0, 0);
  playTones([330], 0.12, 'triangle');
  game.type.check();
}

function findNearbyPad(position) {
  return game.type.pads.find((pad) => !pad.object
    && Math.abs(position.x - pad.position.x) < pad.width / 2
    && Math.abs(position.y - pad.position.y) < 0.35
    && Math.abs(position.z - pad.position.z) < pad.depth / 2) || null;
}

function putEverythingBack(list) {
  for (const object of list) {
    letGoOf(object);
    clearPad(object);
    sendHome(object);
  }
}

// Frees everything in a group, before it is built again for another difficulty.
function emptyGroup(group) {
  group.traverse((item) => {
    if (item.geometry) item.geometry.dispose();
    if (item.material) {
      if (item.material.map) item.material.map.dispose();
      item.material.dispose();
    }
    if (item.isInstancedMesh) item.dispose();
  });
  group.clear();
}

// ---------------------------------------------------------------- cargo clue puzzle

// What can be in a crate. Symbols are drawn on a 100 by 100 square, as filled shapes or as lines.
const CARGO = [
  { // oxygen: a gas cylinder
    color: '#7fc4ff',
    shape: 'M28 44Q28 25 50 25Q72 25 72 44V88Q72 96 64 96H36Q28 96 28 88Z M28 52V62H72V52Z M45 14H55V22H45Z M34 5H66V14H34Z',
  },
  { // food: an apple
    color: '#ffc24d',
    shape: 'M50 34C40 24 14 26 14 54C14 78 34 96 44 93Q50 90 56 93C66 96 86 78 86 54C86 26 60 24 50 34Z M51 27C51 13 61 5 74 6C74 19 66 27 51 27Z',
  },
  { // tools: a spanner
    color: '#ff8a70',
    shape: 'M38 4V28L50 36L62 28V4C76 10 81 28 74 41C71 47 64 52 61 54V88A11 11 0 0 1 39 88V54C36 52 29 47 26 41C19 28 24 10 38 4Z',
    tilt: Math.PI / 4,
  },
  { // seeds: a sprout
    color: '#8fdc7a',
    shape: 'M46 84V62C22 62 8 48 8 26C32 26 46 38 50 52C54 30 68 14 92 12C92 36 78 52 54 54V84Z M22 95Q50 76 78 95Z',
  },
  { // medicine: a cross
    color: '#f2f2f2',
    shape: 'M37 12H63V37H88V63H63V88H37V63H12V37H37Z',
  },
  { // fabric: a shirt
    color: '#d6a3ff',
    shape: 'M34 12Q50 30 66 12L94 30L83 53L71 47V90H29V47L17 53L6 30Z',
  },
  { // coolant: a snowflake
    color: '#5fe0d0',
    lines: [0, 60, 120, 180, 240, 300].map((degrees) => {
      const point = (distance, turn) => {
        const angle = (degrees + turn) * Math.PI / 180;
        return `${50 + distance * Math.sin(angle)} ${50 - distance * Math.cos(angle)}`;
      };
      return `M50 50L${point(44, 0)} M${point(38, 25)}L${point(24, 0)}L${point(38, -25)}`;
    }).join(''),
  },
  { // mail: an envelope
    color: '#ffa3cf',
    lines: 'M10 22H90V80H10Z M10 24L50 56L90 24',
  },
];

// Draws a crate with the symbol of what is in it.
function drawCrate(ctx, { color, shape, lines, tilt = 0 }, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 100, 100);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 94, 94);
  ctx.translate(50, 50);
  ctx.rotate(tilt);
  ctx.scale(0.76, 0.76);
  ctx.translate(-50, -50);
  ctx.fillStyle = '#16202e';
  ctx.strokeStyle = '#16202e';
  ctx.lineWidth = 9;
  if (shape) ctx.fill(new Path2D(shape), 'evenodd');
  if (lines) ctx.stroke(new Path2D(lines));
  ctx.restore();
}

// ---- picture rules: green marks what is allowed, and a red cross what is not

const RULE = { width: 452, height: 150, crate: 84, slot: 42 };
const PAPER = {
  page: '#f3ecd9', rule: '#e4dac0', broken: '#f0a79c', ink: '#22304a', slot: '#c9bea1', green: '#1fa454', red: '#d8342a',
};

function drawCross(ctx, x, y, size) {
  ctx.lineCap = 'round';
  for (const [color, width] of [[PAPER.page, 15], [PAPER.red, 8]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x - size, y - size);
    ctx.lineTo(x + size, y + size);
    ctx.moveTo(x + size, y - size);
    ctx.lineTo(x - size, y + size);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

function drawRule(ctx, { kind, items, pads }, cargo, count, x, y) {
  const middle = y + RULE.height / 2;
  const [a, b] = items.map((item) => cargo[item]);
  const left = x + 20;
  if (!b) {
    // One crate, and the rack with the pads it is about.
    const { crate, slot } = RULE;
    const allowed = kind !== 'not';
    drawCrate(ctx, a, left, middle - crate / 2, crate);
    ctx.strokeStyle = PAPER.ink;
    ctx.lineWidth = 5;
    ctx.stroke(new Path2D(`M${left + crate + 12} ${middle}h26m-11 -11l11 11l-11 11`));
    ctx.font = font(28, 700);
    ctx.textAlign = 'center';
    for (let pad = 0; pad < count; pad++) {
      const slotX = left + crate + 52 + pad * (slot + 5);
      const named = pads.includes(pad);
      ctx.fillStyle = named && allowed ? PAPER.green : PAPER.slot;
      ctx.fillRect(slotX, middle - slot / 2, slot, slot);
      ctx.fillStyle = named && allowed ? PAPER.page : PAPER.ink;
      ctx.fillText(pad + 1, slotX + slot / 2, middle + 2);
      if (named && !allowed) drawCross(ctx, slotX + slot / 2, middle, slot / 2 - 2);
    }
    ctx.textAlign = 'left';
    return;
  }

  const { crate } = RULE;
  ctx.lineWidth = 5;
  if (kind === 'left') {
    // The first crate, a long arrow to the right, then the second crate.
    const length = 170;
    drawCrate(ctx, a, left, middle - crate / 2, crate);
    drawCrate(ctx, b, left + crate + length, middle - crate / 2, crate);
    ctx.strokeStyle = PAPER.ink;
    ctx.stroke(new Path2D(`M${left + crate + 16} ${middle}h${length - 34}m-15 -15l15 15l-15 15`));
    return;
  }

  const drawPair = (first, second, pairX, top, color) => {
    drawCrate(ctx, first, pairX, top, crate);
    drawCrate(ctx, second, pairX + crate, top, crate);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.strokeRect(pairX - 5, top - 5, 2 * crate + 10, crate + 10);
  };
  if (kind === 'apart') {
    // Both ways round, each crossed out.
    [[a, b], [b, a]].forEach(([first, second], i) => {
      const pairX = left + i * (2 * crate + 44);
      drawPair(first, second, pairX, middle - crate / 2, PAPER.red);
      drawCross(ctx, pairX + crate, middle, 16);
    });
    return;
  }

  // Side by side, with an arrow above to say that they can swap places.
  drawPair(a, b, left, middle - 34, PAPER.green);
  ctx.strokeStyle = PAPER.ink;
  ctx.stroke(new Path2D(`M${left + 34} ${middle - 55}h${2 * crate - 68}m-9 -9l9 9l-9 9M${left + 43} ${middle - 64}l-9 9l9 9`));
}

// ---- where things can lie

// Benches and shelves along the walls, and containers in the middle that hide what is behind them.
const SHELVES = [
  createBox(0x6d7c90, -4.16, 0.75, -1.2, 0.6, 0.06, 2.6),
  createBox(0x56657a, -4.16, 0.36, -2.47, 0.6, 0.72, 0.06),
  createBox(0x56657a, -4.16, 0.36, 0.07, 0.6, 0.72, 0.06),
  createBox(0x6d7c90, 4.16, 0.45, -1.1, 0.6, 0.06, 2.2),
  createBox(0x6d7c90, 4.16, 0.93, -1.1, 0.6, 0.06, 2.2),
  createBox(0x56657a, 4.16, 0.45, -2.17, 0.6, 0.9, 0.06),
  createBox(0x56657a, 4.16, 0.45, -0.03, 0.6, 0.9, 0.06),
];
const STACK = [
  createBox(0x62b4bd, 0.2, 0.55, 1, 1.6, 1.1, 1.2),
  createBox(0xe08a5c, -0.1, 1.45, 1, 0.9, 0.7, 1),
  createBox(0x8c9fe0, -1.3, 0.4, 1.3, 0.9, 0.8, 0.9),
];

// Every spot a crate can be in: x, height of the surface, z. The notepad needs one where it can
// be seen from above, and turns to be the right way up for someone facing the given way.
const SPOTS = [
  { at: [0.72, 1.1, 1], turn: 0 },
  { at: [-1.3, 0.8, 1.3], turn: 0 },
  { at: [0.3, 0, 2.05], turn: Math.PI },
  { at: [-2.4, 0, 3.6], turn: Math.PI },
  { at: [2.45, 0, 3.6], turn: Math.PI },
  { at: [3.4, 1.3, 2.7] },
  { at: [3.8, 0.9, 1.5], turn: -Math.PI / 2 },
  { at: [3.95, 0, -3.6], turn: 0 },
  { at: [-4.05, 0, -3.6], turn: 0 },
  { at: [-4.1, 0.78, -2], turn: Math.PI / 2 },
  { at: [-4.1, 0.78, -0.5], turn: Math.PI / 2 },
  { at: [-4.1, 0, 1.6], turn: Math.PI / 2 },
  { at: [4.1, 0.96, -1.6], turn: -Math.PI / 2 },
  { at: [4.1, 0.96, -0.5], turn: -Math.PI / 2 },
  { at: [-4.1, 0, -1.3], hidden: true },
  { at: [4.1, 0, -0.7], hidden: true },
  { at: [4.1, 0.48, -1.6], hidden: true },
];

// ---- the notepad with the rules

const NOTEPAD = {
  width: 0.4, height: 0.256, thickness: 0.02,
  raiseTime: 0.35,                   // seconds from your side to your face
  vrDistance: 0.42,                  // metres from your eyes when raised in a headset
  vrScale: 1.6,                      // and how much it grows on the way, to fill the view
};

// Lies around until it is found, then stays at the player's side. Holding a button brings it up
// to their face.
function createNotepad(group) {
  const { width, height, thickness } = NOTEPAD;
  const mesh = new THREE.Group();
  const cover = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, height + 0.02, thickness), material(0x8a4b3c));
  const page = addPanel(width, height, 2560);
  page.mesh.position.z = thickness / 2 + 0.001;
  // Once carried, it is drawn over everything else, so that it never sinks into a wall.
  // Counting as see-through puts it after the glow of the door.
  cover.material.transparent = page.mesh.material.transparent = true;
  cover.renderOrder = 10;
  page.mesh.renderOrder = 11;
  mesh.add(cover, page.mesh);
  group.add(mesh);

  const start = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };
  const side = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };
  const face = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };
  const scale = new THREE.Vector3();
  const ease = (t) => t * t * (3 - 2 * t);
  let picked = 0;                    // 0 where it was found, 1 once it is with the player
  let bodyTurn = 0;                  // which way the player's body faces, in a headset

  const headTurn = () => {
    const ahead = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
    return Math.atan2(-ahead.x, -ahead.z);
  };

  const notepad = {
    mesh, cover,
    draw: page.draw,
    found: false,
    raised: 0,                       // 0 at the player's side, 1 in front of their face

    putDown({ at: [x, y, z], turn }) {
      notepad.found = false;
      notepad.raised = 0;
      picked = 0;
      mesh.position.set(x, y + thickness / 2, z);
      mesh.rotation.set(-Math.PI / 2, turn, 0, 'YXZ');
      mesh.scale.setScalar(1);
      for (const part of [cover, page.mesh]) part.material.depthTest = true;
    },

    pickUp() {
      notepad.found = true;
      start.position.copy(mesh.position);
      start.rotation.copy(mesh.quaternion);
      bodyTurn = headTurn();
      playTones([520, 700], 0.12, 'triangle');
      drawScreen();
    },

    update(reading, aimed, dt) {
      cover.material.emissive.setHex(aimed ? 0x777777 : 0x000000);
      page.mesh.material.color.setScalar(notepad.found || aimed ? 1 : 0.8);
      if (!notepad.found) return;
      picked = Math.min(1, picked + dt / NOTEPAD.raiseTime);
      notepad.raised = THREE.MathUtils.clamp(notepad.raised + (reading ? dt : -dt) / NOTEPAD.raiseTime, 0, 1);

      const inVr = renderer.xr.isPresenting;
      for (const part of [cover, page.mesh]) part.material.depthTest = inVr || picked < 1;
      let distance = NOTEPAD.vrDistance;
      if (inVr) {
        // At the hip, following the body rather than every glance.
        const turn = headTurn() - bodyTurn;
        bodyTurn += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-5 * dt));
        tmpM.makeRotationY(bodyTurn).setPosition(headPosition(tmpV));
        side.position.set(-0.32, -0.55, -0.3).applyMatrix4(tmpM);
        side.rotation.setFromRotationMatrix(tmpM).multiply(tmpQ.setFromEuler(new THREE.Euler(-0.95, 0.2, 0)));
      } else {
        // As close as it can be with the whole page in view.
        const viewHeight = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        distance = Math.max((height + 0.02) / viewHeight, (width + 0.02) / (viewHeight * camera.aspect)) / 0.94;
        side.position.set(-0.36 * camera.aspect, -0.5, -0.9).applyMatrix4(camera.matrixWorld);
        side.rotation.setFromRotationMatrix(camera.matrixWorld).multiply(tmpQ.setFromEuler(new THREE.Euler(-0.7, 0.35, 0.12)));
      }
      tmpM.makeTranslation(0, 0, -distance).premultiply(camera.matrixWorld).decompose(face.position, face.rotation, scale);

      const up = ease(notepad.raised);
      mesh.position.lerpVectors(side.position, face.position, up);
      mesh.quaternion.slerpQuaternions(side.rotation, face.rotation, up);
      mesh.scale.setScalar(inVr ? THREE.MathUtils.lerp(1, NOTEPAD.vrScale, up) : 1);
      if (picked < 1) {
        mesh.position.lerpVectors(start.position, mesh.position, ease(picked));
        mesh.quaternion.slerpQuaternions(start.rotation, tmpQ.copy(mesh.quaternion), ease(picked));
      }
    },
  };
  return notepad;
}

const cargoPuzzle = {
  title: 'Load the rack to open the door',
  solvedTitle: 'Cargo secured',
  hint: 'Click to pick up, or to place on a pad · Hold Space to read the notepad · R puts crates back · N for a new puzzle · P to pause · Esc for menu',
  headsetHelp: ['Grip or trigger: grab a crate or the notepad', 'Let go over a pad: place the crate', 'Hold X: read the notepad'],
  highlight: 0x555555,               // glow of the thing you point at
  start: { x: 0, z: -0.7 },
  reach: CRATE_REACH,
  blockers: [],                      // things that crates can be behind
  notepad: null,
  group: new THREE.Group(),          // everything only this puzzle shows
  objects: [],                       // things that can be picked up
  pads: [],
  solids: [],
  puzzle: null,
  cargo: [],
  full: false,                       // every pad has a crate on it

  build({ pads: count }) {
    const { group } = this;
    const width = count * RACK.spacing;
    this.solids = [
      createBox(0x3b4759, RACK.x, RACK.height / 2, RACK.z, width + 0.1, RACK.height, RACK.depth),
      ...SHELVES,
    ];
    const furniture = drawBoxes(this.solids, new THREE.MeshLambertMaterial());
    const stack = drawBoxes(STACK, new THREE.MeshLambertMaterial({ map: containerTexture }));
    this.solids.push(...STACK);
    this.blockers = [containerMesh, furniture, stack];
    group.add(furniture, stack);
    this.notepad = createNotepad(group);

    // Pad numbers along the front of the rack.
    const strip = addPanel(width, 0.24, 400);
    strip.mesh.position.set(RACK.x, RACK.height - 0.2, RACK.z + RACK.depth / 2 + 0.005);
    group.add(strip.mesh);
    strip.draw((ctx, w, h) => {
      ctx.fillStyle = COLORS.text;
      ctx.font = font(80, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < count; i++) ctx.fillText(i + 1, ((i + 0.5) / count) * w, h / 2);
    });

    this.pads = Array.from({ length: count }, (_, i) => createPad(
      group, i, RACK.x + (i - (count - 1) / 2) * RACK.spacing, RACK.height, RACK.z, RACK.spacing, RACK.depth, CRATE_SIZE,
    ));

    const geometry = new THREE.BoxGeometry(CRATE_SIZE, CRATE_SIZE, CRATE_SIZE);
    this.objects = this.pads.map(() => {
      const texture = createTexture(256, 256, () => {});
      const crate = createObject(group, new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: texture })), CRATE_SIZE);
      return Object.assign(crate, { texture });
    });
  },

  create(random, { pads: count, exactClues, hidden }) {
    this.puzzle = createMatchPuzzle(count, random, exactClues);
    this.cargo = shuffle(CARGO, random).slice(0, count);
    // The notepad goes first, to a spot where it can be seen.
    const spots = shuffle(SPOTS.filter((spot) => hidden || !spot.hidden), random);
    const [notepadSpot] = spots.splice(spots.findIndex((spot) => spot.turn !== undefined), 1);
    this.notepad.putDown(notepadSpot);
    this.objects.forEach((crate, i) => {
      paintCrate(crate.texture, this.cargo[i]);
      const [x, y, z] = spots[i].at;
      crate.home.set(x, y + CRATE_SIZE / 2, z);
    });
  },

  // Puts the crates back. A notepad that was found stays with the player.
  reset() {
    putEverythingBack(this.objects);
    this.check();
  },

  // Runs whenever a crate is put on a pad or taken off one.
  check() {
    if (game.solved) return;
    this.full = this.objects.every((crate) => crate.pad);
    if (this.full) {
      const at = this.objects.map((crate) => crate.pad.index);
      if (this.puzzle.clues.every((clue) => clue.test(at))) solveGame();
      else playTones([180, 140], 0.3, 'sawtooth');
    }
    this.drawNotepad();
    drawScreen();
  },

  // The notepad, if a ray points at it or a hand is close to it.
  findItem(origin, nearReach) {
    const { notepad } = this;
    if (notepad.found) return null;
    const target = { notepad, point: notepad.mesh.position, press: () => notepad.pickUp() };
    if (origin.distanceTo(notepad.mesh.position) < nearReach + 0.1) return { ...target, distance: 0 };
    const hit = raycaster.intersectObject(notepad.cover, false)[0];
    return hit ? { ...target, distance: hit.distance } : null;
  },

  update(holders, dt) {
    const pointing = holders.some(({ target }) => target && target.notepad);
    this.notepad.update(isReading(), pointing, dt);
    const aimed = holders.map((holder) => holder.held && findPad(holder));
    for (const pad of this.pads) {
      let color = 0x223044;
      if (pad.object) color = this.full ? 0xff5a4d : 0xffb454;
      if (aimed.includes(pad)) color = 0xffffff;
      if (game.solved) color = 0x4dff88;
      pad.plate.material.color.setHex(color);
    }
  },

  // The rules, on paper. Any that are broken turn red once the rack is full.
  drawNotepad() {
    const at = this.objects.map((crate) => (crate.pad ? crate.pad.index : -1));
    this.notepad.draw((ctx, w, h) => {
      ctx.fillStyle = PAPER.page;
      ctx.fillRect(0, 0, w, h);
      ctx.textBaseline = 'middle';
      // Wire binding along the top.
      for (let x = 44; x < w - 20; x += 52) {
        ctx.fillStyle = PAPER.ink;
        ctx.fillRect(x, 22, 14, 14);
        ctx.fillStyle = '#8b95a5';
        ctx.fillRect(x + 4, 0, 6, 28);
      }
      this.puzzle.clues.forEach((clue, i) => {
        const x = (w - RULE.width * 2 - 24) / 2 + (i % 2) * (RULE.width + 24);
        const y = 74 + Math.floor(i / 2) * (RULE.height + 24);
        ctx.fillStyle = this.full && !clue.test(at) ? PAPER.broken : PAPER.rule;
        ctx.fillRect(x, y, RULE.width, RULE.height);
        drawRule(ctx, clue, this.cargo, this.puzzle.count, x, y);
      });
    });
  },

  // What to look for: the notepad, then the crates. Each lights up once it is found or loaded.
  drawBody(ctx) {
    ctx.fillStyle = COLORS.text;
    ctx.font = font(38);
    ctx.fillText('Find the notepad with the rules, and the crates.', 48, 134);
    const mark = (done, x, y, width, height) => {
      ctx.globalAlpha = 1;
      if (!done) return;
      ctx.strokeStyle = COLORS.green;
      ctx.lineWidth = 7;
      ctx.strokeRect(x - 7, y - 7, width + 14, height + 14);
    };
    const { found } = this.notepad;
    ctx.globalAlpha = found ? 1 : 0.45;
    ctx.fillStyle = PAPER.page;
    ctx.fillRect(56, 188, 168, 108);
    ctx.fillStyle = PAPER.ink;
    for (let i = 0; i < 7; i++) ctx.fillRect(68 + i * 22, 194, 8, 12);
    for (let i = 0; i < 3; i++) ctx.fillRect(74, 224 + i * 22, 132, 7);
    mark(found, 56, 188, 168, 108);
    this.cargo.forEach((cargo, i) => {
      const x = 56 + i * 152;
      const loaded = Boolean(this.objects[i].pad);
      ctx.globalAlpha = loaded ? 1 : 0.45;
      drawCrate(ctx, cargo, x, 340, 124);
      mark(loaded, x, 340, 124, 124);
    });
  },

  getStatus() {
    if (this.full) return { text: 'Wrong order. The notepad shows the broken rules in red.', color: COLORS.red };
    return { text: '', color: COLORS.quiet };
  },
};

function paintCrate(texture, cargo) {
  drawCrate(texture.image.getContext('2d'), cargo, 0, 0, 256);
  texture.needsUpdate = true;
}

// ---------------------------------------------------------------- power routing puzzle

// The board is wrapped around the room. Distances run clockwise along the foot of the walls,
// starting at the right-hand end of the wall ahead: right wall, back wall, left wall, wall ahead.
const TRACKS = [
  { length: ROOM.z * 2, from: [ROOM.x, -ROOM.z], along: [0, 1], inward: [-1, 0] },
  { length: ROOM.x * 2, from: [ROOM.x, ROOM.z], along: [-1, 0], inward: [0, -1] },
  { length: ROOM.z * 2, from: [-ROOM.x, ROOM.z], along: [0, -1], inward: [1, 0] },
  { length: ROOM.x * 2, from: [-ROOM.x, -ROOM.z], along: [1, 0], inward: [0, 1] },
];
let trackStart = 0;
for (const track of TRACKS) {
  track.start = trackStart;
  trackStart += track.length;
}
const [RIGHT_WALL, BACK_WALL, LEFT_WALL, WALL_AHEAD] = TRACKS.map(({ start }) => start);

const CHANNEL = {
  width: 0.09,
  pitch: 0.15,                       // from the middle of one run to the middle of the next
  lowest: 0.36,                      // height of the lowest run, just above the skirting
  // The highest run and the middle of the highest tile, counted in pitches from the lowest run.
  // Kept low, at 2.3 and 2 metres, because looking up for long hurts your neck.
  top: 13,
  topTile: 11,
};

const POWER = {
  reach: 2.6,                        // metres; you have to walk to a tile to turn it
  generator: { x: ROOM.x - 0.55, z: -ROOM.z + CHANNEL.pitch * 3 },
  // Where the generator and the door meet the channels, counted in pitches along and up the wall.
  outlet: [3, 3],
  socket: [Math.floor((WALL_AHEAD + ROOM.x + DOOR.x - DOOR.width / 2 - 0.32) / CHANNEL.pitch), 3],
  tile: CHANNEL.pitch * 2,
};

// Where the ribs are, as distances. Paths may only pass straight behind them.
const RIBS = [-3.2, 0.9, 3.2].flatMap((z) => [RIGHT_WALL + z + ROOM.z, LEFT_WALL + ROOM.z - z]);
// The help sign, the window, the door button and the screen: from and to, then bottom and top.
const VIEWS = [
  [RIGHT_WALL + ROOM.z - 2.2, RIGHT_WALL + ROOM.z, 1.4, 2.7],
  [LEFT_WALL + ROOM.z - SPACE_WINDOW.z - SPACE_WINDOW.width / 2, LEFT_WALL + ROOM.z - SPACE_WINDOW.z + SPACE_WINDOW.width / 2, 1.35, 2.75],
  [WALL_AHEAD + ROOM.x + cargoDoor.button.position.x - 0.2, WALL_AHEAD + ROOM.x + cargoDoor.button.position.x + 0.2, 1.17, 1.6],
  [WALL_AHEAD + ROOM.x + RACK.x - 1.6, WALL_AHEAD + ROOM.x + RACK.x + 1.6, 1.5, 3.3],
];

// A box lying along a wall, from one distance to another. out is how far it stands off the wall.
function createWallBox(color, from, to, y, height, out, depth) {
  const track = trackAt((from + to) / 2);
  const middle = (from + to) / 2 - track.start;
  const alongX = track.along[0] !== 0;
  return createBox(
    color,
    track.from[0] + track.along[0] * middle + track.inward[0] * (out + depth / 2),
    y,
    track.from[1] + track.along[1] * middle + track.inward[1] * (out + depth / 2),
    alongX ? to - from : depth, height, alongX ? depth : to - from,
  );
}

const trackAt = (at) => TRACKS.find(({ start, length }) => at <= start + length) || TRACKS[3];

// The matrix of a flat piece on a wall. across and up are directions as [along the wall, height].
function placeOnWall(at, y, across, up, width, height, out) {
  const track = trackAt(at);
  const toRoom = ([along, rise]) => new THREE.Vector3(track.along[0] * along, rise, track.along[1] * along);
  const inward = new THREE.Vector3(track.inward[0], 0, track.inward[1]);
  const middle = at - track.start;
  return new THREE.Matrix4()
    .makeBasis(toRoom(across).multiplyScalar(width), toRoom(up).multiplyScalar(height), inward)
    .setPosition(track.from[0] + track.along[0] * middle + track.inward[0] * out, y, track.from[1] + track.along[1] * middle + track.inward[1] * out);
}

// Draws every channel piece as one flat square each: the raised edges, the groove and the energy
// running along it are all worked out per pixel, so no extra shapes or lights are needed.
function createChannelMaterial(idle) {
  return new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      glow: { value: new THREE.Color() },
      idle: { value: new THREE.Color(...idle) },
    },
    vertexShader: `
      attribute vec4 piece;  // width, height, 1 for a bend, distance along the path
      attribute float flow;  // 1 or -1 for the way the power runs, 0 for none
      varying vec2 vPlace;
      varying vec4 vPiece;
      varying float vFlow;
      void main() {
        vPlace = position.xy * piece.xy;
        vPiece = piece;
        vFlow = flow;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec3 glow;
      uniform vec3 idle;
      varying vec2 vPlace;
      varying vec4 vPiece;
      varying float vFlow;
      void main() {
        float off = abs(vPlace.y);
        float along = vPlace.x;
        if (vPiece.z > 0.5) {
          // A bend comes in from the top and leaves on the right.
          float top = vPlace.y > 0.0 ? abs(vPlace.x) : length(vPlace);
          float right = vPlace.x > 0.0 ? abs(vPlace.y) : length(vPlace);
          off = min(top, right);
          along = vPlace.y > vPlace.x ? -vPlace.y : vPlace.x;
        }
        off /= ${(CHANNEL.width / 2).toFixed(4)}; // 0 in the middle of the channel, 1 at its edge
        if (off > 1.0) discard;
        along += vPiece.w;

        float powered = abs(vFlow);
        float clamps = step(0.88, fract(along * 4.0));
        vec3 metal = mix(vec3(0.36, 0.41, 0.49), vec3(0.62, 0.68, 0.76), smoothstep(0.98, 0.86, off) * step(0.8, off));
        vec3 groove = vec3(0.05, 0.07, 0.1) + glow * powered * 0.45 * (1.0 - off);
        float pulse = pow(0.5 + 0.5 * sin(along * vFlow * 13.0 - time * 8.0), 3.0);
        float centre = 1.0 - off / 0.5;
        vec3 core = mix(idle, glow * (0.6 + 0.5 * pulse) + vec3(0.5) * pulse * centre, powered);
        vec3 color = off < 0.5 ? core : (off < 0.74 ? groove : metal);
        if (clamps > 0.5 && off > 0.5) color = metal * 0.8;
        gl_FragColor = vec4(color, 1.0);
      }`,
    side: THREE.DoubleSide,
  });
}

// pieces: { matrix, piece: [width, height, bend, distance] }
function createChannelMesh(pieces, idle) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute('piece', new THREE.InstancedBufferAttribute(new Float32Array(pieces.flatMap(({ piece }) => piece)), 4));
  geometry.setAttribute('flow', new THREE.InstancedBufferAttribute(new Float32Array(pieces.length), 1));
  const mesh = new THREE.InstancedMesh(geometry, createChannelMaterial(idle), pieces.length);
  pieces.forEach(({ matrix }, i) => mesh.setMatrixAt(i, matrix));
  return mesh;
}

// Cuts a path into straight pieces and bends.
function cutChannel(points, ends) {
  const pieces = [];
  const half = CHANNEL.width / 2;
  let distance = 0;
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1], points[i]];
    const length = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
    const direction = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const begin = i > 1 ? half : 0;
    const end = i < points.length - 1 ? length - half : length;
    // Fold it where it goes around a corner of the room.
    const folds = TRACKS.map(({ start }) => (direction[0] ? (start - from[0]) * direction[0] : -1)).filter((at) => at > begin && at < end);
    const stops = [begin, ...folds.sort((a, b) => a - b), end];
    for (let k = 1; k < stops.length; k++) {
      const size = stops[k] - stops[k - 1];
      if (size < 1e-4) continue;
      const middle = (stops[k] + stops[k - 1]) / 2;
      const [at, y] = [from[0] + direction[0] * middle, from[1] + direction[1] * middle];
      pieces.push({
        ends,
        matrix: placeOnWall(at, y, direction, [-direction[1], direction[0]], size, CHANNEL.width, 0.015),
        piece: [size, CHANNEL.width, 0, distance + middle],
      });
    }
    distance += length;
    if (i === points.length - 1) break;
    const next = points[i + 1];
    const nextLength = Math.abs(next[0] - to[0]) + Math.abs(next[1] - to[1]);
    const nextDirection = [(next[0] - to[0]) / nextLength, (next[1] - to[1]) / nextLength];
    pieces.push({
      ends,
      matrix: placeOnWall(to[0], to[1], nextDirection, direction.map((value) => -value), CHANNEL.width, CHANNEL.width, 0.015),
      piece: [CHANNEL.width, CHANNEL.width, 1, distance],
    });
  }
  return pieces;
}

// The walls as squared paper, one pitch to a square: where a point is, as [distance, height].
const wallPoint = ([x, y]) => [x * CHANNEL.pitch, CHANNEL.lowest + y * CHANNEL.pitch];

// Finds a spot for every tile, then a winding path for every pair of neighbours, from the
// generator and to the door. The tiles of a row or a column are neighbours, but do not line up.
function layOutPower({ columns, rows }, startRow, endRow, random) {
  const { pitch, width, top, topTile } = CHANNEL;
  const pick = (count) => Math.floor(random() * count);
  const clearOf = (list, size) => (x) => list.every((other) => Math.abs(x * pitch - other) > size);
  const corners = TRACKS.map(({ start }) => start);
  const clearOfRibs = clearOf(RIBS, 0.17);
  const clearOfCorners = clearOf(corners, 0.12);
  const margin = width / 2 + 0.01;
  const isClear = (x, y) => {
    const [at, height] = wallPoint([x, y]);
    return at > 0.1 && VIEWS.every(([from, to, bottom, ceiling]) => at < from - margin || at > to + margin
      || height < bottom - margin || height > ceiling + margin);
  };
  const tileFitsAt = [clearOf(RIBS, 0.3), clearOf(corners, 0.3)];
  const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy]));
  const [outlet, socket] = [POWER.outlet, POWER.socket];

  for (;;) {
    // Tiles are three points wide. Those in a column keep their order and at least one point between them.
    const heights = columns.map(() => {
      const slack = topTile - 1 - 4 * (rows - 1);
      return Array.from({ length: rows }, () => pick(slack + 1)).sort((a, b) => a - b).map((extra, row) => topTile - extra - 4 * row);
    });
    const tiles = [];
    const taken = new Set();
    for (let row = 0; row < rows; row++) {
      columns.forEach((at, column) => {
        const y = heights[column][row];
        for (let tries = 0; tries < 20; tries++) {
          const x = Math.round(at / pitch) + pick(7) - 3;
          const fits = tileFitsAt.every((test) => test(x)) && around.every(([dx, dy]) => isClear(x + dx, y + dy))
            && tiles.every((other) => Math.abs(other[0] - x) > 4 || Math.abs(other[1] - y) > 3);
          if (!fits) continue;
          tiles.push([x, y]);
          for (const [dx, dy] of around) taken.add(`${x + dx},${y + dy}`);
          return;
        }
      });
    }
    if (tiles.length < rows * columns.length) continue;

    const port = (index, dx, dy) => [tiles[index][0] + dx, tiles[index][1] + dy, dx, dy];
    const count = columns.length;
    // Links between rows come first, because the others have to fit between them.
    const links = [];
    for (let i = count; i < tiles.length; i++) {
      links.push({ ends: [[i, 0], [i - count, 2]], from: port(i, 0, 1), to: port(i - count, 0, -1) });
    }
    links.push({ ends: 'in', from: [...outlet, 0, 1], to: port(startRow * count, -1, 0) });
    links.push({ ends: 'out', from: port(endRow * count + count - 1, 1, 0), to: [...socket, -1, 0] });
    for (let i = 0; i < tiles.length; i++) {
      if ((i + 1) % count) links.push({ ends: [[i, RIGHT], [i + 1, LEFT]], from: port(i, 1, 0), to: port(i + 1, -1, 0) });
    }
    const paths = createWiring({
      width: socket[0] + 1,
      height: top + 1,
      isFree: (x, y) => !taken.has(`${x},${y}`) && isClear(x, y),
      canClimb: (x) => clearOfRibs(x) && clearOfCorners(x),
      links,
    }, random);
    if (!paths) continue;
    return { tiles: tiles.map(wallPoint), paths: paths.map((points, i) => ({ ends: links[i].ends, points: points.map(wallPoint) })) };
  }
}

// Stacked cylinders, all drawn in one go. Each is [color, x, y, z, radius, height, lies along x].
function drawCylinders(list, cylinderMaterial) {
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 18), cylinderMaterial, list.length);
  list.forEach(([color, x, y, z, radius, height, sideways], i) => {
    const matrix = new THREE.Matrix4();
    if (sideways) matrix.makeRotationZ(Math.PI / 2);
    mesh.setMatrixAt(i, matrix.scale(new THREE.Vector3(radius, height, radius)).setPosition(x, y, z));
    mesh.setColorAt(i, new THREE.Color(color));
  });
  return mesh;
}

const powerPuzzle = {
  title: 'Get power to the door',
  solvedTitle: 'Power restored',
  headsetHelp: ['Point and pull the trigger: turn a tile', 'Walk up to a tile to reach it'],
  hint: 'Walk up to a tile and click to turn it · Q and E to look around · R puts the tiles back · N for a new puzzle · P to pause · Esc for menu',
  start: { x: 0.3, z: -0.5 },
  cutsDoorPower: true,
  group: new THREE.Group(),
  objects: [],
  pads: [],
  solids: [],
  ownContainers: true,               // stacked in the middle, so you cannot see across the room
  puzzle: null,
  trace: null,                       // where the power gets to
  firstTurns: [],
  shown: [],                         // the turn each tile is drawn at, which catches up with its real one
  aimedKey: '',
  changed: false,
  time: 0,

  build({ columns, rows }) {
    const { group } = this;
    const containers = [
      createBox(0x62b4bd, 0.1, 0.6, 0.8, 1.7, 1.2, 1.4),
      createBox(0xe08a5c, 0, 1.65, 0.85, 1.2, 0.9, 1.1),
      createBox(0x8c9fe0, -1.25, 0.45, 1, 0.9, 0.9, 0.9),
    ];
    const { x, z } = POWER.generator;
    this.solids = [createBox(0, x, 0.9, z, 0.8, 1.8, 0.8), ...containers];
    this.buildGenerator(x, z);
    const containerStack = drawBoxes(containers, new THREE.MeshLambertMaterial({ map: containerTexture }));
    this.furniture = [this.generator, containerStack];
    group.add(containerStack);

    // Where the power goes into the door, with a gauge that lights up.
    const [socketAt, socketY] = wallPoint(POWER.socket);
    group.add(drawBoxes([createWallBox(0x4a586c, socketAt, socketAt + 0.2, socketY, 0.42, 0, 0.12)], new THREE.MeshLambertMaterial()));
    this.gauge = drawBoxes([0, 1, 2, 3].map((i) => createWallBox(
      0xffffff, socketAt + 0.04, socketAt + 0.16, socketY - 0.135 + i * 0.09, 0.055, 0.12, 0.01,
    )), new THREE.MeshBasicMaterial());
    group.add(this.gauge);

    // Tiles, listed row by row from the top. Each puzzle puts them somewhere else.
    this.plates = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), columns.length * rows);
    group.add(this.plates);
  },

  // A glowing core in a cage of rings and rods, on a round base.
  buildGenerator(x, z) {
    const outletY = wallPoint(POWER.outlet)[1];
    const steel = 0xaebccd;
    const dark = 0x3a475a;
    const rods = [0, 1, 2, 3].map((i) => {
      const angle = Math.PI / 4 + i * Math.PI / 2;
      return [steel, x + Math.cos(angle) * 0.29, 1.02, z + Math.sin(angle) * 0.29, 0.028, 1.1];
    });
    this.generator = drawCylinders([
      [dark, x, 0.2, z, 0.42, 0.4],
      [steel, x, 0.44, z, 0.36, 0.08],
      ...rods,
      [dark, x, 0.72, z, 0.33, 0.06],
      [dark, x, 1.02, z, 0.33, 0.06],
      [dark, x, 1.32, z, 0.33, 0.06],
      [steel, x, 1.6, z, 0.36, 0.08],
      [dark, x, 1.7, z, 0.24, 0.12],
      [steel, x, 1.8, z, 0.1, 0.1],
      // The pipe that feeds the wall.
      [steel, (x + ROOM.x) / 2 + 0.12, outletY, z, 0.07, ROOM.x - x - 0.24, true],
      [dark, ROOM.x - 0.03, outletY, z, 0.12, 0.06, true],
      [dark, x + 0.34, outletY, z, 0.11, 0.08, true],
    ], new THREE.MeshLambertMaterial());

    // Bright parts: the core, then rings that light up one after another.
    this.core = drawCylinders([
      [0xffffff, x, 1.02, z, 0.19, 1.1],
      ...[0.57, 0.87, 1.17, 1.47].map((y) => [0xffffff, x, y, z, 0.25, 0.05]),
    ], new THREE.MeshBasicMaterial());
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.3), new THREE.MeshBasicMaterial({
      map: createGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.halo.position.set(x, 1.05, z);

    const label = addPanel(0.44, 0.13, 400);
    label.mesh.position.set(x, 0.22, z + 0.425);
    label.draw((ctx, w, h) => {
      ctx.fillStyle = COLORS.amber;
      ctx.font = font(30, 600);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Generator', w / 2, h / 2);
    });
    this.group.add(this.generator, this.core, this.halo, label.mesh);
  },

  create(random, settings) {
    const { columns, rows } = settings;
    this.puzzle = createRoutePuzzle(columns.length, rows, random);
    this.firstTurns = this.puzzle.tiles.map(({ turns }) => turns);
    this.shown = [...this.firstTurns];
    for (const mesh of [this.channels, this.lines]) {
      if (!mesh) continue;
      this.group.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
    const { tiles, paths } = layOutPower(settings, this.puzzle.startRow, this.puzzle.endRow, random);
    this.paths = paths;
    this.places = tiles.map(([at, y]) => placeOnWall(at, y, [1, 0], [0, 1], 1, 1, 0.124));
    tiles.forEach(([at, y], i) => {
      const { position, half } = createWallBox(0, at - POWER.tile / 2, at + POWER.tile / 2, y, POWER.tile, 0, 0.12);
      this.plates.setMatrixAt(i, tmpM.makeScale(half.x * 2, half.y * 2, half.z * 2).setPosition(position));
      this.plates.setColorAt(i, new THREE.Color(0x35435a));
    });
    this.plates.instanceMatrix.needsUpdate = true;
    this.plates.computeBoundingSphere(); // used to find the tile you point at
    this.pieces = this.paths.flatMap(({ points, ends }) => cutChannel(points, ends));
    this.channels = createChannelMesh(this.pieces, [0.13, 0.17, 0.23]);
    this.lines = createChannelMesh(this.puzzle.tiles.map(({ kind }, i) => ({
      matrix: this.places[i],
      piece: [POWER.tile, POWER.tile, kind === 'corner' ? 1 : 0, 0],
    })), [0.7, 0.76, 0.84]);
    this.group.add(this.channels, this.lines);
  },

  reset() {
    this.puzzle.tiles.forEach((tile, i) => { tile.turns = this.firstTurns[i]; });
    this.check();
  },

  check() {
    this.trace = traceRoute(this.puzzle);
    this.changed = true;
    if (this.trace.complete) solveGame();
    drawScreen();
  },

  // The tile that a ray points at, if it is close enough.
  findPress(ray) {
    raycaster.set(ray.origin.clone(), ray.direction.clone());
    const hit = raycaster.intersectObjects([...roomMeshes, ...this.furniture, this.plates], false)[0];
    if (!hit || hit.object !== this.plates || hit.distance > POWER.reach) return null;
    return { index: hit.instanceId, point: hit.point, press: () => this.turnTile(hit.instanceId) };
  },

  turnTile(index) {
    this.puzzle.tiles[index].turns += 1;
    playTones([420], 0.08, 'triangle');
    this.check();
  },

  // 1 if power runs along a path the way it was laid out, -1 if it runs back, 0 if there is none.
  pathFlow(ends) {
    if (ends === 'in') return 1;
    if (ends === 'out') return this.trace.complete ? 1 : 0;
    const order = ends.map(([index, edge]) => (tileEdges(this.puzzle.tiles[index]).includes(edge)
      ? this.trace.reached.indexOf(index) : -1));
    if (order[0] < 0 && order[1] < 0) return 0;
    if (order[0] < 0) return -1;
    if (order[1] < 0) return 1;
    return order[0] < order[1] ? 1 : -1;
  },

  // The same for the line on a tile, which is laid out towards its second edge.
  tileFlow(index) {
    const order = this.trace.reached.indexOf(index);
    if (order < 0) return 0;
    const step = order ? this.trace.reached[order - 1] - index : -1;
    const entry = { [-1]: LEFT, 1: RIGHT, [-this.puzzle.columns]: 0, [this.puzzle.columns]: 2 }[step];
    return tileEdges(this.puzzle.tiles[index])[1] === entry ? -1 : 1;
  },

  update(holders, dt) {
    this.time += dt;
    const powered = new THREE.Color(game.solved ? COLORS.green : COLORS.amber);
    this.channels.material.uniforms.time.value = this.lines.material.uniforms.time.value = this.time;
    this.core.setColorAt(0, new THREE.Color(powered).multiplyScalar(0.9 + 0.25 * Math.sin(this.time * 5)));
    for (let i = 0; i < 4; i++) {
      const wave = Math.max(0, Math.sin(this.time * 5 - i * 1.1));
      this.core.setColorAt(i + 1, new THREE.Color(powered).lerp(new THREE.Color(0xffffff), wave * 0.8));
    }
    this.core.instanceColor.needsUpdate = true;
    this.halo.material.color.copy(powered).multiplyScalar(0.6 + 0.12 * Math.sin(this.time * 5));
    camera.getWorldPosition(tmpV);
    this.halo.rotation.y = Math.atan2(tmpV.x - this.halo.position.x, tmpV.z - this.halo.position.z);

    // The tiles and channels only need work while something about them is changing.
    const aimed = holders.map(({ target }) => (target && target.press ? target.index : -1));
    const aimedKey = aimed.join();
    const { tiles } = this.puzzle;
    const moving = tiles.some(({ turns }, i) => turns !== this.shown[i]);
    if (!moving && !this.changed && aimedKey === this.aimedKey) return;
    this.aimedKey = aimedKey;

    const tileFlows = this.lines.geometry.attributes.flow;
    tiles.forEach(({ turns }, i) => {
      const gap = turns - this.shown[i];
      this.shown[i] = Math.abs(gap) < 0.02 ? turns : this.shown[i] + gap * (1 - Math.exp(-22 * dt));
      tmpM.makeRotationZ(-this.shown[i] * Math.PI / 2).premultiply(this.places[i]);
      this.lines.setMatrixAt(i, tmpM.scale(tmpV.set(POWER.tile, POWER.tile, 1)));
      tileFlows.setX(i, this.tileFlow(i));
      this.plates.setColorAt(i, new THREE.Color(aimed.includes(i) ? 0x7f9ac0 : 0x35435a));
    });
    this.lines.instanceMatrix.needsUpdate = true;
    tileFlows.needsUpdate = true;
    this.plates.instanceColor.needsUpdate = true;
    if (this.changed) {
      // The shader writes screen colours directly.
      for (const mesh of [this.channels, this.lines]) mesh.material.uniforms.glow.value.copy(powered).convertLinearToSRGB();
      const flows = this.channels.geometry.attributes.flow;
      const known = new Map(this.paths.map(({ ends }) => [ends, this.pathFlow(ends)]));
      this.pieces.forEach(({ ends }, i) => flows.setX(i, known.get(ends)));
      flows.needsUpdate = true;
      this.gauge.material.color.set(game.solved ? COLORS.green : 0x1a222e);
    }
    this.changed = false;
  },

  drawBody(ctx) {
    ctx.fillStyle = COLORS.text;
    ctx.font = font(40);
    [
      'The door has lost power.',
      'Turn the tiles all around the room to',
      'join up one line, from the generator',
      'to the socket beside the door.',
    ].forEach((line, i) => ctx.fillText(line, 48, 156 + i * 58));
  },

  getStatus() {
    const count = this.trace.reached.length;
    return { text: `Power reaches ${count} ${count === 1 ? 'tile' : 'tiles'}.`, color: count ? COLORS.amber : COLORS.quiet };
  },
};

// ---------------------------------------------------------------- crystal scanner puzzle

const SCANNER = {
  boxSize: 0.42,
  padX: -2.9,                        // the loading pad, clear of the boxes in front of it
  standHeight: 0.68,
  range: 2.2,                        // metres
  halfAngle: 0.26,                   // of the cone, in radians
  sweepTime: 0.35,                   // seconds for the cone to open
  holdTime: 1,                       // then the outline stays this long
  fadeTime: 1,                       // and takes this long to fade
};

// Where the stands go, around the pedestal in the middle, with room to walk around each one.
const PEDESTAL = { x: 0, z: -0.3, height: 0.8 };
const STANDS = {
  3: [[-1.7, -1.4], [1.7, -1.4], [0, 1.6]],
  4: [[-1.7, -1.6], [1.7, -1.6], [-1.7, 0.8], [1.7, 0.8]],
  5: [[-1.7, -1.6], [1.7, -1.6], [-1.7, 0.7], [1.7, 0.7], [0, 1.6]],
};

// Outlines of the six-sided crystals from bottom to top: distance from the middle, then height.
const SOLID_PROFILES = {
  prism: [[0, -1], [1, -1], [1, 1], [0, 1]],
  pyramid: [[0, -1], [1, -1], [0, 1]],
  diamond: [[0, -1], [1, 0], [0, 1]],
  pencil: [[0, -1], [1, -1], [1, 0.1], [0, 1]],
  hourglass: [[0, -1], [1, -1], [0.3, 0], [1, 1], [0, 1]],
  gem: [[0, -1], [1, 0.35], [0.5, 1], [0, 1]],
};

function createCrystalGeometry({ solid, cells, turns }) {
  let geometry;
  if (solid) {
    const profile = SOLID_PROFILES[solid].map(([radius, height]) => new THREE.Vector2(radius * 0.155, height * 0.17));
    geometry = new THREE.LatheGeometry(profile, 6).toNonIndexed();
  } else {
    const chunk = 0.105;
    const middle = [0, 1, 2].map((axis) => Math.max(...cells.map((cell) => cell[axis])) / 2);
    const taken = new Set(cells.map((cell) => cell.join()));
    const points = cells.flatMap((cell) => {
      const [x, y, z] = cell.map((value, axis) => (value - middle[axis]) * chunk);
      const box = new THREE.BoxGeometry(chunk, chunk, chunk).toNonIndexed();
      const { position, normal } = box.attributes;
      const kept = [];
      for (let i = 0; i < position.count; i++) {
        // Leave out sides that touch another chunk.
        const next = [cell[0] + normal.getX(i), cell[1] + normal.getY(i), cell[2] + normal.getZ(i)];
        if (!taken.has(next.join())) kept.push(position.getX(i) + x, position.getY(i) + y, position.getZ(i) + z);
      }
      return kept;
    });
    geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  }
  geometry.computeVertexNormals();
  // The same order as turnPoint in puzzles.js.
  return geometry.rotateX(turns[0] * Math.PI / 2).rotateY(turns[1] * Math.PI / 2).rotateZ(turns[2] * Math.PI / 2);
}

// Which directions run across and up the picture of an outline seen along x, y or z.
const VIEW_AXES = [[2, 1], [0, 2], [0, 1]];
const VIEW_PIXELS = 192;

// Draws the three outlines of a crystal side by side.
function paintOutlines(texture, geometry) {
  const picture = texture.image;
  const ctx = picture.getContext('2d');
  ctx.clearRect(0, 0, picture.width, picture.height);
  const single = document.createElement('canvas');
  single.width = single.height = VIEW_PIXELS;
  const pen = single.getContext('2d');
  pen.lineJoin = 'round';
  const points = geometry.attributes.position;
  const toPixels = (value) => (value / SCANNER.boxSize + 0.5) * VIEW_PIXELS;
  VIEW_AXES.forEach(([across, up], view) => {
    pen.clearRect(0, 0, VIEW_PIXELS, VIEW_PIXELS);
    pen.beginPath();
    for (let i = 0; i < points.count; i += 3) {
      const [a, b, c] = [i, i + 1, i + 2].map((at) => {
        const point = [points.getX(at), points.getY(at), points.getZ(at)];
        return [toPixels(point[across]), VIEW_PIXELS - toPixels(point[up])];
      });
      // Triangles must all run the same way round, or overlapping ones cancel out.
      const clockwise = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
      pen.moveTo(...a);
      pen.lineTo(...(clockwise ? b : c));
      pen.lineTo(...(clockwise ? c : b));
      pen.closePath();
    }
    // A thick shape with the shape itself cut out of it leaves only the outline.
    pen.fillStyle = pen.strokeStyle = '#fff';
    pen.lineWidth = 11;
    pen.fill();
    pen.stroke();
    pen.globalCompositeOperation = 'destination-out';
    pen.lineWidth = 1.5;
    pen.fill();
    pen.stroke();
    pen.globalCompositeOperation = 'source-over';
    ctx.drawImage(single, view * VIEW_PIXELS, 0);
  });
  texture.needsUpdate = true;
}

// A crystal floating in a beam of light. It has no lights of its own to work out, and only the
// surface nearest the player is drawn, so it stays cheap and its shape stays easy to read.
function createHologram() {
  const group = new THREE.Group();
  const time = { value: 0 };
  const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };

  const crystal = new THREE.Group();
  crystal.position.y = 0.78;
  crystal.scale.setScalar(1.9);
  // Drawn first and invisible, this hides the far sides from the two that follow.
  const mask = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
  }));
  const surface = new THREE.Mesh(mask.geometry, new THREE.ShaderMaterial({
    ...glow,
    uniforms: { time },
    vertexShader: `
      varying vec3 vNormalSeen;
      varying float vHeight;
      void main() {
        vNormalSeen = normalize(normalMatrix * normal);
        vec4 place = modelMatrix * vec4(position, 1.0);
        vHeight = place.y;
        gl_Position = projectionMatrix * viewMatrix * place;
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 vNormalSeen;
      varying float vHeight;
      void main() {
        // Each side gets its own brightness, crossed by scan lines that drift upwards.
        float side = 0.25 + 0.4 * abs(dot(vNormalSeen, normalize(vec3(0.5, 0.8, 0.35))));
        float lines = 0.72 + 0.28 * step(0.45, fract(vHeight * 45.0 - time * 0.8));
        float flicker = 0.96 + 0.04 * sin(time * 23.0);
        gl_FragColor = vec4(vec3(0.25, 0.8, 1.0) * side * lines * flicker, 1.0);
      }`,
  }));
  const edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xa8f0ff }));
  crystal.add(mask, surface, edges);

  // The beam, fading out towards the top.
  const beamGeometry = new THREE.CylinderGeometry(0.42, 0.13, 0.75, 20, 1, true).translate(0, 0.395, 0);
  const heights = beamGeometry.attributes.position;
  const shades = [];
  for (let i = 0; i < heights.count; i++) {
    const shade = heights.getY(i) > 0.4 ? 0 : 0.07;
    shades.push(shade * 0.25, shade * 0.8, shade);
  }
  beamGeometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  const beam = new THREE.Mesh(beamGeometry, new THREE.MeshBasicMaterial({ ...glow, vertexColors: true }));
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.03, 20), new THREE.MeshBasicMaterial({ color: 0x7fe3ff }));
  lens.position.y = 0.015;
  group.add(crystal, beam, lens);

  return {
    group,
    show(geometry) {
      mask.geometry.dispose();
      edges.geometry.dispose();
      mask.geometry = surface.geometry = geometry;
      edges.geometry = new THREE.EdgesGeometry(geometry, 10);
    },
    update(dt) {
      time.value += dt;
      crystal.rotation.set(0.35, crystal.rotation.y + dt * 0.6, 0);
      crystal.position.y = 0.78 + Math.sin(time.value * 1.3) * 0.02;
    },
  };
}

const scannerPuzzle = {
  title: 'Find the crystal',
  solvedTitle: 'Crystal loaded',
  hint: 'Click to scan · Q and E to walk around a box · F to pick up or put down a box · N for a new puzzle · P to pause · Esc for menu',
  headsetHelp: ['Right trigger: scan a box', 'Hold grip: pick up a box', 'Let go over the pad: load it'],
  highlight: 0x0c1622,               // faint, so the outlines stay clear
  start: { x: 0, z: 2.8 },
  group: new THREE.Group(),
  objects: [],
  pads: [],
  solids: [],
  puzzle: null,
  message: '',
  rejectedFor: 0,                    // seconds left of the red flash
  scanAge: Infinity,                 // seconds since the trigger was pulled
  scanned: null,                     // the box being painted, if any
  model: null,                       // the scanner in your hand

  build({ boxes }) {
    const { group } = this;
    const size = SCANNER.boxSize;
    const places = STANDS[boxes];
    this.solids = [
      ...places.map(([x, z]) => createBox(0x55657c, x, SCANNER.standHeight / 2, z, 0.46, SCANNER.standHeight, 0.46)),
      createBox(0x3b4759, PEDESTAL.x, PEDESTAL.height / 2, PEDESTAL.z, 0.44, PEDESTAL.height, 0.44),
      createBox(0x3b4759, SCANNER.padX, 0.3, RACK.z, 0.8, 0.6, RACK.depth),
    ];
    this.furniture = drawBoxes(this.solids, new THREE.MeshLambertMaterial());
    group.add(this.furniture);

    const label = addPanel(0.7, 0.2, 400);
    label.mesh.position.set(SCANNER.padX, 0.42, RACK.z + RACK.depth / 2 + 0.005);
    label.draw((ctx, w, h) => {
      ctx.fillStyle = COLORS.text;
      ctx.font = font(44, 600);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Loading pad', w / 2, h / 2);
    });
    group.add(label.mesh);
    this.pads = [createPad(group, 0, SCANNER.padX, 0.6, RACK.z, 0.8, RACK.depth, size)];

    const geometry = new THREE.BoxGeometry(size, size, size);
    this.objects = places.map(([x, z], i) => {
      const name = 'ABCDE'[i];
      const texture = createTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#26364d';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#4d6585';
        ctx.lineWidth = 14;
        ctx.strokeRect(7, 7, w - 14, h - 14);
        ctx.fillStyle = COLORS.amber;
        ctx.font = font(44, 700);
        ctx.fillText(name, 22, 56);
      });
      const box = createObject(group, new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: texture })), size);
      box.home.set(x, SCANNER.standHeight + size / 2, z);
      const outlines = new THREE.CanvasTexture(document.createElement('canvas'));
      outlines.image.width = VIEW_PIXELS * 3;
      outlines.image.height = VIEW_PIXELS;
      return Object.assign(box, { name, outlines });
    });

    this.hologram = createHologram();
    this.hologram.group.position.set(PEDESTAL.x, PEDESTAL.height, PEDESTAL.z);
    group.add(this.hologram.group);

    // What the scanner paints: one flat square, laid over the side of the box that was scanned.
    // It has no lights and is only drawn during a scan, so it is cheap.
    this.paint = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
      uniforms: {
        outlines: { value: null },
        view: { value: 0 },
        origin: { value: new THREE.Vector3() },
        direction: { value: new THREE.Vector3() },
        sweep: { value: 0 },
        strength: { value: 0 },
      },
      vertexShader: `
        varying vec2 vPicture;
        varying vec3 vPlace;
        void main() {
          vPicture = uv;
          vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D outlines;
        uniform float view;
        uniform vec3 origin;
        uniform vec3 direction;
        uniform float sweep;
        uniform float strength;
        varying vec2 vPicture;
        varying vec3 vPlace;
        void main() {
          // 0 in the middle of the cone, 1 at its edge.
          float ring = acos(clamp(dot(normalize(vPlace - origin), direction), -1.0, 1.0)) / ${SCANNER.halfAngle.toFixed(3)};
          if (ring > min(sweep, 1.0)) discard;
          float outline = texture2D(outlines, vec2((vPicture.x + view) / 3.0, vPicture.y)).a;
          float rings = 0.07 + 0.12 * step(0.86, fract(ring * 5.0));
          float edge = 0.7 * smoothstep(sweep - 0.1, sweep, ring);
          gl_FragColor = vec4(0.45, 1.0, 0.85, max(outline, max(rings, edge)) * strength);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.paint.matrixAutoUpdate = false;
    this.paint.frustumCulled = false;
    this.paint.visible = false;
    this.paintPlace = new THREE.Matrix4();
    group.add(this.paint);

    // Thin lines from the scanner to the edge of the cone.
    const beam = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(16 * 6), 3));
    this.beam = new THREE.LineSegments(beam, new THREE.LineBasicMaterial({ color: 0x73ffd9, transparent: true, opacity: 0.5 }));
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    group.add(this.beam);

    if (!this.model) {
      this.model = drawBoxes([
        createBox(0xd7dee8, 0, 0, 0.02, 0.06, 0.07, 0.2),
        createBox(0x2c3950, 0, -0.08, 0.07, 0.04, 0.11, 0.05),
        createBox(0x73ffd9, 0, 0, -0.09, 0.045, 0.05, 0.03),
        createBox(0xffb454, 0, 0.04, 0.05, 0.03, 0.02, 0.07),
      ], new THREE.MeshLambertMaterial());
    }
  },

  create(random, settings) {
    this.puzzle = createScannerPuzzle(settings, random);
    this.puzzle.crystals.forEach((crystal, i) => {
      const geometry = createCrystalGeometry(crystal);
      paintOutlines(this.objects[i].outlines, geometry);
      if (i !== this.puzzle.answer) return;
      this.hologram.show(createCrystalGeometry({ ...crystal, turns: [0, 0, 0] }));
    });
  },

  reset() {
    putEverythingBack(this.objects);
    this.message = '';
    this.rejectedFor = 0;
    this.scanAge = Infinity;
    drawScreen();
  },

  // Runs when a box is put on the loading pad.
  check() {
    const box = this.pads[0].object;
    if (!box || game.solved) return;
    if (this.objects.indexOf(box) === this.puzzle.answer) {
      solveGame();
    } else {
      clearPad(box);
      sendHome(box);
      this.message = `Not box ${box.name}. It is back on its stand.`;
      this.rejectedFor = 1.2;
      playTones([180, 140], 0.3, 'sawtooth');
    }
    drawScreen();
  },

  // One pull of the trigger, from the laptop view or a VR hand.
  scan(space) {
    if (game.solved) return;
    space.updateWorldMatrix(true, false);
    const origin = new THREE.Vector3().setFromMatrixPosition(space.matrixWorld);
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(space.matrixWorld);
    raycaster.set(origin, direction);
    const hit = raycaster.intersectObjects([...roomMeshes, this.furniture, ...this.objects.map(({ mesh }) => mesh)], false)[0];
    const box = hit && this.objects.find(({ mesh }) => mesh === hit.object);
    const inRange = hit && hit.distance <= SCANNER.range;
    this.scanAge = 0;
    this.scanned = box && inRange && !box.holder ? box : null;
    playTones([880, 1320], 0.14);

    const message = box && !inRange ? 'Too far away to scan. Walk closer.' : '';
    if (message !== this.message) {
      this.message = message;
      drawScreen();
    }

    if (this.scanned) {
      // Lay the paint over the side that was hit. Only that side shows an outline.
      const normal = hit.face.normal.toArray().map(Math.round);
      const view = normal.findIndex((value) => value !== 0);
      const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
      const [across, up] = VIEW_AXES[view];
      this.paintPlace.makeBasis(axes[across], axes[up], axes[view])
        .setPosition(hit.face.normal.clone().multiplyScalar(SCANNER.boxSize / 2 + 0.003));
      const { uniforms } = this.paint.material;
      uniforms.outlines.value = box.outlines;
      uniforms.view.value = view;
      uniforms.origin.value.copy(origin);
      uniforms.direction.value.copy(direction);
    }

    // The beam starts at the scanner's nose and ends where the cone lands.
    this.model.updateWorldMatrix(true, false);
    const nose = new THREE.Vector3(0, 0, -0.11).applyMatrix4(this.model.matrixWorld);
    const length = hit ? Math.min(hit.distance, SCANNER.range) : SCANNER.range;
    const radius = Math.tan(SCANNER.halfAngle) * length;
    const rimPoint = (i) => new THREE.Vector3(Math.cos(i * Math.PI / 4) * radius, Math.sin(i * Math.PI / 4) * radius, -length)
      .applyMatrix4(space.matrixWorld);
    const lines = this.beam.geometry.attributes.position;
    for (let i = 0; i < 8; i++) {
      lines.setXYZ(i * 4, ...nose.toArray());
      lines.setXYZ(i * 4 + 1, ...rimPoint(i).toArray());
      lines.setXYZ(i * 4 + 2, ...rimPoint(i).toArray());
      lines.setXYZ(i * 4 + 3, ...rimPoint(i + 1).toArray());
    }
    lines.needsUpdate = true;
  },

  // Puts the scanner in the right hand in VR, or at the side of the view on a laptop.
  holdModel() {
    const hand = renderer.xr.isPresenting ? hands.find(isScannerHand) : null;
    const parent = hand ? hand.space : camera;
    if (this.model.parent === parent) return;
    parent.add(this.model);
    if (hand) this.model.position.set(0, 0, 0);
    else this.model.position.set(0.3, -0.24, -0.7);
  },

  update(holders, dt) {
    this.holdModel();
    this.hologram.update(dt);

    this.rejectedFor = Math.max(0, this.rejectedFor - dt);
    let color = 0x223044;
    if (holders.some((holder) => holder.held && findPad(holder))) color = 0xffffff;
    if (this.rejectedFor) color = 0xff5a4d;
    if (game.solved) color = 0x4dff88;
    this.pads[0].plate.material.color.setHex(color);

    this.scanAge += dt;
    const { sweepTime, holdTime, fadeTime } = SCANNER;
    const strength = THREE.MathUtils.clamp((sweepTime + holdTime + fadeTime - this.scanAge) / fadeTime, 0, 1);
    this.beam.visible = this.scanAge < sweepTime + 0.15;
    if (this.scanned && this.scanned.holder) this.scanned = null;
    this.paint.visible = Boolean(this.scanned) && strength > 0;
    if (!this.paint.visible) return;
    const { uniforms } = this.paint.material;
    uniforms.sweep.value = (this.scanAge / sweepTime) * 1.1;
    uniforms.strength.value = strength;
    this.scanned.mesh.updateMatrixWorld();
    this.paint.matrix.multiplyMatrices(this.scanned.mesh.matrixWorld, this.paintPlace);
  },

  drawBody(ctx) {
    ctx.fillStyle = COLORS.text;
    ctx.font = font(38);
    [
      'One box holds the crystal shown by the hologram.',
      'Scan the boxes from more than one side',
      'to see the outlines of what is inside.',
      'Put the right box on the loading pad.',
    ].forEach((line, i) => ctx.fillText(line, 48, 150 + i * 54));
  },

  getStatus() {
    if (this.message) return { text: this.message, color: COLORS.red };
    return { text: 'Outlines fade after a moment.', color: COLORS.quiet };
  },
};

// ---------------------------------------------------------------- the game

// Each playthrough picks one of these. To add a puzzle, give it the same parts and list it here.
const puzzleTypes = { cargo: cargoPuzzle, power: powerPuzzle, scanner: scannerPuzzle };
for (const type of Object.values(puzzleTypes)) cargoBay.add(type.group);

const game = {
  type: null, level: 'medium', number: 0, solved: false,
  room: 'cargo',                     // where the player is: 'cargo' or 'engine'
  startRoom: 'cargo',                // where a new game starts: also 'pistons', the engine room's second puzzle
};

function enterRoom(room) {
  game.room = room;
  for (const object of objects) letGoOf(object);
  if (scannerPuzzle.model) scannerPuzzle.model.visible = room === 'cargo' && game.type === scannerPuzzle;
  hint.textContent = room === 'cargo' ? game.type.hint : engineRoom.hint;
}

function newGame(number = 1000 + Math.floor(Math.random() * 9000), typeName = '') {
  endPause();
  const random = createRandom(number);
  const names = Object.keys(puzzleTypes);
  const picked = names[Math.floor(random() * names.length)];

  if (game.type) {
    for (const object of objects) letGoOf(object);
    for (const solid of [...game.type.solids, ...(game.type.ownContainers ? [] : containers)]) solids.splice(solids.indexOf(solid), 1);
  }
  const typeKey = names.includes(typeName) ? typeName : picked;
  const type = puzzleTypes[typeKey];
  const settings = LEVELS[game.level][typeKey];
  game.type = type;
  game.number = number;
  game.solved = false;
  if (type.builtFor !== game.level) {
    emptyGroup(type.group);
    type.build(settings);
    type.builtFor = game.level;
  }
  for (const other of Object.values(puzzleTypes)) other.group.visible = other === type;
  objects.splice(0, objects.length, ...type.objects);
  solids.push(...type.solids, ...(type.ownContainers ? [] : containers));
  containerMesh.visible = !type.ownContainers;
  drawHelpSign(type.headsetHelp);

  setDoor(cargoDoor, 'locked', Boolean(type.cutsDoorPower));
  type.create(random, settings);
  type.reset();
  engineRoom.newGame(createRandom(number + 1e6), LEVELS[game.level]);
  if (game.startRoom === 'pistons') engineRoom.goTo(1);
  enterRoom(game.startRoom === 'cargo' ? 'cargo' : 'engine');
  moveToStart();
}

function setLevel(level) {
  if (!LEVELS[level]) return;
  game.level = level;
  for (const input of levelInputs) input.checked = input.value === level;
}

function setStartRoom(room) {
  if (!['cargo', 'engine', 'pistons'].includes(room)) return;
  game.startRoom = room;
  for (const input of roomInputs) input.checked = input.value === room;
}

for (const input of roomInputs) {
  input.addEventListener('change', () => {
    setStartRoom(input.value);
    newGame();
  });
}

for (const input of levelInputs) {
  input.addEventListener('change', () => {
    setLevel(input.value);
    newGame();
  });
}

function resetPuzzle() {
  if (game.room === 'engine') engineRoom.reset();
  else if (!game.solved) game.type.reset();
}

function solveGame() {
  game.solved = true;
  setDoor(cargoDoor, 'ready');
  playTones([523, 659, 784, 1047], 0.3);
}

function drawScreen() {
  const { type } = game;
  screen.draw((ctx, w, h) => {
    ctx.textBaseline = 'middle';
    ctx.fillStyle = game.solved ? COLORS.green : COLORS.amber;
    ctx.font = font(50, 600);
    ctx.fillText(game.solved ? type.solvedTitle : type.title, 48, 62);
    type.drawBody(ctx);

    const status = game.solved ? { text: cargoDoor.state === 'open' ? '' : 'Press the button beside the door.', color: COLORS.green } : type.getStatus();
    ctx.fillStyle = status.color;
    ctx.font = font(34);
    ctx.fillText(status.text, 48, h - 44);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.quiet;
    ctx.font = font(26);
    ctx.fillText(`${LEVELS[game.level].name} · Shipment ${game.number}`, w - 40, h - 44);
    ctx.textAlign = 'left';
  });
}

// ---------------------------------------------------------------- simple physics

const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();

function updateHalfSize(object) {
  const r = object.size / 2;
  const e = tmpM.makeRotationFromQuaternion(object.mesh.quaternion).elements;
  object.half.set(
    r * (Math.abs(e[0]) + Math.abs(e[4]) + Math.abs(e[8])),
    r * (Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9])),
    r * (Math.abs(e[2]) + Math.abs(e[6]) + Math.abs(e[10])),
  );
}

// Turns a landed crate the shortest way until it lies flat.
function settleRotation(object, dt) {
  object.spin.multiplyScalar(Math.exp(-10 * dt));
  const rotation = object.mesh.quaternion;
  let best = null;
  for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    const direction = new THREE.Vector3(...axis).applyQuaternion(rotation);
    if (!best || Math.abs(direction.y) > Math.abs(best.y)) best = direction;
  }
  const target = new THREE.Vector3(0, Math.sign(best.y) || 1, 0);
  tmpQ.setFromUnitVectors(best, target).multiply(rotation);
  rotation.slerp(tmpQ, 1 - Math.exp(-14 * dt)).normalize();
}

// Held crates and crates on a pad stay put when others bump into them.
const isFixed = (object) => Boolean(object.holder || object.pad);

// Finds the shortest push that separates two upright boxes, or null if they do not touch.
function findOverlap(a, b) {
  let result = null;
  for (const axis of ['x', 'y', 'z']) {
    const distance = a.position[axis] - b.position[axis];
    const depth = a.half[axis] + b.half[axis] - Math.abs(distance);
    if (depth <= 0) return null;
    if (!result || depth < result.depth) result = { axis, depth, side: distance < 0 ? -1 : 1 };
  }
  return result;
}

function bounce(object, axis, side) {
  const speed = object.velocity[axis] * side;
  if (speed >= 0) return;
  object.velocity[axis] = speed < -0.6 ? -object.velocity[axis] * 0.25 : 0;
}

function pushOutOfSolids(object) {
  let landed = false;
  for (const solid of solids) {
    const overlap = findOverlap(object, solid);
    if (!overlap) continue;
    object.position[overlap.axis] += overlap.depth * overlap.side;
    bounce(object, overlap.axis, overlap.side);
    if (overlap.axis === 'y' && overlap.side > 0) landed = true;
  }
  if (object.position.y < object.half.y) {
    object.position.y = object.half.y;
    bounce(object, 'y', 1);
    landed = true;
  }
  return landed;
}

function collideObjects(a, b) {
  const overlap = findOverlap(a, b);
  if (!overlap) return;
  const { axis, depth, side } = overlap;
  if (isFixed(a) && isFixed(b)) return;
  if (isFixed(a) || isFixed(b)) {
    const free = isFixed(a) ? b : a;
    const direction = isFixed(a) ? -side : side;
    free.position[axis] += depth * direction;
    bounce(free, axis, direction);
    if (axis === 'y' && direction > 0) free.landed = true;
  } else if (axis === 'y') {
    const top = side > 0 ? a : b;
    top.position.y += depth;
    bounce(top, 'y', 1);
    top.landed = true;
  } else {
    a.position[axis] += (depth / 2) * side;
    b.position[axis] -= (depth / 2) * side;
    if ((a.velocity[axis] - b.velocity[axis]) * side < 0) {
      const speed = a.velocity[axis];
      a.velocity[axis] = b.velocity[axis] * 0.8;
      b.velocity[axis] = speed * 0.8;
    }
  }
}

function stepPhysics(dt) {
  for (const object of objects) {
    object.landed = false;
    if (!isFixed(object)) {
      object.velocity.y -= GRAVITY * dt;
      object.position.addScaledVector(object.velocity, dt);
      const angle = object.spin.length() * dt;
      if (angle > 1e-5) {
        tmpQ.setFromAxisAngle(tmpV.copy(object.spin).normalize(), angle);
        object.mesh.quaternion.premultiply(tmpQ).normalize();
      }
    }
    updateHalfSize(object);
  }
  for (let i = 0; i < objects.length; i++) {
    for (let j = i + 1; j < objects.length; j++) collideObjects(objects[i], objects[j]);
  }
  for (const object of objects) {
    if (isFixed(object)) continue;
    if (pushOutOfSolids(object)) object.landed = true;
    if (object.landed) {
      const friction = Math.exp(-7 * dt);
      object.velocity.x *= friction;
      object.velocity.z *= friction;
      settleRotation(object, dt);
    }
    const { x, y, z } = object.position;
    const outside = Math.abs(x) > ROOM.x || z > ROOM.z || z < -ROOM.z - WALL || y > ROOM.height;
    if (outside) sendHome(object);
    // A crate let go or landing on a free pad settles into it.
    const pad = object.velocity.length() < 2.5 && findNearbyPad(object.position);
    if (pad) placeOnPad(object, pad);
  }
}

function updateShadows() {
  for (const { position, half, shadow } of objects) {
    let ground = 0;
    for (const solid of solids) {
      const top = solid.position.y + solid.half.y;
      const above = Math.abs(position.x - solid.position.x) < solid.half.x
        && Math.abs(position.z - solid.position.z) < solid.half.z;
      if (above && position.y > top) ground = Math.max(ground, top);
    }
    const height = Math.max(0, position.y - half.y - ground);
    shadow.position.set(position.x, ground + 0.008, position.z);
    shadow.scale.setScalar(Math.max(half.x, half.z) * (1.15 + height * 0.4));
    shadow.material.opacity = 0.3 / (1 + height * 2.5);
  }
}

// ---------------------------------------------------------------- player

// The rig is the player's feet, or in a headset a little above them (VR_LIFT).
// Its turn is the body's direction in both modes.
const rig = new THREE.Group();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 100);
rig.add(camera);
scene.add(rig);
let pitch = 0;

function placeLaptopCamera() {
  camera.position.set(0, EYE_HEIGHT, 0);
  camera.rotation.set(pitch, 0, 0);
  camera.scale.set(1, 1, 1);
}
placeLaptopCamera();

function headPosition(target) {
  return target.copy(camera.position).applyQuaternion(rig.quaternion).add(rig.position);
}

function moveToStart() {
  const { start } = game.room === 'engine' ? engineRoom : game.type;
  rig.position.set(start.x, renderer.xr.isPresenting ? VR_LIFT : 0, start.z);
  Object.assign(lastFree, { x: start.x, z: start.z });
  const { yaw = 0 } = start;
  rig.rotation.y = yaw;
  if (renderer.xr.isPresenting) {
    // Put the head at the start and face the screen, wherever the player is in the real room.
    const local = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    rig.rotation.y = Math.atan2(local.x, -local.z) + yaw;
    const head = headPosition(new THREE.Vector3());
    rig.position.x += start.x - head.x;
    rig.position.z += start.z - head.z;
  } else {
    pitch = start.pitch || -0.05;
    camera.rotation.x = pitch;
  }
}

function isBlocked(x, z) {
  if (z < -ROOM.z - WALL) return engineRoom.isBlocked(x, z);
  if (Math.abs(x) > ROOM.x || z > ROOM.z) return true;
  const margin = 0.25;
  // Solids above head height, such as the ceiling, are not in the way.
  return solids.some(({ position, half }) => position.y - half.y < 2
    && Math.abs(x - position.x) < half.x + margin
    && Math.abs(z - position.z) < half.z + margin);
}

const lastFree = { x: 0, z: 0 }; // the last spot where the head was not inside something

// Moves relative to where the player looks. Each axis is tried alone, so you slide along edges.
function movePlayer(right, forward, distance) {
  const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).applyQuaternion(rig.quaternion);
  direction.y = 0;
  if (direction.lengthSq() < 1e-6) return;
  direction.normalize();
  const dx = (direction.x * forward - direction.z * right) * distance;
  const dz = (direction.z * forward + direction.x * right) * distance;
  const head = headPosition(new THREE.Vector3());
  // Walking around your real room can put your head inside a wall or block.
  // The stick must still get you out, but only back the way you came.
  const stuck = isBlocked(head.x, head.z);
  if (!stuck) Object.assign(lastFree, { x: head.x, z: head.z });
  const isBack = (from, change, free) => Math.abs(from + change - free) < Math.abs(from - free);
  if (stuck ? isBack(head.x, dx, lastFree.x) : !isBlocked(head.x + dx, head.z)) {
    rig.position.x += dx;
    head.x += dx;
  }
  if (stuck ? isBack(head.z, dz, lastFree.z) : !isBlocked(head.x, head.z + dz)) rig.position.z += dz;
}

// Turns around the head, so that the view does not swing sideways.
function turnPlayer(angle) {
  const before = headPosition(new THREE.Vector3());
  rig.rotation.y += angle;
  const after = headPosition(new THREE.Vector3());
  rig.position.x += before.x - after.x;
  rig.position.z += before.z - after.z;
}

// ---------------------------------------------------------------- grabbing

// A holder is anything that can carry an object: the laptop view or one VR controller.
function createHolder(space, restPosition, nearReach) {
  return {
    space, restPosition, nearReach,
    held: null,
    target: null,
    offsetPosition: new THREE.Vector3(),
    offsetRotation: new THREE.Quaternion(),
    pullIn: false,
    trail: [],
  };
}

const raycaster = new THREE.Raycaster();
raycaster.far = REACH;
const roomMeshes = [boxMesh, ...walls, cargoDoor.mesh];

// What a hand would act on now: an object to pick up, or something to press.
function findTarget(holder) {
  const origin = new THREE.Vector3().setFromMatrixPosition(holder.space.matrixWorld);
  raycaster.set(origin, new THREE.Vector3(0, 0, -1).transformDirection(holder.space.matrixWorld));
  if (game.room === 'engine') return engineRoom.findTarget(origin, holder.nearReach);
  const button = findDoorButton(cargoDoor, roomMeshes, origin, holder.nearReach);
  if (button) return button;
  if (game.solved) return null; // everything else is locked in
  let nearest = null;
  let nearestGap = holder.nearReach;
  for (const object of objects) {
    const gap = origin.distanceTo(object.position) - object.size / 2;
    if (!object.holder && gap < nearestGap) {
      nearest = object;
      nearestGap = gap;
    }
  }
  if (nearest) return { object: nearest, point: nearest.position, near: true };
  if (game.type.findPress) return game.type.findPress(raycaster.ray);
  const { reach = REACH, blockers = [], findItem } = game.type;
  const hit = raycaster.intersectObjects([...roomMeshes, ...blockers, ...objects.map((item) => item.mesh)], false)[0];
  const item = findItem && game.type.findItem(origin, holder.nearReach);
  if (item && item.distance < reach && (!hit || item.distance < hit.distance)) return item;
  if (!hit || hit.distance > reach) return null;
  const object = objects.find((item) => item.mesh === hit.object);
  return object && !object.holder ? { object, point: object.position, near: false } : null;
}

// The pad that a held crate would go onto if it were let go now.
function findPad(holder) {
  if (holder !== laptopHolder) return findNearbyPad(holder.held.position);
  // On a laptop, just look at the pad.
  raycaster.set(camera.getWorldPosition(new THREE.Vector3()), camera.getWorldDirection(new THREE.Vector3()));
  let nearest = null;
  let nearestDistance = Infinity;
  for (const pad of game.type.pads) {
    const hit = raycaster.ray.intersectBox(pad.area, tmpV);
    if (!hit || hit.distanceTo(raycaster.ray.origin) > REACH) continue;
    // Seen from the side the pads overlap, so the one looked at most directly counts.
    const distance = raycaster.ray.distanceToPoint(pad.position);
    if (distance < nearestDistance) {
      nearest = pad;
      nearestDistance = distance;
    }
  }
  return nearest;
}

// time is when the button went down, in seconds, for the puzzles that need good timing.
function grab(holder, time = performance.now() / 1000) {
  if (holder.held) return false;
  holder.space.updateWorldMatrix(true, false);
  const target = findTarget(holder);
  if (!target) return false;
  if (target.press) {
    target.press(holder, time);
    return true;
  }
  const { object } = target;
  object.holder = holder;
  holder.held = object;
  holder.pullIn = !target.near;
  holder.trail = [];
  // Remember where the object sits relative to the hand.
  object.mesh.updateMatrixWorld();
  tmpM.copy(holder.space.matrixWorld).invert().multiply(object.mesh.matrixWorld);
  tmpM.decompose(holder.offsetPosition, holder.offsetRotation, new THREE.Vector3());
  if (object.pad) {
    clearPad(object);
    game.type.check();
  }
  return true;
}

function release(holder, velocity) {
  const object = holder.held;
  if (!object) return;
  holder.held = null;
  object.holder = null;
  object.velocity.copy(velocity);
  object.spin.set(velocity.z, 0, -velocity.x).multiplyScalar(0.8);
}

// The hand's average speed over the last tenth of a second.
function trailVelocity(holder) {
  const first = holder.trail[0];
  const last = holder.trail[holder.trail.length - 1];
  const velocity = new THREE.Vector3();
  if (!first || last.time - first.time < 0.01) return velocity;
  return velocity.subVectors(last.position, first.position).divideScalar(last.time - first.time).clampLength(0, 12);
}

function updateHolder(holder, dt, time) {
  const object = holder.held;
  holder.target = object ? null : findTarget(holder);
  if (!object) return;
  if (holder.pullIn) holder.offsetPosition.lerp(holder.restPosition, 1 - Math.exp(-14 * dt));
  object.position.copy(holder.offsetPosition).applyMatrix4(holder.space.matrixWorld);
  holder.space.getWorldQuaternion(object.mesh.quaternion).multiply(holder.offsetRotation);
  object.velocity.set(0, 0, 0);
  updateHalfSize(object);
  pushOutOfSolids(object);
  holder.trail.push({ time, position: object.position.clone() });
  while (holder.trail.length > 2 && time - holder.trail[0].time > 0.1) holder.trail.shift();
}

function updateHighlights(holders) {
  for (const object of objects) {
    const active = holders.some((holder) => holder.target && holder.target.object === object);
    object.mesh.material.emissive.setHex(active ? game.type.highlight : 0x000000);
  }
}

// ---------------------------------------------------------------- pausing

// During a pause nothing moves and no button works but the one that ends it. In a headset you can
// still look around, because a view that stops following your head makes you sick.
const PAUSE_SYMBOL = 'M18 8H42V92H18ZM58 8H82V92H58Z';
const PAUSE_SIGN = { size: 0.5, distance: 1.1, below: 0.12 }; // metres; below eye level, in a headset
let pausedAt = null;                 // when the pause began, in seconds, or null
let pauseSign = null;

// Shows that the game is paused, and what to press to go on: a stick, or a key on a laptop.
function createPauseSign() {
  const paint = (inVr) => createTexture(512, 512, (ctx) => {
    ctx.fillStyle = '#4d6078';       // light enough for the dark controllers to stand out
    ctx.beginPath();
    ctx.arc(60, 60, 60, Math.PI, Math.PI * 1.5);
    ctx.arc(452, 60, 60, Math.PI * 1.5, 0);
    ctx.arc(452, 452, 60, 0, Math.PI / 2);
    ctx.arc(60, 452, 60, Math.PI / 2, Math.PI);
    ctx.fill();
    drawSymbol(ctx, PAUSE_SYMBOL, 156, 50, 200, COLORS.amber);
    if (inVr) {
      drawControllerIcon(ctx, 'stick', 0, 22, 286, 176);
      drawControllerIcon(ctx, 'stick', 1, 200, 286, 176);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(138, 318, 124, 124);
      ctx.fillStyle = COLORS.background;
      ctx.font = font(92, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', 200, 385);
    }
    drawSymbol(ctx, PLAY_SYMBOL, inVr ? 388 : 296, 330, 100, COLORS.green);
  });
  // Drawn over everything, so that no wall or crate can hide it.
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PAUSE_SIGN.size, PAUSE_SIGN.size),
    new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }));
  mesh.renderOrder = 10;
  mesh.visible = false;
  scene.add(mesh);
  return { mesh, pictures: [paint(false), paint(true)], inVr: null };
}

function placePauseSign(inVr) {
  const { mesh, pictures } = pauseSign;
  const head = headPosition(new THREE.Vector3());
  const ahead = camera.getWorldDirection(new THREE.Vector3());
  if (inVr) ahead.setY(0).normalize();
  mesh.position.copy(head).addScaledVector(ahead, PAUSE_SIGN.distance);
  if (inVr) mesh.position.y -= PAUSE_SIGN.below;
  mesh.up.copy(UP).applyQuaternion(inVr ? rig.quaternion : camera.getWorldQuaternion(tmpQ));
  mesh.lookAt(head);
  mesh.material.map = pictures[inVr ? 1 : 0];
  mesh.material.needsUpdate = true;
  mesh.visible = true;
  pauseSign.inVr = inVr;
}

// In a headset the sign stays where it is, and comes along only when you turn or walk away from it.
function updatePauseSign(inVr) {
  const toSign = headPosition(new THREE.Vector3()).sub(pauseSign.mesh.position).negate().setY(0);
  const ahead = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  const lost = inVr && (toSign.length() > PAUSE_SIGN.distance * 2 || toSign.normalize().dot(ahead) < 0.5);
  if (lost || pauseSign.inVr !== inVr) placePauseSign(inVr);
}

function startPause() {
  if (pausedAt !== null) return;
  pausedAt = performance.now() / 1000;
  keys.clear();
  drag = null;
  for (const hand of hands) hand.newGameHeld = 0;
  engineRoom.pause();
  pauseSign = pauseSign || createPauseSign();
  pauseSign.inVr = null;             // placed in the next frame
  crosshair.hidden = hint.hidden = true;
}

function endPause() {
  if (pausedAt === null) return;
  engineRoom.resume(performance.now() / 1000, pausedAt);
  pausedAt = null;
  pauseSign.mesh.visible = false;
  crosshair.hidden = hint.hidden = !playing;
}

function togglePause() {
  if (pausedAt === null) startPause();
  else endPause();
}

// ---------------------------------------------------------------- laptop controls

const laptopHolder = createHolder(camera, new THREE.Vector3(0.45, -0.38, -1), 0);
const keys = new Set();
let playing = false;
let dragToLook = false;       // used when the browser does not let the page capture the mouse
let mouseWasCaptured = false;
let drag = null;

function showMenu() {
  playing = false;
  dragToLook = false;
  drag = null;
  keys.clear();
  menu.hidden = false;
  crosshair.hidden = hint.hidden = true;
}

function startLaptop() {
  playing = true;
  menu.hidden = true;
  crosshair.hidden = hint.hidden = false;
  endPause();
}

function toggleGrab(time) {
  const object = laptopHolder.held;
  if (!object) {
    grab(laptopHolder, time);
    return;
  }
  const pad = findPad(laptopHolder);
  if (pad && pad.object) {
    // The pad is taken, so swap the two crates.
    laptopHolder.held = null;
    object.holder = null;
    const other = pad.object;
    clearPad(other);
    other.holder = laptopHolder;
    laptopHolder.held = other;
    placeOnPad(object, pad);
    return;
  }
  release(laptopHolder, new THREE.Vector3());
  if (pad) placeOnPad(object, pad);
}

// The main button: a click, or a tap on a touchpad.
function useMainButton(time) {
  if (game.room === 'engine') {
    grab(laptopHolder, time);
    return;
  }
  if (game.type.notepad && game.type.notepad.raised > 0.5) return; // it covers whatever is behind it
  const { held, target } = laptopHolder;
  if (game.type.scan && !held && !(target && target.button)) game.type.scan(camera);
  else toggleGrab();
}

// The second button: a right-click, a two-finger tap or F.
function useSecondButton() {
  if (game.room !== 'cargo') return;
  if (game.type.scan) toggleGrab();
  else throwHeld();
}

// Q and E turn the view. In the scanner puzzle they walk around the nearest box you are facing
// and keep it in view, so scanning needs no looking around while keys are held.
let circled = null;

function circleBox(side, dt) {
  if (!side) {
    circled = null;
    return;
  }
  const facing = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  const offsetFrom = (object) => new THREE.Vector3().subVectors(rig.position, object.position).setY(0);
  if (game.room === 'cargo' && game.type.scan && (!circled || circled.holder)) {
    circled = objects
      .filter((object) => !object.holder && offsetFrom(object).length() < 3.5)
      .map((object) => ({ object, facing: -offsetFrom(object).normalize().dot(facing), distance: offsetFrom(object).length() }))
      .filter((item) => item.facing > 0.7)
      .sort((a, b) => a.distance / a.facing ** 4 - b.distance / b.facing ** 4)
      .map((item) => item.object)[0] || null;
  }
  if (!circled) {
    rig.rotation.y -= side * 1.6 * dt;
    return;
  }
  const offset = offsetFrom(circled);
  const ease = 1 - Math.exp(-5 * dt);
  const distance = THREE.MathUtils.lerp(offset.length(), THREE.MathUtils.clamp(offset.length(), 1, 1.15), ease);
  const step = side * 1.4 * dt;
  const angle = Math.atan2(offset.x, offset.z) + step;
  const x = circled.position.x + Math.sin(angle) * distance;
  const z = circled.position.z + Math.cos(angle) * distance;
  if (!isBlocked(x, z)) {
    rig.position.x = x;
    rig.position.z = z;
    rig.rotation.y += step;
  }
  // Turn the short way to face the middle of its nearest side.
  const turn = Math.atan2(Math.sin(angle - rig.rotation.y), Math.cos(angle - rig.rotation.y));
  rig.rotation.y += turn * ease;
  const down = Math.atan2(circled.position.y - EYE_HEIGHT, distance - circled.size / 2);
  pitch = THREE.MathUtils.lerp(pitch, down, ease);
  camera.rotation.x = pitch;
}

function throwHeld() {
  const direction = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(THROW_SPEED);
  release(laptopHolder, direction.addScaledVector(UP, 1.5));
}

function look(dx, dy) {
  rig.rotation.y -= dx * MOUSE_SENSITIVITY;
  pitch = THREE.MathUtils.clamp(pitch - dy * MOUSE_SENSITIVITY, -1.5, 1.5);
  camera.rotation.x = pitch;
}

playButton.addEventListener('click', () => {
  playButton.blur();
  startAudio();
  if (!canvas.requestPointerLock) {
    dragToLook = true;
    startLaptop();
    return;
  }
  // A refusal is handled by the pointerlockerror event.
  const request = canvas.requestPointerLock();
  if (request && request.catch) request.catch(() => {});
});

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    mouseWasCaptured = true;
    startLaptop();
  } else if (!renderer.xr.isPresenting) {
    showMenu();
  }
});

document.addEventListener('pointerlockerror', () => {
  if (mouseWasCaptured) {
    // Browsers refuse for about a second after Esc.
    statusText.textContent = 'The browser needs a moment. Press Play again.';
  } else {
    dragToLook = true;
    startLaptop();
  }
});

document.addEventListener('mousemove', (event) => {
  if (!playing || pausedAt !== null) return;
  if (!dragToLook) {
    look(event.movementX, event.movementY);
  } else if (drag) {
    drag.moved += Math.abs(event.movementX) + Math.abs(event.movementY);
    look(event.movementX, event.movementY);
  }
});

canvas.addEventListener('mousedown', (event) => {
  if (!playing || pausedAt !== null) return;
  if (event.button === 2) useSecondButton();
  if (event.button !== 0) return;
  if (dragToLook) drag = { moved: 0 };
  else useMainButton(event.timeStamp / 1000);
});

document.addEventListener('mouseup', (event) => {
  if (event.button !== 0 || !drag) return;
  if (drag.moved < 6) useMainButton();
  drag = null;
});

canvas.addEventListener('contextmenu', (event) => event.preventDefault());

document.addEventListener('keydown', (event) => {
  if (!playing || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code === 'KeyP' && !event.repeat) togglePause();
  if (pausedAt !== null) {
    if (event.code === 'Escape' && dragToLook) showMenu();
    return;
  }
  // Keys that a running puzzle uses do nothing else, not even while they repeat.
  if (!event.repeat && engineRoom.pressKey(event.code, event.timeStamp / 1000)) keys.delete(event.code);
  else if (!(event.repeat && engineRoom.takesButtons)) keys.add(event.code);
  if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
  if (event.repeat) return;
  if (event.code === 'KeyR') resetPuzzle();
  if (event.code === 'KeyN' && !engineRoom.takesButtons) newGame();
  if (event.code === 'KeyF') useSecondButton();
  if (event.code === 'Escape' && dragToLook) showMenu();
});
document.addEventListener('keyup', (event) => {
  keys.delete(event.code);
  engineRoom.releaseKey(event.code, event.timeStamp / 1000);
});
window.addEventListener('blur', () => keys.clear());

function updateLaptop(dt) {
  if (!playing) return;
  const notepad = game.room === 'cargo' && game.type.notepad;
  crosshair.hidden = hint.hidden = Boolean(notepad) && notepad.raised > 0.5;
  const pressed = (...codes) => (codes.some((code) => keys.has(code)) ? 1 : 0);
  const right = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
  const forward = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
  circleBox(pressed('KeyE') - pressed('KeyQ'), dt);
  const length = Math.hypot(right, forward);
  if (!length) return;
  const speed = pressed('ShiftLeft', 'ShiftRight') ? RUN_SPEED : WALK_SPEED;
  movePlayer(right / length, forward / length, speed * dt);
}

// ---------------------------------------------------------------- headset controls

// Whether the button that raises the notepad is down.
function isReading() {
  if (renderer.xr.isPresenting) return hands.some((hand) => hand.reading);
  return playing && keys.has('Space');
}

const isScannerHand = (hand) => Boolean(hand.source) && hand.source.handedness !== 'left';

const hands = [0, 1].map((index) => {
  const space = renderer.xr.getController(index);
  rig.add(space);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.13), material(0x2c3950));
  body.position.z = 0.03;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), material(0xffb454));
  tip.position.z = -0.04;
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -0.05), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }),
  );
  space.add(body, tip, line);

  const hand = createHolder(space, new THREE.Vector3(0, 0, -0.2), 0.1);
  Object.assign(hand, { body, line, source: null, resetPressed: false, reading: false, newGameHeld: 0, stickDown: false, buttons: new Set() });
  // For the two buttons above the stick: whether each is down, and whether a puzzle used that press.
  Object.assign(hand, { wasDown: [false, false], taken: [false, false] });

  // The object stays held while either the grip or the trigger is down.
  const press = (button) => {
    if (pausedAt !== null) return;
    if (hand.source && engineRoom.pressController(hand.source.handedness, button, performance.now() / 1000)) {
      vibrate(hand);
      return;
    }
    const atDoorButton = hand.target && hand.target.button;
    if (button === 'trigger' && game.room === 'cargo' && game.type.scan && isScannerHand(hand) && !atDoorButton) {
      game.type.scan(space);
      vibrate(hand);
      return;
    }
    hand.buttons.add(button);
    if (grab(hand)) vibrate(hand);
  };
  const letGo = (button) => {
    hand.buttons.delete(button);
    if (hand.source) engineRoom.releaseController(hand.source.handedness, button, performance.now() / 1000);
    if (hand.buttons.size === 0) release(hand, pausedAt === null ? trailVelocity(hand) : new THREE.Vector3());
  };
  space.addEventListener('selectstart', () => press('trigger'));
  space.addEventListener('selectend', () => letGo('trigger'));
  space.addEventListener('squeezestart', () => press('grip'));
  space.addEventListener('squeezeend', () => letGo('grip'));
  space.addEventListener('connected', (event) => { hand.source = event.data; });
  space.addEventListener('disconnected', () => {
    hand.source = null;
    hand.reading = false;
    hand.buttons.clear();
    release(hand, new THREE.Vector3());
  });
  return hand;
});

function vibrate(hand) {
  const gamepad = hand.source && hand.source.gamepad;
  const actuator = gamepad && gamepad.hapticActuators && gamepad.hapticActuators[0];
  if (actuator && actuator.pulse) actuator.pulse(0.4, 40);
}

const DEAD_ZONE = 0.15;
const deadZone = (value) => (Math.abs(value) < DEAD_ZONE ? 0 : value);

// Pushing either stick in pauses the game, and goes on with it.
function checkPauseButton() {
  for (const hand of hands) {
    const gamepad = hand.source && hand.source.gamepad;
    // Button 3 of the standard WebXR layout.
    const down = Boolean(gamepad && gamepad.buttons[3] && gamepad.buttons[3].pressed);
    if (down && !hand.stickDown) {
      togglePause();
      vibrate(hand);
    }
    hand.stickDown = down;
  }
}

function updateHeadset(dt) {
  for (const hand of hands) {
    const gamepad = hand.source && hand.source.gamepad;
    if (!gamepad) continue;
    // Standard WebXR layout: axes 2 and 3 are the stick, button 4 is A or X, button 5 is B or Y.
    const x = deadZone(gamepad.axes[2] || 0);
    const y = deadZone(gamepad.axes[3] || 0);
    if (hand.source.handedness === 'left') {
      if (x || y) movePlayer(x, -y, WALK_SPEED * dt);
    } else if (x) {
      // Starts from zero at the edge of the dead zone, so that a light push turns slowly.
      turnPlayer(-Math.sign(x) * (Math.abs(x) - DEAD_ZONE) / (1 - DEAD_ZONE) * TURN_SPEED * dt);
    }
    const [lowerDown, upperDown] = [4, 5].map((i) => Boolean(gamepad.buttons[i] && gamepad.buttons[i].pressed));
    // A running puzzle takes these buttons for itself.
    const names = hand.source.handedness === 'left' ? ['X', 'Y'] : ['A', 'B'];
    [lowerDown, upperDown].forEach((down, i) => {
      if (down === hand.wasDown[i]) return;
      hand.wasDown[i] = down;
      if (!down) {
        engineRoom.releaseController(hand.source.handedness, names[i], performance.now() / 1000);
        hand.taken[i] = false;
      } else if (engineRoom.pressController(hand.source.handedness, names[i], performance.now() / 1000)) {
        hand.taken[i] = true;
        vibrate(hand);
      }
    });
    const lowerButton = lowerDown && !hand.taken[0];
    hand.reading = lowerButton && hand.source.handedness === 'left';
    const resetPressed = lowerButton && !hand.reading;
    if (resetPressed && !hand.resetPressed) resetPuzzle();
    hand.resetPressed = resetPressed;
    // A new puzzle needs a one second hold, so a stray press cannot lose your progress.
    const wasHeld = hand.newGameHeld;
    hand.newGameHeld = upperDown && !hand.taken[1] ? wasHeld + dt : 0;
    if (wasHeld < 1 && hand.newGameHeld >= 1) newGame();
  }
}

function setUpVrButton() {
  if (!navigator.xr) {
    statusText.textContent = window.isSecureContext
      ? 'No VR support in this browser. Mouse and keyboard will work.'
      : 'VR needs a secure (https) address. Mouse and keyboard will work here.';
    return;
  }
  navigator.xr.isSessionSupported('immersive-vr').then((supported) => {
    vrButton.disabled = !supported;
    statusText.textContent = supported ? 'Headset ready.' : 'No headset found. Mouse and keyboard will work.';
  }).catch((error) => {
    statusText.textContent = `The headset check failed (${error.name}). Mouse and keyboard will work.`;
  });
}

vrButton.addEventListener('click', async () => {
  vrButton.disabled = true;
  startAudio();
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    await renderer.xr.setSession(session);
  } catch (error) {
    statusText.textContent = `VR could not start: ${error.message}`;
  }
  vrButton.disabled = false;
});

renderer.xr.addEventListener('sessionstart', () => {
  release(laptopHolder, new THREE.Vector3());
  laptopHolder.target = null;
  rig.position.y = VR_LIFT;
});

renderer.xr.addEventListener('sessionend', () => {
  for (const hand of hands) {
    hand.buttons.clear();
    release(hand, new THREE.Vector3());
    hand.target = null;
  }
  rig.position.y = 0;
  placeLaptopCamera();
  resizeView();
  showMenu();
});

setUpVrButton();

// ---------------------------------------------------------------- main loop

function resizeView() {
  if (renderer.xr.isPresenting) return;
  camera.fov = 70;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resizeView);

let lastTime = null;

function frame(milliseconds) {
  const time = milliseconds / 1000;
  const dt = lastTime === null ? 0 : THREE.MathUtils.clamp(time - lastTime, 0, 0.05);
  lastTime = time;

  const inVr = renderer.xr.isPresenting;
  const holders = inVr ? hands : [laptopHolder];
  // Use this frame's head position, so that a raised notepad does not lag behind.
  if (inVr) renderer.xr.updateCamera(camera);
  if (inVr) checkPauseButton();
  if (pausedAt !== null) {
    rig.updateMatrixWorld(true);
    updatePauseSign(inVr);
    renderer.render(scene, camera);
    return;
  }
  if (inVr) updateHeadset(dt);
  else updateLaptop(dt);
  rig.updateMatrixWorld(true);

  // The door shuts behind you, so that only one room has to be drawn.
  if (game.room === 'cargo' && engineRoom.isInside(headPosition(tmpV))) enterRoom('engine');
  engineRoom.group.visible = game.room === 'engine' || cargoDoor.slide > 0;
  cargoBay.visible = game.room === 'cargo' || engineRoom.shutter < 1;

  for (const holder of holders) updateHolder(holder, dt, time);
  // Short steps keep fast throws from passing through the blocks.
  const steps = Math.ceil(dt / 0.005);
  for (let i = 0; i < steps; i++) stepPhysics(dt / steps);

  for (const hand of hands) {
    hand.body.visible = !(game.room === 'cargo' && game.type.scan && isScannerHand(hand));
    hand.line.visible = !hand.held;
    hand.line.scale.z = hand.target
      ? Math.max(0.1, hand.space.getWorldPosition(tmpV).distanceTo(hand.target.point))
      : REACH;
  }
  updateHighlights(holders);
  if (game.room === 'cargo') game.type.update(holders, dt);
  updateDoor(cargoDoor, holders, dt);
  engineRoom.update(holders, dt, inVr || playing);
  updateShadows();
  renderer.render(scene, camera);
}

// Add ?shipment=1234 to the address to replay a particular puzzle. ?puzzle=scanner picks its
// type and ?difficulty=hard its difficulty. ?room=engine starts in the engine room,
// and ?room=pistons there with its first puzzle already finished.
const options = new URLSearchParams(window.location.search);
const requested = Number(options.get('shipment'));
engineRoom.build();
setLevel(options.get('difficulty') || game.level);
setStartRoom(options.get('room') || game.startRoom);
newGame(Number.isInteger(requested) && requested > 0 ? requested : undefined, options.get('puzzle') || '');
renderer.setAnimationLoop(frame);
