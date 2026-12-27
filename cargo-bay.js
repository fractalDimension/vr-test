'use strict';
/* global THREE, ROOM, WALL, DOOR, SPACE_WINDOW, SHELVES, STACK, SCANNER, PEDESTAL, RACK, POWER, ROUTE_STACK, containers,
   cargoBay, cargoDoor, createGlowTexture, createShell, Parts, createStationMaterial, bayLook, PAINT, at, lying, sideways,
   placed, drawCopies, wallFeatures, wearDoor, wallPoint */

// What the cargo bay looks like. game.js has a plain box for everything that blocks the way or can
// be pointed at. Those stay, unseen, because they are quick to test against; this file puts the
// worn metal in their place. Loaded before game.js, which calls bay.build() once everything exists.

const BAY_LAMPS = { length: 1.3, y: 3.36, places: [[-1.8, -2.1], [1.8, -2.1], [-1.8, 0.1], [-1.8, 2.2], [1.8, 2.2]], broken: [1.8, 0.1] };
const RIB_PLACES = [-3.2, 0.9, 3.2]; // along both side walls
const BOX_PAINT = { teal: 0x3f7378, rust: 0x8a5236, blue: 0x565f8c };
// The colours of the plain boxes, and what they become.
const REPAINT = { 0x62b4bd: BOX_PAINT.teal, 0xe08a5c: BOX_PAINT.rust, 0x8c9fe0: BOX_PAINT.blue };

// The places of the walls, seen from inside: x runs to the right, y up and z into the room.
const wallPlaces = () => ({
  ahead: new THREE.Matrix4().makeTranslation(0, 0, -ROOM.z),
  back: new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, ROOM.z),
  left: new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(-ROOM.x, 0, 0),
  right: new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(ROOM.x, 0, 0),
});

function createBayShell(walls) {
  const { addChart, addFace, build } = createShell();
  const tone = new THREE.Color(0.82, 0.93, 1); // above 1 would glow
  const dim = new THREE.Color(0.6, 0.66, 0.72);
  const chartFrom = (x, y, width, height, a, b, d) => addChart(x, y, width, height, a, b.clone().sub(a), d.clone().sub(a));
  const metres = (chart, shift = 0) => (_, u, v) => [u * chart.right.length() / 2 + shift, v * chart.up.length() / 2 + shift];

  // A wall, with at most one opening: from and to along it, then its bottom and top.
  const addWall = (name, half, x, y, width, opening) => {
    const spot = (px, py) => new THREE.Vector3(px, py, 0).applyMatrix4(walls[name]);
    const chart = chartFrom(x, y, width, 210, spot(-half, 0), spot(half, 0), spot(-half, ROOM.height));
    const textureAt = metres(chart, half === ROOM.x ? 0.25 : 0);
    const add = (x1, x2, y1, y2) => {
      if (x2 > x1 && y2 > y1) addFace('plates', chart, [spot(x1, y1), spot(x2, y1), spot(x2, y2), spot(x1, y2)], textureAt, tone);
    };
    if (!opening) {
      add(-half, half, 0, ROOM.height);
      return;
    }
    const { from, to, bottom, top } = opening;
    add(-half, from, 0, ROOM.height);
    add(to, half, 0, ROOM.height);
    add(from, to, 0, bottom);
    add(from, to, top, ROOM.height);
  };
  const sill = SPACE_WINDOW.y - SPACE_WINDOW.height / 2;
  const lintel = SPACE_WINDOW.y + SPACE_WINDOW.height / 2;
  const [doorLeft, doorRight] = [DOOR.x - DOOR.width / 2, DOOR.x + DOOR.width / 2];
  const [far, near] = [SPACE_WINDOW.z - SPACE_WINDOW.width / 2, SPACE_WINDOW.z + SPACE_WINDOW.width / 2];
  addWall('ahead', ROOM.x, 0, 456, 512, { from: doorLeft, to: doorRight, bottom: 0, top: DOOR.height });
  addWall('back', ROOM.x, 512, 456, 512);
  addWall('left', ROOM.z, 0, 666, 456, { from: -near, to: -far, bottom: sill, top: lintel });
  addWall('right', ROOM.z, 512, 666, 456);

  // The floor and the ceiling. The ceiling needs less detail.
  const { x, z, height } = ROOM;
  const point = (px, py, pz) => new THREE.Vector3(px, py, pz);
  const addFlat = (name, chart, corners, shade, shift) => addFace(name, chart, corners, metres(chart, shift), shade);
  const ground = [point(-x, 0, z), point(x, 0, z), point(x, 0, -z), point(-x, 0, -z)];
  addFlat('floor', chartFrom(0, 0, 512, 456, ground[0], ground[1], ground[3]), ground, tone, 0.25);
  const top = [point(-x, height, -z), point(x, height, -z), point(x, height, z), point(-x, height, z)];
  addFlat('plates', chartFrom(512, 0, 256, 228, top[0], top[1], top[3]), top, dim, 0);

  // The passage behind the door, and the sides of the window's opening.
  const end = -z - WALL;
  const passage = [
    ['plates', point(doorLeft, 0, -z), point(doorLeft, 0, end), point(doorLeft, DOOR.height, end), point(doorLeft, DOOR.height, -z)],
    ['plates', point(doorRight, 0, end), point(doorRight, 0, -z), point(doorRight, DOOR.height, -z), point(doorRight, DOOR.height, end)],
    ['floor', point(doorLeft, 0, -z), point(doorRight, 0, -z), point(doorRight, 0, end), point(doorLeft, 0, end)],
    ['plates', point(doorLeft, DOOR.height, end), point(doorRight, DOOR.height, end), point(doorRight, DOOR.height, -z), point(doorLeft, DOOR.height, -z)],
  ];
  const outer = -x - 0.26;
  const reveals = [
    [point(-x, sill, near), point(-x, sill, far), point(outer, sill, far), point(outer, sill, near)],
    [point(outer, lintel, near), point(outer, lintel, far), point(-x, lintel, far), point(-x, lintel, near)],
    [point(outer, sill, far), point(-x, sill, far), point(-x, lintel, far), point(outer, lintel, far)],
    [point(-x, sill, near), point(outer, sill, near), point(outer, lintel, near), point(-x, lintel, near)],
  ];
  passage.forEach(([name, ...corners], i) => {
    addFlat(name, chartFrom(i * 128, 880, 128, 128, corners[0], corners[1], corners[3]), corners, tone, 0);
  });
  reveals.forEach((corners, i) => {
    addFlat('plates', chartFrom(512 + i * 128, 880, 128, 32, corners[0], corners[1], corners[3]), corners, tone, 0.1);
  });
  return build(bayLook);
}

// ---------------------------------------------------------------- parts

// A pipe through a list of corners, with bends between straight runs.
function addPipe(parts, color, corners, radius, { bend = 0.2, sides = 10, flanges = 0 } = {}) {
  const points = corners.map((corner) => new THREE.Vector3(...corner));
  let from = points[0];
  for (let i = 1; i < points.length; i++) {
    const last = i === points.length - 1;
    const way = points[i].clone().sub(points[i - 1]).normalize();
    const to = last ? points[i] : points[i].clone().addScaledVector(way, -bend);
    parts.bar(color, from.toArray(), to.toArray(), radius, sides);
    const length = from.distanceTo(to);
    for (let k = 0; k < flanges && length > 1; k++) {
      const middle = from.clone().lerp(to, (k + 0.5) / flanges);
      parts.bar(PAINT.steel, middle.clone().addScaledVector(way, -0.022).toArray(), middle.clone().addScaledVector(way, 0.022).toArray(), radius + 0.022, 12);
      for (const side of [-1, 1]) {
        const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way));
        const ring = new THREE.RingGeometry(radius * 0.9, radius + 0.022, 12).rotateX(-side * Math.PI / 2).translate(0, side * 0.022, 0);
        parts.shape(PAINT.steel, turn.setPosition(middle), ring, 0.2, 0.2);
      }
    }
    if (last) break;
    const next = points[i + 1].clone().sub(points[i]).normalize();
    const after = points[i].clone().addScaledVector(next, bend);
    const elbow = [0, 0.25, 0.5, 0.75, 1].map((t) => (
      to.clone().multiplyScalar((1 - t) ** 2).addScaledVector(points[i], 2 * t * (1 - t)).addScaledVector(after, t * t).toArray()
    ));
    parts.tube(color, elbow, radius, { sides, pieces: 6 });
    from = after;
  }
}

// A freight container: ribbed steel sheets in a frame, with heavy corners and the bars of its door.
function addContainerParts(parts, { color, position, half }) {
  const paint = REPAINT[color];
  const [w, h, d] = [half.x * 2, half.y * 2, half.z * 2];
  parts.base = at(position.x, position.y, position.z);
  const tone = new THREE.Color(paint);
  const shift = position.x * 0.37 + position.z * 0.21;

  // One sheet, facing z in its own place.
  const sheet = (matrix, width, height) => {
    const whole = parts.base.clone().multiply(matrix);
    const count = Math.max(3, Math.round(width / 0.13));
    const pitch = width / count;
    const deep = 0.026;
    const line = [];
    for (let i = 0; i < count; i++) for (const [t, z] of [[0, 0], [0.32, 0], [0.5, -deep], [0.82, -deep]]) line.push([(i + t) * pitch - width / 2, z]);
    line.push([width / 2, 0]);
    const rows = Math.max(1, Math.ceil(height / 0.4));
    const turn = new THREE.Matrix3().getNormalMatrix(whole);
    for (let i = 1; i < line.length; i++) {
      const [[x1, z1], [x2, z2]] = [line[i - 1], line[i]];
      const normal = new THREE.Vector3(z1 - z2, 0, x2 - x1).applyMatrix3(turn).normalize();
      const start = parts.position.length / 3;
      for (let row = 0; row <= rows; row++) {
        const y = (row / rows - 0.5) * height;
        for (const [x, z] of [[x1, z1], [x2, z2]]) parts.corner(new THREE.Vector3(x, y, z).applyMatrix4(whole), normal, x + shift, y + shift, tone);
      }
      for (let row = 0; row < rows; row++) {
        const k = start + row * 2;
        parts.index.push(k, k + 1, k + 3, k, k + 3, k + 2);
      }
    }
  };
  const inset = 0.02;
  sheet(at(0, 0, half.z - inset), w - 0.1, h - 0.1);
  sheet(new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -half.z + inset), w - 0.1, h - 0.1);
  sheet(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(half.x - inset, 0, 0), d - 0.1, h - 0.1);
  sheet(new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-half.x + inset, 0, 0), d - 0.1, h - 0.1);
  sheet(new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, half.y - 0.004, 0), w - 0.1, d - 0.1);

  const post = 0.075;
  const [x, y, z] = [half.x - post / 2, half.y - post / 2, half.z - post / 2];
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      parts.box(paint, at(a * x, 0, b * z), post, h - 0.02, post, { bevel: 0.01, piece: 0.3, worn: 1.35 });
      parts.box(paint, at(0, a * y, b * z), w - 0.02, post, post, { bevel: 0.01, piece: 0.3, worn: 1.35 });
      parts.box(paint, at(a * x, b * y, 0), post, post, d - 0.02, { bevel: 0.01, piece: 0.3, worn: 1.35 });
      for (const c of [-1, 1]) parts.box(paint, at(a * (half.x - 0.055), b * (half.y - 0.045), c * (half.z - 0.055)), 0.116, 0.095, 0.116, { bevel: 0.012, worn: 1.5 });
    }
  }
  for (const side of [-1, 1]) {
    for (const px of [-0.22, 0.22]) {
      parts.bar(PAINT.steel, [px * w, -half.y + 0.05, side * (half.z - 0.004)], [px * w, half.y - 0.05, side * (half.z - 0.004)], 0.013, 6);
      for (const py of [-0.3, 0.3]) parts.box(PAINT.dark, at(px * w, py * h, side * (half.z - 0.01)), 0.07, 0.04, 0.03, { bevel: 0.004 });
    }
  }
}

function addBayStructure(parts, walls) {
  // Steel beams up the side walls and across the ceiling.
  for (const name of ['left', 'right']) {
    for (const place of RIB_PLACES) {
      parts.base = walls[name].clone().multiply(at(name === 'left' ? -place : place, 0, 0));
      parts.box(PAINT.frame, at(0, ROOM.height / 2, 0.025), 0.26, ROOM.height, 0.05);
      parts.box(PAINT.dark, at(0, ROOM.height / 2, 0.08), 0.09, ROOM.height, 0.08);
      parts.box(PAINT.frame, at(0, ROOM.height / 2, 0.14), 0.22, ROOM.height, 0.035);
      parts.box(PAINT.frame, at(0, 0.09, 0.085), 0.3, 0.18, 0.17, { bevel: 0.014 });
      for (const y of [0.4, 1.6, 2.8]) for (const x of [-0.075, 0.075]) parts.disc(PAINT.steel, lying(x, y, 0.162), 0.013, 0.014, 6);
      parts.box(PAINT.frame, at(0, 3.45, 0.19).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 4)), 0.12, 0.05, 0.42);
    }
  }
  parts.base = new THREE.Matrix4();
  for (const z of RIB_PLACES) {
    parts.box(PAINT.frame, at(0, 3.675, z), ROOM.x * 2, 0.04, 0.2, { piece: 0.5 });
    parts.box(PAINT.dark, at(0, 3.62, z), ROOM.x * 2, 0.1, 0.05, { piece: 0.5 });
    parts.box(PAINT.frame, at(0, 3.565, z), ROOM.x * 2, 0.03, 0.17, { piece: 0.5 });
  }
  for (const x of [-3.1, 3.1]) parts.box(PAINT.dark, at(x, 3.66, 0), 0.09, 0.07, ROOM.z * 2, { piece: 0.5 });

  // Skirting.
  const addSkirting = (name, from, to) => {
    parts.base = walls[name];
    parts.box(PAINT.dark, at((from + to) / 2, 0.15, 0.03), to - from, 0.3, 0.06, { bevel: 0.012 });
    parts.box(PAINT.frame, at((from + to) / 2, 0.285, 0.035), to - from, 0.03, 0.07, { bevel: 0.006 });
  };
  const frameLeft = DOOR.x - DOOR.width / 2 - 0.18;
  addSkirting('ahead', -ROOM.x, frameLeft);
  addSkirting('ahead', DOOR.x + DOOR.width / 2 + 0.18, ROOM.x);
  addSkirting('back', -ROOM.x, ROOM.x);
  addSkirting('left', -ROOM.z, ROOM.z);
  addSkirting('right', -ROOM.z, ROOM.z);

  // The frame of the door.
  parts.base = walls.ahead;
  for (const side of [-1, 1]) {
    parts.box(PAINT.pale, at(DOOR.x + side * (DOOR.width / 2 + 0.09), DOOR.height / 2, 0.045), 0.18, DOOR.height, 0.1, { bevel: 0.012 });
    for (const y of [0.15, 1.1, 2]) parts.disc(PAINT.steel, lying(DOOR.x + side * (DOOR.width / 2 + 0.15), y, 0.1), 0.012, 0.012, 6);
  }
  parts.box(PAINT.pale, at(DOOR.x, DOOR.height + 0.09, 0.045), DOOR.width + 0.37, 0.18, 0.1, { bevel: 0.012 });
  parts.box(PAINT.dark, at(DOOR.x, 0.004, -0.09), DOOR.width, 0.02, 0.2);
  // A bracket for the lamp above it.
  parts.lathe(PAINT.dark, lying(DOOR.x, DOOR.height + 0.5, 0), [[0.19, 0], [0.19, 0.03], [0.15, 0.06], [0.135, 0.06]], 24);

  // The window: a heavy bolted frame with one bar across the glass.
  parts.base = walls.left.clone().multiply(at(-SPACE_WINDOW.z, SPACE_WINDOW.y, 0));
  const [w, h] = [SPACE_WINDOW.width / 2, SPACE_WINDOW.height / 2];
  for (const side of [-1, 1]) {
    parts.box(PAINT.case, at(0, side * (h + 0.02), 0.01), w * 2 + 0.2, 0.12, 0.13, { bevel: 0.018 });
    parts.box(PAINT.case, at(side * (w + 0.02), 0, 0.01), 0.12, h * 2, 0.13, { bevel: 0.018 });
    for (let i = 0; i < 8; i++) parts.disc(PAINT.steel, lying((i - 3.5) * w * 0.27, side * (h + 0.025), 0.078), 0.017, 0.014, 6);
    for (const y of [-0.4, 0, 0.4]) parts.disc(PAINT.steel, lying(side * (w + 0.025), y, 0.078), 0.017, 0.014, 6);
    parts.box(PAINT.dark, at(0, side * (h - 0.03), -0.17), w * 2, 0.06, 0.06);
    parts.box(PAINT.dark, at(side * (w - 0.03), 0, -0.17), 0.06, h * 2, 0.06);
  }
  parts.box(PAINT.case, at(-0.5, 0, -0.15), 0.07, h * 2, 0.08, { bevel: 0.012 });

  // Frames around the two screens.
  const addFrame = (name, x, y, width, height) => {
    parts.base = walls[name].clone().multiply(at(x, y, 0));
    parts.box(PAINT.dark, at(0, 0, 0.022), width + 0.02, height + 0.02, 0.044);
    for (const side of [-1, 1]) {
      parts.box(PAINT.case, at(0, side * (height / 2 + 0.018), 0.04), width + 0.1, 0.05, 0.08, { bevel: 0.01 });
      parts.box(PAINT.case, at(side * (width / 2 + 0.023), 0, 0.04), 0.05, height, 0.08, { bevel: 0.01 });
      for (const end of [-1, 1]) parts.disc(PAINT.steel, lying(side * (width / 2 + 0.023), end * (height / 2 + 0.018), 0.082), 0.011, 0.01, 6);
    }
  };
  addFrame('ahead', RACK.x, 2.4, 3.2, 1.8);
  addFrame('right', -1.1, 2.05, 2.2, 1.3);
}

function addBayPipes(parts, walls) {
  // Everything hangs above 2.7 metres, clear of the screens and of the power channels.
  const [x, z] = [ROOM.x, ROOM.z];
  parts.base = new THREE.Matrix4();
  addPipe(parts, PAINT.pipe, [[-x + 0.16, 3.7, -z + 0.3], [-x + 0.16, 3.2, -z + 0.3], [-x + 0.16, 3.2, z - 0.16], [x - 0.16, 3.2, z - 0.16], [x - 0.16, 3.2, -z + 0.3], [x - 0.16, 3.7, -z + 0.3]], 0.075, { flanges: 3, sides: 12 });
  addPipe(parts, PAINT.steel, [[-x + 0.12, 3.7, -z + 0.55], [-x + 0.12, 2.98, -z + 0.55], [-x + 0.12, 2.98, z - 0.12], [x - 0.12, 2.98, z - 0.12], [x - 0.12, 2.98, -z + 0.55], [x - 0.12, 3.7, -z + 0.55]], 0.042, { flanges: 2 });
  addPipe(parts, PAINT.steel, [[-x + 0.06, 3.7, -z + 0.75], [-x + 0.06, 3.36, -z + 0.75], [-x + 0.06, 3.36, z - 0.06], [x - 0.06, 3.36, z - 0.06], [x - 0.06, 3.36, -z + 0.75], [x - 0.06, 3.7, -z + 0.75]], 0.02, { sides: 6 });
  addPipe(parts, PAINT.pipe, [[-x + 0.3, 3.47, -z + 0.1], [x - 0.3, 3.47, -z + 0.1]], 0.05, { flanges: 4 });
  // Brackets.
  for (const [name, spots] of [['back', [-3.6, -1.8, 0, 1.8, 3.6]], ['left', [-2.2, 2]], ['right', [-2.2, 2]]]) {
    parts.base = walls[name];
    for (const along of spots) {
      parts.box(PAINT.dark, at(along, 3.1, 0.02), 0.09, 0.55, 0.04);
      parts.box(PAINT.dark, at(along, 3.1, 0.14), 0.05, 0.03, 0.24);
      parts.box(PAINT.dark, at(along, 2.92, 0.1), 0.05, 0.03, 0.18);
    }
  }

  // An air duct down the middle of the ceiling, in bolted lengths.
  parts.base = new THREE.Matrix4();
  for (let i = 0; i < 5; i++) {
    const middle = -3.2 + i * 1.6;
    parts.box(PAINT.case, at(0, 3.38, middle), 0.62, 0.32, 1.56, { bevel: 0.02, piece: 0.3 });
    for (const side of [-1, 1]) parts.box(PAINT.frame, at(0, 3.38, middle + side * 0.775), 0.7, 0.4, 0.028, { bevel: 0.006 });
    if (i % 2) continue;
    parts.box(PAINT.black, at(0, 3.218, middle), 0.4, 0.006, 0.7, { bevel: 0 });
    for (let k = 0; k < 7; k++) parts.box(PAINT.frame, at(0, 3.212, middle - 0.3 + k * 0.1).multiply(new THREE.Matrix4().makeRotationX(0.6)), 0.42, 0.008, 0.06, { bevel: 0.002 });
  }

  // Cables that sag between the ceiling's beams.
  const hangs = [-4, ...RIB_PLACES, 4];
  [-2.6, -0.75, 0.8, 2.5, 3.6].forEach((across, i) => {
    for (let k = 1; k < hangs.length; k++) {
      const [from, to] = [hangs[k - 1], hangs[k]];
      const drop = 0.05 + 0.055 * (to - from) * (1 + (i * 3 + k) % 3 * 0.4);
      const middle = (t) => [across + 0.05 * Math.sin(i + k + t * 3), 3.55 - drop * 4 * t * (1 - t), from + (to - from) * t];
      parts.tube(PAINT.rubber, [0, 0.25, 0.5, 0.75, 1].map(middle), i % 2 ? 0.012 : 0.018, { sides: 5, pieces: 10 });
    }
  });

  // The lamps, in housings under the ceiling. One hangs by one end.
  const { length, y, places, broken } = BAY_LAMPS;
  for (const place of [...places, broken]) {
    parts.base = at(place[0], y, place[1]).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
    const loose = place === broken;
    for (const end of loose ? [-1] : [-1, 1]) parts.bar(PAINT.steel, [end * 0.5, 0.06, 0], [end * 0.5, 0.34, 0], 0.01, 6);
    if (loose) {
      parts.base.multiply(at(-0.5, 0.1, 0)).multiply(new THREE.Matrix4().makeRotationZ(-0.22)).multiply(at(0.5, -0.1, 0));
      parts.bar(PAINT.steel, [-length / 2 + 0.05, 0, 0], [length / 2 - 0.05, 0, 0], 0.018);
      parts.tube(PAINT.rubber, [[length / 2, 0.06, 0], [length / 2 + 0.1, -0.12, 0.03], [length / 2 + 0.04, -0.3, 0]], 0.008, { sides: 5, pieces: 8 });
    }
    parts.box(PAINT.dark, at(0, 0.065, 0), length + 0.14, 0.05, 0.24);
    for (const z_ of [-1, 1]) parts.box(PAINT.dark, at(0, 0.035, z_ * 0.12), length + 0.14, 0.08, 0.014);
    for (const end of [-1, 1]) parts.box(PAINT.dark, at(end * (length / 2 + 0.035), 0, 0), 0.05, 0.1, 0.22);
  }
}

// What hangs lower on the walls. It is left out of the power puzzle, whose channels need the space.
function addBayClutter(parts, walls) {
  parts.base = walls.back;
  wallFeatures.risers(parts, 2.1, [PAINT.pipe, PAINT.steel, PAINT.pipe]);
  wallFeatures.access(parts, 0.75, 1.3);
  wallFeatures.torn(parts, -0.85, 1.55);
  wallFeatures.vent(parts, -2.25, 2.1);
  parts.base = walls.left;
  wallFeatures.risers(parts, -1.75, [PAINT.pipe, PAINT.steel]);
  parts.base = walls.right;
  wallFeatures.junction(parts, -2.75, 1.45);
  wallFeatures.vent(parts, 2.05, 2.15, true);
  parts.base = walls.ahead;
  wallFeatures.junction(parts, 0.5, 1.45);
  wallFeatures.risers(parts, 3.95, [PAINT.steel, PAINT.pipe]);
}

// Shelves of thick sheet on welded frames, in the exact places of the plain ones.
function addShelfParts(parts) {
  parts.base = new THREE.Matrix4();
  for (const { position, half } of SHELVES) {
    const place = at(position.x, position.y, position.z);
    const upright = half.y > half.z;
    if (!upright) {
      parts.box(PAINT.case, place, half.x * 2, half.y * 2, half.z * 2, { bevel: 0.012, piece: 0.2 });
      const front = Math.sign(-position.x) * (half.x - 0.012);
      parts.box(PAINT.frame, place.clone().multiply(at(front, -0.045, 0)), 0.024, 0.05, half.z * 2 - 0.13, { bevel: 0.005 });
      continue;
    }
    for (const side of [-1, 1]) parts.box(PAINT.frame, place.clone().multiply(at(side * (half.x - 0.03), 0, 0)), 0.06, half.y * 2, 0.06, { bevel: 0.008, piece: 0.2 });
    parts.box(PAINT.dark, place, half.x * 2 - 0.08, half.y * 2 - 0.06, 0.012, { bevel: 0.002, piece: 0.2 });
    for (const y of [-0.6, 0, 0.6]) for (const side of [-1, 1]) parts.disc(PAINT.steel, place.clone().multiply(lying(side * (half.x - 0.03), y * half.y, 0)), 0.013, 0.072, 6);
  }
}

// The generator's cage, around the glowing core that game.js draws.
function addGeneratorParts(parts) {
  const { x, z } = POWER.generator;
  const outletY = wallPoint(POWER.outlet)[1];
  parts.base = at(x, 0, z);
  parts.lathe(PAINT.dark, at(0, 0, 0), [[0.46, 0], [0.46, 0.05], [0.42, 0.07], [0.42, 0.34], [0.45, 0.36], [0.45, 0.4], [0.37, 0.42], [0.36, 0.48], [0.22, 0.48]], 32);
  parts.lathe(PAINT.case, at(0, 0, 0), [[0.2, 1.56], [0.36, 1.56], [0.38, 1.58], [0.38, 1.63], [0.3, 1.66], [0.25, 1.67], [0.25, 1.75], [0.18, 1.78], [0.11, 1.78], [0.11, 1.85], [0, 1.86]], 32);
  for (const y of [0.72, 1.02, 1.32]) parts.lathe(PAINT.dark, at(0, y, 0), [[0.29, -0.03], [0.335, -0.03], [0.34, 0], [0.335, 0.03], [0.29, 0.03], [0.285, 0], [0.29, -0.03]], 32);
  for (let i = 0; i < 6; i++) {
    const angle = (i + 0.5) / 6 * Math.PI * 2;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    parts.bar(PAINT.steel, [dx * 0.31, 0.44, dz * 0.31], [dx * 0.31, 1.6, dz * 0.31], 0.022, 8);
    parts.disc(PAINT.steel, at(dx * 0.31, 1.645, dz * 0.31), 0.032, 0.03, 6);
    parts.disc(PAINT.steel, at(dx * 0.44, 0.075, dz * 0.44), 0.018, 0.024, 6);
  }
  for (let i = 0; i < 16; i++) {
    const angle = i / 16 * Math.PI * 2;
    if (Math.abs(angle - Math.PI / 2) < 0.7) continue; // the label goes here
    const fin = new THREE.Matrix4().makeRotationY(-angle).multiply(at(0.43, 0.21, 0));
    parts.box(PAINT.frame, fin, 0.04, 0.24, 0.018, { bevel: 0.003 });
  }
  // The pipe that feeds the wall.
  const reach = ROOM.x - x;
  parts.bar(PAINT.steel, [0.3, outletY, 0], [reach, outletY, 0], 0.07, 14);
  parts.disc(PAINT.dark, sideways(0.35, outletY, 0), 0.11, 0.08, 16);
  parts.disc(PAINT.dark, sideways(reach - 0.03, outletY, 0), 0.12, 0.06, 16);
}

// A stand to put something on: a column with a foot, a worn top and grooves in its sides.
function addStand(parts, x, z, width, height, depth) {
  parts.base = at(x, 0, z);
  parts.box(PAINT.dark, at(0, 0.04, 0), width, 0.08, depth, { bevel: 0.014 });
  parts.box(PAINT.case, at(0, height / 2, 0), width - 0.07, height - 0.06, depth - 0.07, { bevel: 0.014, piece: 0.2 });
  parts.box(PAINT.frame, at(0, height - 0.03, 0), width, 0.06, depth, { bevel: 0.012 });
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) parts.box(PAINT.frame, at(side * (width / 2 - 0.045), height / 2, end * (depth / 2 - 0.045)), 0.05, height - 0.12, 0.05, { bevel: 0.008, piece: 0.2 });
    for (let i = 0; i < 3; i++) parts.box(PAINT.black, at(0, height * 0.3 + i * 0.05, side * (depth / 2 - 0.036)), width * 0.45, 0.02, 0.008, { bevel: 0.002 });
  }
}

// ---------------------------------------------------------------- the cargo bay

const bay = {
  sets: {},                          // what is only there for some puzzles
  baking: null,                      // for tools/bake-light.js
  needsPhotograph: false,

  build() {
    bayLook.setUp(new THREE.Vector3(), new THREE.Vector3(-ROOM.x - 0.3, SPACE_WINDOW.y, SPACE_WINDOW.z));
    const walls = wallPlaces();
    const { shell, charts } = createBayShell(walls);
    cargoBay.add(...shell);

    const metal = createStationMaterial('metal', 'baked', 0xffffff, { look: bayLook });
    const addSet = (name, fill) => {
      const parts = new Parts(name, bayLook);
      fill(parts);
      const mesh = new THREE.Mesh(parts.build(), metal);
      cargoBay.add(mesh);
      this.sets[name] = mesh;
    };
    addSet('structure', (parts) => {
      addBayStructure(parts, walls);
      addBayPipes(parts, walls);
    });
    addSet('clutter', (parts) => {
      addBayClutter(parts, walls);
      for (const box of containers) addContainerParts(parts, box);
    });
    addSet('cargo', (parts) => {
      addShelfParts(parts);
      for (const box of STACK) addContainerParts(parts, box);
    });
    addSet('power', (parts) => {
      for (const box of ROUTE_STACK) addContainerParts(parts, box);
      addGeneratorParts(parts);
    });
    addSet('scanner', (parts) => {
      addStand(parts, PEDESTAL.x, PEDESTAL.z, 0.44, PEDESTAL.height, 0.44);
      addStand(parts, SCANNER.padX, RACK.z, 0.8, 0.6, RACK.depth);
    });

    const tube = new THREE.CylinderGeometry(0.022, 0.022, BAY_LAMPS.length - 0.08, 10).rotateX(Math.PI / 2);
    const lamps = BAY_LAMPS.places.map(([x, z]) => at(x, BAY_LAMPS.y, z));
    drawCopies(cargoBay, tube, new THREE.MeshBasicMaterial(), lamps.map((matrix) => ({ color: new THREE.Color(2.6, 2.9, 3), matrix })));
    wearDoor(cargoDoor, bayLook);
    this.baking = { shell, charts, lights: { lamps, lampLength: BAY_LAMPS.length } };
    bayLook.loadLight().then(() => { this.needsPhotograph = true; });
  },

  // Shows what belongs to a puzzle, and the shadows that go with it.
  show(type) {
    const order = ['cargo', 'power', 'scanner'];
    bayLook.uniforms.variant.value.fromArray(order.map((name) => (name === type ? 1 : 0)));
    for (const name of order) this.sets[name].visible = name === type;
    this.sets.clutter.visible = type !== 'power';
  },

  // Photographs the room for its reflections, without what moves (hidden) or changes colour.
  update(hidden) {
    if (!this.needsPhotograph) return;
    this.needsPhotograph = false;
    const { light, strips, glow, button } = cargoDoor;
    bayLook.photograph([...hidden, light, strips, glow, button.cap, button.glow]);
  },
};

// Things that differ between levels are lit by a guess from their place, so they need no baking.
function createLooseMetal(parts) {
  return new THREE.Mesh(parts.build(), createStationMaterial('metal', 'guess', 0xffffff, { look: bayLook }));
}

// The rack for the crates, as wide as it has pads.
function createRack(width) {
  const parts = new Parts();
  const { x, z, height, depth } = RACK;
  parts.base = at(x, 0, z);
  parts.box(PAINT.dark, at(0, 0.05, 0), width + 0.1, 0.1, depth, { bevel: 0.014 });
  parts.box(PAINT.case, at(0, height / 2, 0), width + 0.06, height - 0.04, depth - 0.02, { bevel: 0.014, piece: 0.25 });
  parts.box(PAINT.frame, at(0, height - 0.025, 0), width + 0.1, 0.05, depth, { bevel: 0.012, piece: 0.25 });
  for (const side of [-1, 1]) parts.box(PAINT.frame, at(side * (width / 2 + 0.02), height / 2, 0), 0.06, height - 0.06, depth + 0.01, { bevel: 0.01, piece: 0.25 });
  const count = Math.round(width / RACK.spacing);
  for (let i = 0; i < count; i++) {
    const middle = (i - (count - 1) / 2) * RACK.spacing;
    parts.box(PAINT.dark, at(middle, 0.3, depth / 2 - 0.006), RACK.spacing - 0.1, 0.32, 0.016, { bevel: 0.006 });
    for (let k = 0; k < 4; k++) parts.box(PAINT.frame, at(middle, 0.2 + k * 0.065, depth / 2 + 0.006).multiply(new THREE.Matrix4().makeRotationX(0.6)), RACK.spacing - 0.16, 0.036, 0.007, { bevel: 0.002 });
  }
  return createLooseMetal(parts);
}

function createStands(places, width, height) {
  const parts = new Parts();
  for (const [x, z] of places) addStand(parts, x, z, width, height, width);
  return createLooseMetal(parts);
}

// A box with worn, bevelled edges and a picture on every side.
function createPictureBox(size, picture) {
  const geometry = new Parts().box(0xffffff, new THREE.Matrix4(), size, size, size, { bevel: size * 0.035, piece: 1, worn: 1.15 }).build();
  const { position, normal, color } = geometry.attributes;
  const face = [];
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const [nx, ny, nz] = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    if (color.getX(i) !== 1) face.push(0.02, 0.98); // the cut edges are painted like the edge of the picture
    else if (Math.abs(nx) > 0.5) face.push(-z * nx / size + 0.5, y / size + 0.5);
    else if (Math.abs(ny) > 0.5) face.push(x / size + 0.5, -z * ny / size + 0.5);
    else face.push(x * nz / size + 0.5, y / size + 0.5);
  }
  geometry.setAttribute('face', new THREE.Float32BufferAttribute(face, 2));
  return new THREE.Mesh(geometry, createStationMaterial('metal', 'guess', 0xffffff, { look: bayLook, picture }));
}

// A soft shadow on the floor, for things without baked ones.
function createSoftShadow(x, z, width, depth, strength = 0.95) {
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: createGlowTexture(), color: 0x000000, transparent: true, opacity: strength, depthWrite: false,
  }));
  shadow.position.set(x, 0.006, z);
  return shadow;
}

// A pool of coloured light on the floor around something that glows.
function createGlowPool(x, z, size) {
  const pool = createSoftShadow(x, z, size, size, 1);
  pool.material.blending = THREE.AdditiveBlending;
  pool.position.y = 0.007;
  return pool;
}

// The scanner that you hold: a grip, a body with a hood, and a bright nose.
function createScannerModel() {
  const parts = new Parts();
  parts.box(PAINT.pale, at(0, 0.002, 0.03), 0.062, 0.07, 0.17, { bevel: 0.012 });
  parts.box(PAINT.dark, at(0, 0, -0.055), 0.07, 0.078, 0.05, { bevel: 0.012 });
  parts.box(PAINT.rubber, at(0, -0.08, 0.075).multiply(new THREE.Matrix4().makeRotationX(0.18)), 0.04, 0.12, 0.052, { bevel: 0.012 });
  parts.box(PAINT.steel, at(0, -0.045, 0.03), 0.012, 0.035, 0.012, { bevel: 0.003 });
  parts.box(PAINT.dark, at(0, 0.044, 0.05), 0.036, 0.022, 0.08, { bevel: 0.006 });
  parts.box(new THREE.Color(1.6, 0.8, 0.2), at(0, 0.056, 0.05), 0.016, 0.008, 0.05, { bevel: 0.002, worn: 1 });
  for (const side of [-1, 1]) {
    parts.disc(PAINT.steel, sideways(side * 0.032, 0.012, 0.09), 0.008, 0.006, 6);
    for (let i = 0; i < 3; i++) parts.box(PAINT.black, at(side * 0.031, 0, 0.01 + i * 0.016), 0.004, 0.034, 0.007, { bevel: 0.001 });
  }
  parts.disc(new THREE.Color(0.8, 4, 3), lying(0, 0, -0.092), 0.026, 0.026, 16);
  parts.shape(PAINT.steel, at(0, 0, -0.09), new THREE.TorusGeometry(0.03, 0.006, 8, 20), 0.2, 0.04);
  return createLooseMetal(parts);
}
