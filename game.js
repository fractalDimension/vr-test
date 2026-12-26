'use strict';
/* global THREE */

// ---------------------------------------------------------------- settings

const EYE_HEIGHT = 1.6;       // metres, laptop mode only (the headset knows your real height)
const WALK_SPEED = 2.2;       // metres per second
const RUN_SPEED = 4;
const SNAP_TURN = Math.PI / 6;
const WORLD_RADIUS = 9;       // how far the player can walk from the centre
const REACH = 5;              // how far away an object can be grabbed
const GRAVITY = 9.8;
const THROW_SPEED = 7;        // laptop mode; in VR it is your real hand speed
const MOUSE_SENSITIVITY = 0.0022;

const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- page

const menu = document.getElementById('menu');
const statusText = document.getElementById('status');
const playButton = document.getElementById('play');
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

// ---------------------------------------------------------------- scene

const SKY = 0xf6c9a0;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 12, 45);
scene.add(new THREE.HemisphereLight(0xfff1dd, 0x6d7a5a, 2.2));
const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
sun.position.set(-4, 8, 5);
scene.add(sun);

const material = (color) => new THREE.MeshLambertMaterial({ color });

function addMesh(geometry, color, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material(color));
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return mesh;
}

// Ground, with a paved circle marking the area you can walk in.
addMesh(new THREE.CircleGeometry(60, 48), 0x8fa66b, 0, -0.02, 0).rotation.x = -Math.PI / 2;
addMesh(new THREE.CircleGeometry(WORLD_RADIUS + 0.4, 64), 0xd9c4a3, 0, 0, 0).rotation.x = -Math.PI / 2;
const grid = new THREE.PolarGridHelper(WORLD_RADIUS + 0.4, 12, 6, 64, 0xb89f7a, 0xb89f7a);
grid.position.y = 0.006;
scene.add(grid);

// Trees around the edge, drawn as two instanced meshes to stay cheap on the headset.
{
  const count = 26;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 1, 6), material(0x7a5638), count);
  const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2.6, 7), material(0x4f7a55), count);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const distance = 13 + ((i * 7) % 5) * 1.7;
    const size = 1 + ((i * 3) % 4) * 0.25;
    const x = Math.sin(angle) * distance;
    const z = Math.cos(angle) * distance;
    matrix.makeScale(size, size, size).setPosition(x, size * 0.5, z);
    trunks.setMatrixAt(i, matrix);
    matrix.setPosition(x, size * 2.2, z);
    crowns.setMatrixAt(i, matrix);
  }
  scene.add(trunks, crowns);
}

// Solid blocks: things you can put objects on and cannot walk through.
const solids = [];
function addSolid(x, z, width, height, depth, color) {
  const mesh = addMesh(new THREE.BoxGeometry(width, height, depth), color, x, height / 2, z);
  solids.push({ mesh, position: mesh.position, half: new THREE.Vector3(width / 2, height / 2, depth / 2) });
}
addSolid(0, -1.6, 1.8, 0.8, 0.7, 0x9c6b45);
addSolid(-3, -3.6, 0.7, 1.1, 0.7, 0x6f8fa8);
addSolid(0, -5, 0.7, 1.5, 0.7, 0x6f8fa8);
addSolid(3, -3.6, 0.7, 0.6, 0.7, 0x6f8fa8);

// A sign with the VR controls, because the web page is not visible inside the headset.
{
  const sign = document.createElement('canvas');
  sign.width = 1024;
  sign.height = 512;
  const ctx = sign.getContext('2d');
  ctx.fillStyle = '#1d2b45';
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = '#ffb454';
  ctx.font = '600 60px system-ui, sans-serif';
  ctx.fillText('Headset controls', 60, 100);
  ctx.fillStyle = '#f4f1ea';
  ctx.font = '42px system-ui, sans-serif';
  [
    'Left stick: move',
    'Right stick: turn',
    'Hold grip or trigger: grab',
    'Let go while swinging: throw',
    'A or X: reset the objects',
  ].forEach((line, i) => ctx.fillText(line, 60, 190 + i * 66));
  const texture = new THREE.CanvasTexture(sign);
  texture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), new THREE.MeshBasicMaterial({ map: texture }));
  board.position.set(0, 2.9, -7.5);
  scene.add(board);
  addMesh(new THREE.BoxGeometry(3.1, 1.6, 0.06), 0x7a5638, 0, 2.9, -7.54);
  addMesh(new THREE.BoxGeometry(0.1, 2.2, 0.06), 0x7a5638, -1.2, 1.1, -7.54);
  addMesh(new THREE.BoxGeometry(0.1, 2.2, 0.06), 0x7a5638, 1.2, 1.1, -7.54);
}

// ---------------------------------------------------------------- objects you can grab

const objects = [];
const shadowGeometry = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

function addObject(shape, size, color, x, y, z) {
  let geometry;
  if (shape === 'box') geometry = new THREE.BoxGeometry(size, size, size);
  if (shape === 'ball') geometry = new THREE.SphereGeometry(size / 2, 24, 16);
  if (shape === 'can') geometry = new THREE.CylinderGeometry(size / 2, size / 2, size * 1.3, 24);
  const mesh = addMesh(geometry, color, x, y, z);
  const shadow = new THREE.Mesh(shadowGeometry, new THREE.MeshBasicMaterial({
    color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false,
  }));
  scene.add(shadow);
  objects.push({
    mesh, shadow, shape, size,
    position: mesh.position,
    half: new THREE.Vector3(),       // half the size of its upright bounding box
    velocity: new THREE.Vector3(),
    spin: new THREE.Vector3(),
    home: mesh.position.clone(),
    holder: null,
  });
}

const TABLE_TOP = 0.8;
addObject('box', 0.2, 0xd9534f, -0.6, TABLE_TOP + 0.1, -1.6);
addObject('box', 0.16, 0xf0c044, -0.25, TABLE_TOP + 0.08, -1.55);
addObject('ball', 0.18, 0x4f8fd9, 0.05, TABLE_TOP + 0.09, -1.6);
addObject('can', 0.13, 0x5bb37a, 0.33, TABLE_TOP + 0.085, -1.6);
addObject('box', 0.13, 0x9b6fc4, 0.62, TABLE_TOP + 0.065, -1.55);

function resetObjects() {
  for (const object of objects) {
    if (object.holder) object.holder.held = null;
    object.holder = null;
    object.position.copy(object.home);
    object.mesh.quaternion.identity();
    object.velocity.set(0, 0, 0);
    object.spin.set(0, 0, 0);
  }
}

// ---------------------------------------------------------------- simple physics

const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();

function updateHalfSize(object) {
  const r = object.size / 2;
  if (object.shape === 'ball') {
    object.half.set(r, r, r);
    return;
  }
  const e = tmpM.makeRotationFromQuaternion(object.mesh.quaternion).elements;
  if (object.shape === 'box') {
    object.half.set(
      r * (Math.abs(e[0]) + Math.abs(e[4]) + Math.abs(e[8])),
      r * (Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9])),
      r * (Math.abs(e[2]) + Math.abs(e[6]) + Math.abs(e[10])),
    );
  } else {
    // The can's long axis is its local Y axis, matrix elements 4 to 6.
    const extent = (a) => Math.abs(a) * r * 1.3 + r * Math.sqrt(Math.max(0, 1 - a * a));
    object.half.set(extent(e[4]), extent(e[5]), extent(e[6]));
  }
}

// Turns a landed object the shortest way until it lies flat.
function settleRotation(object, dt) {
  if (object.shape === 'ball') {
    object.spin.set(object.velocity.z, 0, -object.velocity.x).divideScalar(object.size / 2);
    return;
  }
  object.spin.multiplyScalar(Math.exp(-10 * dt));
  const rotation = object.mesh.quaternion;
  let best = null;
  const axes = object.shape === 'box' ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [[0, 1, 0]];
  for (const axis of axes) {
    const direction = new THREE.Vector3(...axis).applyQuaternion(rotation);
    if (!best || Math.abs(direction.y) > Math.abs(best.y)) best = direction;
  }
  const target = best.clone();
  if (object.shape === 'can' && Math.abs(best.y) < 0.7) target.y = 0;
  else target.set(0, Math.sign(best.y) || 1, 0);
  tmpQ.setFromUnitVectors(best, target.normalize()).multiply(rotation);
  rotation.slerp(tmpQ, 1 - Math.exp(-14 * dt)).normalize();
}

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
  const bounciness = object.shape === 'ball' ? 0.6 : 0.25;
  object.velocity[axis] = speed < -0.6 ? -object.velocity[axis] * bounciness : 0;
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
  if (a.holder && b.holder) return;
  if (a.holder || b.holder) {
    const free = a.holder ? b : a;
    const direction = a.holder ? -side : side;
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
    if (!object.holder) {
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
    if (object.holder) continue;
    if (pushOutOfSolids(object)) object.landed = true;
    if (object.landed) {
      const friction = Math.exp(-(object.shape === 'ball' ? 0.8 : 7) * dt);
      object.velocity.x *= friction;
      object.velocity.z *= friction;
      settleRotation(object, dt);
    }
    // Anything thrown out of sight comes back to the table.
    if (Math.hypot(object.position.x, object.position.z) > 25) {
      object.position.copy(object.home);
      object.velocity.set(0, 0, 0);
      object.spin.set(0, 0, 0);
    }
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
rig.position.z = -0.35; // within arm's reach of the table
scene.add(rig);
let pitch = -0.2;

function placeLaptopCamera() {
  camera.position.set(0, EYE_HEIGHT, 0);
  camera.rotation.set(pitch, 0, 0);
  camera.scale.set(1, 1, 1);
}
placeLaptopCamera();

function headPosition(target) {
  return target.copy(camera.position).applyQuaternion(rig.quaternion).add(rig.position);
}

function isBlocked(x, z) {
  if (Math.hypot(x, z) > WORLD_RADIUS) return true;
  const margin = 0.25;
  return solids.some(({ position, half }) => Math.abs(x - position.x) < half.x + margin
    && Math.abs(z - position.z) < half.z + margin);
}

// Moves relative to where the player looks. Each axis is tried alone, so you slide along edges.
function movePlayer(right, forward, distance) {
  const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).applyQuaternion(rig.quaternion);
  direction.y = 0;
  if (direction.lengthSq() < 1e-6) return;
  direction.normalize();
  const dx = (direction.x * forward - direction.z * right) * distance;
  const dz = (direction.z * forward + direction.x * right) * distance;
  const head = headPosition(new THREE.Vector3());
  // Walking around your real room can put you inside a block; the stick must still get you out.
  const stuck = isBlocked(head.x, head.z);
  if (stuck || !isBlocked(head.x + dx, head.z)) {
    rig.position.x += dx;
    head.x += dx;
  }
  if (stuck || !isBlocked(head.x, head.z + dz)) rig.position.z += dz;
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
const rayTargets = [...objects, ...solids].map((item) => item.mesh);

function findTarget(holder) {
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
  if (nearest) return { object: nearest, near: true };
  raycaster.set(origin, new THREE.Vector3(0, 0, -1).transformDirection(holder.space.matrixWorld));
  const hit = raycaster.intersectObjects(rayTargets, false)[0];
  const object = hit && objects.find((item) => item.mesh === hit.object);
  return object && !object.holder ? { object, near: false } : null;
}

function grab(holder) {
  if (holder.held) return false;
  holder.space.updateWorldMatrix(true, false);
  const target = findTarget(holder);
  if (!target) return false;
  const { object } = target;
  object.holder = holder;
  holder.held = object;
  holder.pullIn = !target.near;
  holder.trail = [];
  // Remember where the object sits relative to the hand.
  object.mesh.updateMatrixWorld();
  tmpM.copy(holder.space.matrixWorld).invert().multiply(object.mesh.matrixWorld);
  tmpM.decompose(holder.offsetPosition, holder.offsetRotation, new THREE.Vector3());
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
    object.mesh.material.emissive.setHex(active ? 0x555555 : 0x000000);
  }
}

// ---------------------------------------------------------------- laptop controls

const laptopHolder = createHolder(camera, new THREE.Vector3(0, -0.12, -1), 0);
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
  if (laptopHolder.held) release(laptopHolder, new THREE.Vector3());
  else grab(laptopHolder);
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
  if (event.button === 2) throwHeld();
  if (event.button !== 0) return;
  if (dragToLook) drag = { moved: 0 };
  else toggleGrab();
});

document.addEventListener('mouseup', (event) => {
  if (event.button !== 0 || !drag) return;
  if (drag.moved < 6) toggleGrab();
  drag = null;
});

canvas.addEventListener('contextmenu', (event) => event.preventDefault());

document.addEventListener('keydown', (event) => {
  if (!playing || event.ctrlKey || event.metaKey || event.altKey) return;
  keys.add(event.code);
  if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
  if (event.repeat) return;
  if (event.code === 'KeyR') resetObjects();
  if (event.code === 'KeyF') throwHeld();
  if (event.code === 'Escape' && dragToLook) showMenu();
});
document.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

function updateLaptop(dt) {
  if (!playing) return;
  const pressed = (...codes) => (codes.some((code) => keys.has(code)) ? 1 : 0);
  const right = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
  const forward = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
  const length = Math.hypot(right, forward);
  if (!length) return;
  const speed = pressed('ShiftLeft', 'ShiftRight') ? RUN_SPEED : WALK_SPEED;
  movePlayer(right / length, forward / length, speed * dt);
}

// ---------------------------------------------------------------- headset controls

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

  const hand = createHolder(space, new THREE.Vector3(0, 0, -0.12), 0.1);
  Object.assign(hand, { line, source: null, turned: false, resetPressed: false, buttons: new Set() });

  // The object stays held while either the grip or the trigger is down.
  const press = (button) => {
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
    // Standard WebXR layout: axes 2 and 3 are the stick, button 4 is A or X.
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
    if (resetPressed && !hand.resetPressed) resetObjects();
    hand.resetPressed = resetPressed;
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
    hand.line.visible = !hand.held;
    hand.line.scale.z = hand.target
      ? Math.max(0.1, hand.space.getWorldPosition(tmpV).distanceTo(hand.target.object.position))
      : REACH;
  }
  updateHighlights(holders);
  updateShadows();
  renderer.render(scene, camera);
}

renderer.setAnimationLoop(frame);
