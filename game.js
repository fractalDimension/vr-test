'use strict';
/* global THREE, createRandom, shuffle, createMatchPuzzle, createRoutePuzzle, traceRoute,
   createScannerPuzzle */

// ---------------------------------------------------------------- settings

// What each difficulty changes. More of anything is harder.
const LEVELS = {
  easy: {
    name: 'Easy',
    cargo: { pads: 4, exactClues: 1 },              // 3 to 6 pads; an exact clue names the pad outright
    // Where the tiles go: distances clockwise along the walls from the right of the wall ahead,
    // then heights, all in metres. They keep clear of the window, the sign and the wall ribs.
    power: { columns: [1.3, 5.6, 9.9, 13.1, 19.3, 23.9], rows: [3.05, 0.95, 0.45], tile: 0.34 },
    scanner: { boxes: 3, chunks: 0 },               // 3 to 5 boxes; no chunks means simple six-sided crystals
  },
  medium: {
    name: 'Medium',
    cargo: { pads: 5, exactClues: 1 },
    power: { columns: [1.3, 4.4, 6.2, 9.8, 12.5, 15.2, 18.8, 20.4, 23.9], rows: [3.05, 0.95, 0.45], tile: 0.34 },
    scanner: { boxes: 4, chunks: 5, sharedViews: 1 }, // sharedViews: outlines each decoy has in common
  },
  hard: {
    name: 'Hard',
    cargo: { pads: 6, exactClues: 0 },
    power: {
      columns: [1.3, 4.4, 5.7, 6.7, 9.3, 11.4, 13.6, 15.7, 18.3, 19.3, 20.4, 23.9],
      rows: [3.4, 2.95, 0.95, 0.45],
      tile: 0.32,
    },
    scanner: { boxes: 5, chunks: 6, sharedViews: 2 },
  },
};
const CRATE_SIZE = 0.32;      // metres
const EYE_HEIGHT = 1.6;       // metres, laptop mode only (the headset knows your real height)
const WALK_SPEED = 2.2;       // metres per second
const RUN_SPEED = 4;
const SNAP_TURN = Math.PI / 6;
const REACH = 7;              // how far away a crate can be grabbed, or a pad used on a laptop
const GRAVITY = 9.8;
const THROW_SPEED = 6;        // laptop mode; in VR it is your real hand speed
const MOUSE_SENSITIVITY = 0.0022;

const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- page

const menu = document.getElementById('menu');
const statusText = document.getElementById('status');
const playButton = document.getElementById('play');
const levelInputs = document.querySelectorAll('input[name="level"]');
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
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

// ---------------------------------------------------------------- cargo bay

const ROOM = { x: 4.5, z: 4, height: 3.7 };            // half width, half depth, height
const WALL = 2;                                         // thick, so nothing gets pushed out through a wall
const DOOR = { x: 2.4, width: 1.6, height: 2.2 };       // in the wall ahead, at z = -ROOM.z
const RACK = { x: -1.7, z: -ROOM.z + 0.4, height: 0.85, depth: 0.7, spacing: 0.6 };
const TABLE = { z: 0, height: 0.7, spacing: 0.5 };
const SPACE_WINDOW = { y: 1.95, z: -1.15, width: 3, height: 1.5 }; // the window, in the wall on the left

const COLORS = {
  background: '#0d1826', text: '#e8eef5', quiet: '#8fa3b8', amber: '#ffb454', green: '#4dff88', red: '#ff5a4d',
};

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05080f);
scene.add(new THREE.HemisphereLight(0xe4efff, 0x5a6472, 2.3));
const lamp = new THREE.DirectionalLight(0xffffff, 1.3);
lamp.position.set(2, 6, 4);
scene.add(lamp);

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
  scene.add(mesh);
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
  const farZ = -z - WALL * 1.5;
  const doorLeft = DOOR.x - DOOR.width / 2;
  const doorRight = DOOR.x + DOOR.width / 2;

  addBox(0x5c6878, 0, -0.1, -WALL, x * 2, 0.2, z * 2 + WALL * 2, false);          // floor
  addBox(0x65748a, 0, height + 0.5, -WALL, x * 2, 1, z * 2 + WALL * 2);           // ceiling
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
  addBox(0x39465a, 0, middle, farZ, x * 2, height, WALL);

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

function drawBoxes(list, boxMaterial) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), boxMaterial, list.length);
  list.forEach(({ color, position, half }, i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(half.x * 2, half.y * 2, half.z * 2).setPosition(position));
    mesh.setColorAt(i, new THREE.Color(color));
  });
  scene.add(mesh);
  return mesh;
}

function createTexture(width, height, paint) {
  const picture = document.createElement('canvas');
  picture.width = width;
  picture.height = height;
  paint(picture.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(picture);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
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
  scene.add(lines);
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
  scene.add(new THREE.Points(geometry, new THREE.PointsMaterial({ size: 2.5, sizeAttenuation: false, vertexColors: true })));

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
  scene.add(planet);
}

// ---------------------------------------------------------------- signs and screens

// A flat picture in the scene. Call draw() with a function that paints it.
function addPanel(width, height, pixelsPerMetre) {
  const picture = document.createElement('canvas');
  picture.width = Math.round(width * pixelsPerMetre);
  picture.height = Math.round(height * pixelsPerMetre);
  const ctx = picture.getContext('2d');
  const texture = new THREE.CanvasTexture(picture);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }));
  scene.add(mesh);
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
const helpSign = addPanel(2.2, 1.4, 320);
helpSign.mesh.position.set(ROOM.x - 0.05, 1.95, -1.1);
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
      'A or X: put everything back',
      'Hold B or Y: new puzzle',
    ].forEach((line, i) => ctx.fillText(line, 36, 126 + i * 49));
  });
}

// End of the passage, until the next room exists.
{
  const notice = addPanel(1.3, 0.6, 320);
  notice.mesh.position.set(DOOR.x, 1.5, -ROOM.z - WALL + 0.02);
  notice.draw((ctx, w) => {
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.amber;
    ctx.font = font(44, 600);
    ctx.fillText('Engine room', w / 2, 84);
    ctx.fillStyle = COLORS.text;
    ctx.font = font(32);
    ctx.fillText('Still being built', w / 2, 140);
  });
}

// ---------------------------------------------------------------- engine room door

const door = {
  open: false,
  slide: 0, // 0 is shut, 1 is fully open
  // While shut, the whole passage counts as solid.
  solid: {
    position: new THREE.Vector3(DOOR.x, DOOR.height / 2, -ROOM.z - WALL / 2),
    half: new THREE.Vector3(DOOR.width / 2, DOOR.height / 2, WALL / 2),
  },
  sign: addPanel(1.5, 0.3, 320),
  light: new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 12), new THREE.MeshBasicMaterial()),
};
door.mesh = new THREE.Mesh(new THREE.BoxGeometry(DOOR.width, DOOR.height, 0.1), material(0xa9b8cc));
{
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(DOOR.width, 0.12, 0.11), material(0x8c9db3));
  door.mesh.add(stripe);
  door.mesh.position.set(DOOR.x, DOOR.height / 2, -ROOM.z - 0.08);
  door.sign.mesh.position.set(DOOR.x, DOOR.height + 0.4, -ROOM.z + 0.03);
  door.light.position.set(DOOR.x, DOOR.height + 0.8, -ROOM.z + 0.1);

  // A soft glow around the light.
  const picture = document.createElement('canvas');
  picture.width = picture.height = 64;
  const ctx = picture.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  door.glow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(picture), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  door.glow.position.copy(door.light.position);
  scene.add(door.mesh, door.light, door.glow);
}

function setDoorOpen(open) {
  door.open = open;
  const listed = solids.indexOf(door.solid);
  if (open && listed >= 0) solids.splice(listed, 1);
  if (!open && listed < 0) solids.push(door.solid);
  const color = open ? COLORS.green : COLORS.red;
  door.light.material.color.set(color);
  door.glow.material.color.set(color);
  door.sign.draw((ctx, w, h) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.font = font(44, 600);
    ctx.fillText(open ? 'Engine room: open' : 'Engine room: locked', w / 2, h / 2);
  });
}

function updateDoor(dt) {
  door.slide = THREE.MathUtils.clamp(door.slide + (door.open ? dt : -dt) / 1.2, 0, 1);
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

const CARGO = [
  { name: 'Oxygen', color: '#7fc4ff' },
  { name: 'Food', color: '#ffc24d' },
  { name: 'Tools', color: '#ff8a70' },
  { name: 'Seeds', color: '#8fdc7a' },
  { name: 'Medicine', color: '#f2f2f2' },
  { name: 'Fabric', color: '#d6a3ff' },
  { name: 'Coolant', color: '#5fe0d0' },
  { name: 'Mail', color: '#ffa3cf' },
];

const cargoPuzzle = {
  title: 'Load the rack to open the door',
  solvedTitle: 'Cargo secured',
  hint: 'Click a crate to pick it up, then click a pad to place it · R puts crates back · N for a new puzzle · Esc for menu',
  headsetHelp: ['Hold grip or trigger: grab a crate', 'Let go over a pad: place it'],
  highlight: 0x555555,               // glow of the thing you point at
  start: { x: 0, z: 1.25 },          // within arm's reach of the table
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
      createBox(0x6d7c90, 0, TABLE.height / 2, TABLE.z, count * TABLE.spacing + 0.2, TABLE.height, 0.6),
    ];
    group.add(drawBoxes(this.solids, new THREE.MeshLambertMaterial()));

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

  create(random, { pads: count, exactClues }) {
    this.puzzle = createMatchPuzzle(count, random, exactClues);
    this.cargo = shuffle(CARGO, random).slice(0, count);
    const places = shuffle(this.objects.map((_, i) => i), random);
    this.objects.forEach((crate, i) => {
      paintCrate(crate.texture, this.cargo[i]);
      crate.home.set((places[i] - (count - 1) / 2) * TABLE.spacing, TABLE.height + CRATE_SIZE / 2, TABLE.z);
    });
  },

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
    drawScreen();
  },

  update(holders) {
    const aimed = holders.map((holder) => holder.held && findPad(holder));
    for (const pad of this.pads) {
      let color = 0x223044;
      if (pad.object) color = this.full ? 0xff5a4d : 0xffb454;
      if (aimed.includes(pad)) color = 0xffffff;
      if (game.solved) color = 0x4dff88;
      pad.plate.material.color.setHex(color);
    }
  },

  drawBody(ctx) {
    const at = this.objects.map((crate) => (crate.pad ? crate.pad.index : -1));
    this.puzzle.clues.forEach((clue, i) => {
      const y = 146 + i * 58;
      const broken = this.full && !clue.test(at);
      ctx.font = font(40, 600);
      ctx.fillStyle = broken ? COLORS.red : COLORS.quiet;
      ctx.fillText(broken ? '✗' : '•', 50, y);
      let x = 96;
      for (const part of clue.text) {
        const cargo = typeof part === 'number' ? this.cargo[part] : null;
        ctx.font = font(40, cargo ? 700 : 400);
        ctx.fillStyle = cargo ? cargo.color : COLORS.text;
        const text = cargo ? cargo.name : part;
        ctx.fillText(text, x, y);
        x += ctx.measureText(text).width;
      }
    });
  },

  getStatus() {
    if (this.full) return { text: 'Check the clues marked ✗.', color: COLORS.red };
    return { text: 'Pad 1 is on the left.', color: COLORS.quiet };
  },
};

function paintCrate(texture, { name, color }) {
  const ctx = texture.image.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 16;
  ctx.strokeRect(8, 8, 240, 240);
  ctx.fillStyle = '#16202e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(48, 700);
  ctx.fillText(name, 128, 130);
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

const POWER = {
  reach: 2.6,                        // metres; you have to walk to a tile to turn it
  doorCableHeight: 0.95,
  doorAt: WALL_AHEAD + ROOM.x + DOOR.x - DOOR.width / 2 - 0.18,
};

// A box lying along a wall, from one distance to another. out is how far it stands off the wall.
function createWallBox(color, from, to, y, height, out, depth) {
  const track = TRACKS.find(({ start, length }) => (from + to) / 2 <= start + length) || TRACKS[3];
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

const powerPuzzle = {
  title: 'Get power to the door',
  solvedTitle: 'Power restored',
  headsetHelp: ['Point and pull the trigger: turn a tile', 'Walk up to a tile to reach it'],
  hint: 'Walk up to a tile and click to turn it · Q and E to look around · R puts the tiles back · N for a new puzzle · Esc for menu',
  start: { x: 0, z: -0.5 },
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

  build({ columns, rows, tile }) {
    const { group } = this;
    this.columns = columns;
    this.rows = rows;
    const generator = createBox(0xb5782f, ROOM.x - 0.4, 0.7, -ROOM.z + 0.3, 0.7, 1.4, 0.5);
    const containers = [
      createBox(0x62b4bd, 0.1, 0.6, 0.8, 1.7, 1.2, 1.4),
      createBox(0xe08a5c, 0, 1.65, 0.85, 1.2, 0.9, 1.1),
      createBox(0x8c9fe0, -1.25, 0.45, 1, 0.9, 0.9, 0.9),
    ];
    this.solids = [generator, ...containers];
    this.furniture = [
      drawBoxes([generator], new THREE.MeshLambertMaterial()),
      drawBoxes(containers, new THREE.MeshLambertMaterial({ map: containerTexture })),
    ];
    group.add(...this.furniture);

    const label = addPanel(0.6, 0.18, 400);
    label.mesh.position.set(generator.position.x, 1.2, -ROOM.z + 0.555);
    label.draw((ctx, w, h) => {
      ctx.fillStyle = COLORS.amber;
      ctx.font = font(38, 600);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Generator', w / 2, h / 2);
    });
    group.add(label.mesh);

    // Tiles, listed row by row from the top.
    const plates = [];
    this.places = [];
    for (const y of rows) {
      for (const at of columns) {
        const plate = createWallBox(0xffffff, at - tile / 2, at + tile / 2, y, tile, 0, 0.12);
        const track = TRACKS.find(({ start, length }) => at < start + length);
        const along = new THREE.Vector3(track.along[0], 0, track.along[1]);
        const inward = new THREE.Vector3(track.inward[0], 0, track.inward[1]);
        plates.push(plate);
        this.places.push(new THREE.Matrix4().makeBasis(along, UP, inward)
          .setPosition(plate.position.clone().addScaledVector(inward, 0.06)));
      }
    }
    this.plates = drawBoxes(plates, new THREE.MeshLambertMaterial());
    group.add(this.plates);

    // One mesh for each kind of line, however many tiles there are.
    const w = tile * 0.12;
    const h = tile / 2;
    const outlines = {
      straight: [[-h, -w], [h, -w], [h, w], [-h, w]],
      corner: [[-w, h], [-w, -w], [h, -w], [h, w], [w, w], [w, h]],
    };
    this.lines = {};
    for (const [kind, points] of Object.entries(outlines)) {
      const shape = new THREE.Shape(points.map(([px, py]) => new THREE.Vector2(px, py)));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false });
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), plates.length);
      mesh.frustumCulled = false; // the tiles in it change with every puzzle
      group.add(mesh);
      this.lines[kind] = mesh;
    }

    // Cables between neighbouring tiles. Each piece remembers the tile edges it joins.
    this.cables = [];
    const add = (ends, box) => this.cables.push({ ends, box });
    const across = (ends, from, to, y) => {
      // Split at the corners of the room.
      const stops = [from, ...TRACKS.map(({ start }) => start).filter((start) => start > from && start < to), to];
      for (let i = 1; i < stops.length; i++) add(ends, createWallBox(0xffffff, stops[i - 1], stops[i], y, w * 2, 0.04, 0.05));
    };
    const upright = (ends, at, y1, y2) => add(ends, createWallBox(
      0xffffff, at - w, at + w, (y1 + y2) / 2, Math.abs(y1 - y2) + w * 2, 0.04, 0.05,
    ));
    rows.forEach((y, row) => {
      columns.forEach((at, column) => {
        const index = row * columns.length + column;
        if (column + 1 < columns.length) {
          across([[index, RIGHT], [index + 1, LEFT]], at + h, columns[column + 1] - h, y);
        }
        if (row + 1 < rows.length) {
          const from = y - h - w;
          const to = rows[row + 1] + h + w;
          if (from > to) upright([[index, 2], [index + columns.length, 0]], at, from, to);
        }
      });
      // From the generator to the first tile, and from the last tile to the door.
      const riser = RIGHT_WALL + 0.35;
      across({ cableIn: row }, riser, columns[0] - h, y);
      if (y > 1.2) upright({ cableIn: row }, riser, 1.2, y);
      const last = columns[columns.length - 1] + h;
      const drop = WALL_AHEAD + 0.5;
      if (y > 1.2) {
        across({ cableOut: row }, last, drop, y);
        upright({ cableOut: row }, drop, POWER.doorCableHeight, y);
        across({ cableOut: row }, drop, POWER.doorAt, POWER.doorCableHeight);
      } else {
        across({ cableOut: row }, last, POWER.doorAt, y);
      }
    });
  },

  create(random, { columns, rows }) {
    this.puzzle = createRoutePuzzle(columns.length, rows.length, random);
    this.firstTurns = this.puzzle.tiles.map(({ turns }) => turns);
    this.shown = [...this.firstTurns];
    // Only one row is wired to the generator, and one to the door.
    this.wired = this.cables.filter(({ ends }) => Array.isArray(ends)
      || ends.cableIn === this.puzzle.startRow || ends.cableOut === this.puzzle.endRow);
    if (this.wires) {
      this.group.remove(this.wires);
      this.wires.geometry.dispose();
      this.wires.material.dispose();
      this.wires.dispose();
    }
    this.wires = drawBoxes(this.wired.map(({ box }) => box), new THREE.MeshBasicMaterial());
    this.group.add(this.wires);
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

  hasPower(ends) {
    if (ends.cableIn !== undefined) return true;
    if (ends.cableOut !== undefined) return this.trace.complete;
    return ends.some(([index, edge]) => this.trace.reached.includes(index)
      && tileEdges(this.puzzle.tiles[index]).includes(edge));
  },

  // Redraws the tiles and cables, but only while something about them is changing.
  update(holders, dt) {
    const aimed = holders.map(({ target }) => (target && target.press ? target.index : -1));
    const aimedKey = aimed.join();
    const { tiles } = this.puzzle;
    const moving = tiles.some(({ turns }, i) => turns !== this.shown[i]);
    if (!moving && !this.changed && aimedKey === this.aimedKey) return;
    this.aimedKey = aimedKey;

    const powered = new THREE.Color(game.solved ? COLORS.green : COLORS.amber);
    const unpowered = new THREE.Color(0x9aa8ba);
    const idleCable = new THREE.Color(0x141c28);
    const counts = { straight: 0, corner: 0 };
    tiles.forEach(({ kind, turns }, i) => {
      const gap = turns - this.shown[i];
      this.shown[i] = Math.abs(gap) < 0.02 ? turns : this.shown[i] + gap * (1 - Math.exp(-22 * dt));
      const mesh = this.lines[kind];
      const slot = counts[kind]++;
      mesh.setMatrixAt(slot, tmpM.makeRotationZ(-this.shown[i] * Math.PI / 2).premultiply(this.places[i]));
      mesh.setColorAt(slot, this.trace.reached.includes(i) ? powered : unpowered);
      this.plates.setColorAt(i, new THREE.Color(aimed.includes(i) ? 0x7f9ac0 : 0x35435a));
    });
    for (const [kind, mesh] of Object.entries(this.lines)) {
      mesh.count = counts[kind];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.plates.instanceColor.needsUpdate = true;
    if (this.changed) {
      this.wired.forEach(({ ends }, i) => this.wires.setColorAt(i, this.hasPower(ends) ? powered : idleCable));
      this.wires.instanceColor.needsUpdate = true;
    }
    this.changed = false;
  },

  drawBody(ctx) {
    ctx.fillStyle = COLORS.text;
    ctx.font = font(40);
    [
      'The cables run right around the room.',
      'Turn the tiles to join up one line,',
      'from the generator beside the door',
      'to the cable below this screen.',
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
  hint: 'Click to scan · Q and E to walk around a box · F to pick up or put down a box · N for a new puzzle · Esc for menu',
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
for (const type of Object.values(puzzleTypes)) scene.add(type.group);

const game = { type: null, level: 'medium', number: 0, solved: false };

function newGame(number = 1000 + Math.floor(Math.random() * 9000), typeName = '') {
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
  if (scannerPuzzle.model) scannerPuzzle.model.visible = type === scannerPuzzle;
  objects.splice(0, objects.length, ...type.objects);
  solids.push(...type.solids, ...(type.ownContainers ? [] : containers));
  containerMesh.visible = !type.ownContainers;
  hint.textContent = type.hint;
  drawHelpSign(type.headsetHelp);

  setDoorOpen(false);
  type.create(random, settings);
  type.reset();
  moveToStart();
}

function setLevel(level) {
  if (!LEVELS[level]) return;
  game.level = level;
  for (const input of levelInputs) input.checked = input.value === level;
}

for (const input of levelInputs) {
  input.addEventListener('change', () => {
    setLevel(input.value);
    newGame();
  });
}

function resetPuzzle() {
  if (!game.solved) game.type.reset();
}

function solveGame() {
  game.solved = true;
  setDoorOpen(true);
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

    const status = game.solved ? { text: 'The engine room is open.', color: COLORS.green } : type.getStatus();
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

// The rig is the player's feet. Its turn is the body's direction in both modes.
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
  const { start } = game.type;
  rig.position.set(start.x, 0, start.z);
  Object.assign(lastFree, start);
  rig.rotation.y = 0;
  if (renderer.xr.isPresenting) {
    // Put the head at the start and face the screen, wherever the player is in the real room.
    const local = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    rig.rotation.y = Math.atan2(local.x, -local.z);
    const head = headPosition(new THREE.Vector3());
    rig.position.x += start.x - head.x;
    rig.position.z += start.z - head.z;
  } else {
    pitch = -0.05;
    camera.rotation.x = pitch;
  }
}

function isBlocked(x, z) {
  if (Math.abs(x) > ROOM.x || z > ROOM.z || z < -ROOM.z - WALL) return true;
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

function snapTurn(angle) {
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
const roomMeshes = [boxMesh, ...walls, door.mesh];

// What a hand would act on now: an object to pick up, or something to press.
function findTarget(holder) {
  if (game.solved) return null; // everything is locked in
  const origin = new THREE.Vector3().setFromMatrixPosition(holder.space.matrixWorld);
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
  raycaster.set(origin, new THREE.Vector3(0, 0, -1).transformDirection(holder.space.matrixWorld));
  if (game.type.findPress) return game.type.findPress(raycaster.ray);
  const hit = raycaster.intersectObjects([...roomMeshes, ...objects.map((item) => item.mesh)], false)[0];
  const object = hit && objects.find((item) => item.mesh === hit.object);
  return object && !object.holder ? { object, point: object.position, near: false } : null;
}

// The pad that a held crate would go onto if it were let go now.
function findPad(holder) {
  if (holder !== laptopHolder) return findNearbyPad(holder.held.position);
  // On a laptop, just look at the pad.
  raycaster.set(camera.getWorldPosition(new THREE.Vector3()), camera.getWorldDirection(new THREE.Vector3()));
  let nearest = null;
  let nearestDistance = REACH;
  for (const pad of game.type.pads) {
    const hit = raycaster.ray.intersectBox(pad.area, tmpV);
    const distance = hit ? hit.distanceTo(raycaster.ray.origin) : Infinity;
    if (distance < nearestDistance) {
      nearest = pad;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function grab(holder) {
  if (holder.held) return false;
  holder.space.updateWorldMatrix(true, false);
  const target = findTarget(holder);
  if (!target) return false;
  if (target.press) {
    target.press();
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
}

function toggleGrab() {
  const object = laptopHolder.held;
  if (!object) {
    grab(laptopHolder);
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
function useMainButton() {
  if (game.type.scan && !laptopHolder.held) game.type.scan(camera);
  else toggleGrab();
}

// The second button: a right-click, a two-finger tap or F.
function useSecondButton() {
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
  if (game.type.scan && (!circled || circled.holder)) {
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
  if (!playing) return;
  if (!dragToLook) {
    look(event.movementX, event.movementY);
  } else if (drag) {
    drag.moved += Math.abs(event.movementX) + Math.abs(event.movementY);
    look(event.movementX, event.movementY);
  }
});

canvas.addEventListener('mousedown', (event) => {
  if (!playing) return;
  if (event.button === 2) useSecondButton();
  if (event.button !== 0) return;
  if (dragToLook) drag = { moved: 0 };
  else useMainButton();
});

document.addEventListener('mouseup', (event) => {
  if (event.button !== 0 || !drag) return;
  if (drag.moved < 6) useMainButton();
  drag = null;
});

canvas.addEventListener('contextmenu', (event) => event.preventDefault());

document.addEventListener('keydown', (event) => {
  if (!playing || event.ctrlKey || event.metaKey || event.altKey) return;
  keys.add(event.code);
  if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
  if (event.repeat) return;
  if (event.code === 'KeyR') resetPuzzle();
  if (event.code === 'KeyN') newGame();
  if (event.code === 'KeyF') useSecondButton();
  if (event.code === 'Escape' && dragToLook) showMenu();
});
document.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

function updateLaptop(dt) {
  if (!playing) return;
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
  Object.assign(hand, { body, line, source: null, turned: false, resetPressed: false, newGameHeld: 0, buttons: new Set() });

  // The object stays held while either the grip or the trigger is down.
  const press = (button) => {
    if (button === 'trigger' && game.type.scan && isScannerHand(hand)) {
      game.type.scan(space);
      vibrate(hand);
      return;
    }
    hand.buttons.add(button);
    if (grab(hand)) vibrate(hand);
  };
  const letGo = (button) => {
    hand.buttons.delete(button);
    if (hand.buttons.size === 0) release(hand, trailVelocity(hand));
  };
  space.addEventListener('selectstart', () => press('trigger'));
  space.addEventListener('selectend', () => letGo('trigger'));
  space.addEventListener('squeezestart', () => press('grip'));
  space.addEventListener('squeezeend', () => letGo('grip'));
  space.addEventListener('connected', (event) => { hand.source = event.data; });
  space.addEventListener('disconnected', () => {
    hand.source = null;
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

const deadZone = (value) => (Math.abs(value) < 0.15 ? 0 : value);

function updateHeadset(dt) {
  for (const hand of hands) {
    const gamepad = hand.source && hand.source.gamepad;
    if (!gamepad) continue;
    // Standard WebXR layout: axes 2 and 3 are the stick, button 4 is A or X, button 5 is B or Y.
    const x = deadZone(gamepad.axes[2] || 0);
    const y = deadZone(gamepad.axes[3] || 0);
    if (hand.source.handedness === 'left') {
      if (x || y) movePlayer(x, -y, WALK_SPEED * dt);
    } else if (Math.abs(x) > 0.6) {
      if (!hand.turned) snapTurn(-Math.sign(x) * SNAP_TURN);
      hand.turned = true;
    } else if (Math.abs(x) < 0.3) {
      hand.turned = false;
    }
    const resetPressed = Boolean(gamepad.buttons[4] && gamepad.buttons[4].pressed);
    if (resetPressed && !hand.resetPressed) resetPuzzle();
    hand.resetPressed = resetPressed;
    // A new puzzle needs a one second hold, so a stray press cannot lose your progress.
    const wasHeld = hand.newGameHeld;
    hand.newGameHeld = gamepad.buttons[5] && gamepad.buttons[5].pressed ? wasHeld + dt : 0;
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
});

renderer.xr.addEventListener('sessionend', () => {
  for (const hand of hands) {
    hand.buttons.clear();
    release(hand, new THREE.Vector3());
    hand.target = null;
  }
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
  if (inVr) updateHeadset(dt);
  else updateLaptop(dt);
  rig.updateMatrixWorld(true);

  for (const holder of holders) updateHolder(holder, dt, time);
  // Short steps keep fast throws from passing through the blocks.
  const steps = Math.ceil(dt / 0.005);
  for (let i = 0; i < steps; i++) stepPhysics(dt / steps);

  for (const hand of hands) {
    hand.body.visible = !(game.type.scan && isScannerHand(hand));
    hand.line.visible = !hand.held;
    hand.line.scale.z = hand.target
      ? Math.max(0.1, hand.space.getWorldPosition(tmpV).distanceTo(hand.target.point))
      : REACH;
  }
  updateHighlights(holders);
  game.type.update(holders, dt);
  updateDoor(dt);
  updateShadows();
  renderer.render(scene, camera);
}

// Add ?shipment=1234 to the address to replay a particular puzzle. ?puzzle=scanner picks its
// type and ?difficulty=hard its difficulty.
const options = new URLSearchParams(window.location.search);
const requested = Number(options.get('shipment'));
setLevel(options.get('difficulty') || game.level);
newGame(Number.isInteger(requested) && requested > 0 ? requested : undefined, options.get('puzzle') || '');
renderer.setAnimationLoop(frame);
