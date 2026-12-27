'use strict';
// Works out the light and soft shadows of the engine room and writes them to baked-light.js.
// Run it after changing the shape of the room or its parts; it takes a few minutes:
//
//   npm install --no-save playwright && node tools/bake-light.js
//
// It opens the game in a browser to read its shapes, follows rays of light around the room, and
// stores what arrives in each spot.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const ROOT = path.join(__dirname, '..');
const BLOCK = 4096;                  // spots that a worker does at a time
const BOUNCE_RAYS = 64;
const BOUNCES = 2;

// ---------------------------------------------------------------- following rays

// Sorts triangles into a tree of boxes, so that a ray only has to be tested against a few.
function buildTree(triangles) {
  const count = triangles.length / 9;
  const order = Uint32Array.from({ length: count }, (_, i) => i);
  const middles = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) middles[i * 3 + k] = (triangles[i * 9 + k] + triangles[i * 9 + 3 + k] + triangles[i * 9 + 6 + k]) / 3;
  }
  const bounds = [];                 // six numbers for each node
  const links = [];                  // where its triangles start, and how many; or its second child, and 0
  const add = (from, to) => {
    const node = links.length / 2;
    links.push(0, 0);
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) {
      for (let k = 0; k < 9; k++) {
        const value = triangles[order[i] * 9 + k];
        box[k % 3] = Math.min(box[k % 3], value);
        box[3 + k % 3] = Math.max(box[3 + k % 3], value);
      }
    }
    bounds.push(...box);
    if (to - from <= 4) {
      links[node * 2] = from;
      links[node * 2 + 1] = to - from;
      return node;
    }
    const axis = [0, 1, 2].sort((a, b) => (box[b + 3] - box[b]) - (box[a + 3] - box[a]))[0];
    order.subarray(from, to).sort((a, b) => middles[a * 3 + axis] - middles[b * 3 + axis]);
    const half = (from + to) >> 1;
    add(from, half);
    links[node * 2] = add(half, to);
    return node;
  };
  if (count) add(0, count);
  const sorted = new Float32Array(count * 9);
  order.forEach((from, i) => sorted.set(triangles.subarray(from * 9, from * 9 + 9), i * 9));
  return { bounds: new Float32Array(bounds), links: new Uint32Array(links), sorted, order };
}

const stack = new Uint32Array(64);
const hit = { triangle: -1, u: 0, v: 0, distance: 0 };

// The first triangle that a ray meets, or with `any` whether there is one at all.
function trace(tree, ox, oy, oz, dx, dy, dz, far, any) {
  const { bounds, links, sorted } = tree;
  hit.triangle = -1;
  if (!links.length) return false;
  const [ix, iy, iz] = [1 / dx, 1 / dy, 1 / dz];
  let depth = 0;
  stack[depth++] = 0;
  let nearest = far;
  while (depth) {
    const node = stack[--depth];
    const b = node * 6;
    const x1 = (bounds[b] - ox) * ix;
    const x2 = (bounds[b + 3] - ox) * ix;
    const y1 = (bounds[b + 1] - oy) * iy;
    const y2 = (bounds[b + 4] - oy) * iy;
    const z1 = (bounds[b + 2] - oz) * iz;
    const z2 = (bounds[b + 5] - oz) * iz;
    const enter = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2), 0);
    const leave = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2), nearest);
    if (enter > leave) continue;
    const size = links[node * 2 + 1];
    if (!size) {
      stack[depth++] = links[node * 2];
      stack[depth++] = node + 1;
      continue;
    }
    const start = links[node * 2];
    for (let i = start; i < start + size; i++) {
      const t = i * 9;
      const ax = sorted[t];
      const ay = sorted[t + 1];
      const az = sorted[t + 2];
      const e1x = sorted[t + 3] - ax;
      const e1y = sorted[t + 4] - ay;
      const e1z = sorted[t + 5] - az;
      const e2x = sorted[t + 6] - ax;
      const e2y = sorted[t + 7] - ay;
      const e2z = sorted[t + 8] - az;
      const px = dy * e2z - dz * e2y;
      const py = dz * e2x - dx * e2z;
      const pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det > -1e-12 && det < 1e-12) continue;
      const inv = 1 / det;
      const sx = ox - ax;
      const sy = oy - ay;
      const sz = oz - az;
      const u = (sx * px + sy * py + sz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y;
      const qy = sz * e1x - sx * e1z;
      const qz = sx * e1y - sy * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const distance = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (distance < 1e-4 || distance >= nearest) continue;
      if (any) return true;
      nearest = distance;
      hit.triangle = tree.order[i];
      hit.u = u;
      hit.v = v;
      hit.distance = distance;
    }
  }
  return hit.triangle >= 0;
}

// ---------------------------------------------------------------- the light in one spot

// Spreads samples evenly. Each spot starts somewhere else in the pattern.
const radical = (i, base) => {
  let [value, part] = [0, 1 / base];
  for (let n = i; n > 0; n = Math.floor(n / base), part /= base) value += (n % base) * part;
  return value;
};
const PATTERN = Array.from({ length: 256 }, (_, i) => [radical(i + 1, 2), radical(i + 1, 3)]);

if (!isMainThread) {
  const { scene } = workerData;
  const tree = buildTree(scene.triangles);
  const extra = buildTree(scene.pistonTriangles);
  const { lamps, strips, spots, normals } = scene;
  const stored = new Float32Array(scene.stored);

  // Light straight from the lamps, the crystal and the strips, and the first two again with the pistons in the way.
  const direct = (px, py, pz, nx, ny, nz, r1, r2, out) => {
    out.fill(0);
    const see = (lx, ly, lz, weight, channel, facing) => {
      const [dx, dy, dz] = [lx - px, ly - py, lz - pz];
      const square = dx * dx + dy * dy + dz * dz;
      const length = Math.sqrt(square);
      const cos = (dx * nx + dy * ny + dz * nz) / length;
      if (cos <= 0) return;
      const lean = facing(dx / length, dy / length, dz / length);
      if (lean <= 0) return;
      const amount = weight * cos * lean / (square + 0.004);
      if (amount < 1e-5) return;
      if (trace(tree, px, py, pz, dx / length, dy / length, dz / length, length - 0.03, true)) return;
      out[channel] += amount;
      if (channel < 2 && !trace(extra, px, py, pz, dx / length, dy / length, dz / length, length - 0.03, true)) out[3 + channel] += amount;
    };
    // A tube shines sideways, and its housing covers the upper half.
    for (const { from, to } of lamps) {
      for (let i = 0; i < 4; i++) {
        const t = (i + r1) / 4;
        see(from[0] + (to[0] - from[0]) * t, from[1] - 0.03 + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t, 2.3 / 4, 0,
          (dx, dy) => (dy > -0.05 ? 1 : 0) * (0.35 + 0.65 * Math.max(0, dy)));
      }
    }
    for (let i = 0; i < 14; i++) {
      const angle = (i * 0.618 + r1) * Math.PI * 2;
      const y = ((i + r2) / 14 - 0.5) * 1.7;
      const radius = 0.42 * (1 - Math.abs(y) / 1.15);
      see(Math.sin(angle) * radius, scene.crystal + y, Math.cos(angle) * radius, 11 / 14, 1, () => 1);
    }
    for (const { from, to, out: way } of strips) {
      const near = Math.hypot((from[0] + to[0]) / 2 - px, (from[2] + to[2]) / 2 - pz);
      if (near > 5) continue;
      for (let i = 0; i < 4; i++) {
        const t = (i + r2) / 4;
        see(from[0] + (to[0] - from[0]) * t, from[1], from[2] + (to[2] - from[2]) * t, 0.09 / 4, 2,
          (dx, dy, dz) => 0.15 + 0.85 * Math.max(0, -(dx * way[0] + dz * way[2])));
      }
    }
  };

  const found = new Float32Array(3);
  // What a surface that was hit gives back: its light from the rounds before, in the middle of its corners.
  const readHit = () => {
    const at = hit.triangle * 3;
    const w = 1 - hit.u - hit.v;
    const weights = [w, hit.u, hit.v];
    found.fill(0);
    const isShell = hit.triangle < scene.shellTriangles;
    let [sx, sy] = [0, 0];
    for (let k = 0; k < 3; k++) {
      if (isShell) {
        sx += scene.shellSpots[(at + k) * 2] * weights[k];
        sy += scene.shellSpots[(at + k) * 2 + 1] * weights[k];
      } else {
        const spot = scene.partSpots[at + k - scene.shellTriangles * 3];
        for (let c = 0; c < 3; c++) found[c] += stored[spot * 5 + c] * weights[k];
      }
    }
    if (isShell) {
      const spot = scene.pixelSpots[Math.min(1023, Math.floor(sy * 1024)) * 1024 + Math.min(1023, Math.floor(sx * 1024))];
      if (spot) for (let c = 0; c < 3; c++) found[c] = stored[(spot - 1) * 5 + c];
    }
    return isShell ? scene.albedo.shell : scene.albedo.parts;
  };

  const gather = (px, py, pz, nx, ny, nz, r1, r2, out) => {
    out.fill(0);
    // Two directions along the surface.
    const [ax, ay, az] = Math.abs(ny) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let [tx, ty, tz] = [ay * nz - az * ny, az * nx - ax * nz, ax * ny - ay * nx];
    const length = Math.hypot(tx, ty, tz);
    [tx, ty, tz] = [tx / length, ty / length, tz / length];
    const [bx, by, bz] = [ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx];
    for (let i = 0; i < BOUNCE_RAYS; i++) {
      const u = (PATTERN[i][0] + r1) % 1;
      const angle = ((PATTERN[i][1] + r2) % 1) * Math.PI * 2;
      const [r, z] = [Math.sqrt(u), Math.sqrt(1 - u)];
      const [x, y] = [Math.cos(angle) * r, Math.sin(angle) * r];
      if (trace(tree, px, py, pz, tx * x + bx * y + nx * z, ty * x + by * y + ny * z, tz * x + bz * y + nz * z, 30, false)) {
        const albedo = readHit();
        for (let c = 0; c < 3; c++) out[c] += found[c] * albedo / BOUNCE_RAYS;
      }
    }
    out[3] = out[0];
    out[4] = out[1];
  };

  const out = new Float32Array(5);
  parentPort.on('message', ({ from, to, round }) => {
    const result = new Float32Array((to - from) * 5);
    for (let i = from; i < to; i++) {
      const [nx, ny, nz] = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]];
      const [px, py, pz] = [spots[i * 3] + nx * 0.004, spots[i * 3 + 1] + ny * 0.004, spots[i * 3 + 2] + nz * 0.004];
      const r1 = (i * 0.754877666 + round * 0.31) % 1;
      const r2 = (i * 0.569840291 + round * 0.17) % 1;
      if (round === 0) direct(px, py, pz, nx, ny, nz, r1, r2, out);
      else gather(px, py, pz, nx, ny, nz, r1, r2, out);
      result.set(out, (i - from) * 5);
    }
    parentPort.postMessage({ from, result }, [result.buffer]);
  });
}

// ---------------------------------------------------------------- reading the room, and writing the result

// Runs in the page. Returns plain numbers: every triangle, and every spot that needs light.
/* global THREE, engineRoom, shutdown, pistons, RING, CRYSTAL */
function readRoom() {
  const pack = (values) => {
    const bytes = new Uint8Array(new Float32Array(values).buffer);
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  };
  pistons.setRise(1);
  engineRoom.group.updateMatrixWorld(true);
  const middle = engineRoom.group.position;
  const point = new THREE.Vector3();
  const readMesh = (mesh) => {
    const { position, normal, spot } = mesh.geometry.attributes;
    const [places, normals] = [[], []];
    for (let i = 0; i < position.count; i++) {
      places.push(...point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).sub(middle).toArray());
      normals.push(...point.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld).toArray());
    }
    return { places: pack(places), normals: pack(normals), index: pack(Array.from(mesh.geometry.index.array)), spots: spot ? pack(Array.from(spot.array)) : '' };
  };
  const { shell, still, charts, lights } = engineRoom.ring;
  const ends = (matrix, length) => {
    const [from, to] = [-1, 1].map((end) => new THREE.Vector3(end * length / 2, 0, 0).applyMatrix4(matrix).toArray());
    return { from, to, out: new THREE.Vector3(0, 0, 1).transformDirection(matrix).toArray() };
  };
  return {
    shell: shell.map(readMesh),
    parts: { ring: readMesh(still), shutdown: readMesh(shutdown.still), pistons: readMesh(pistons.still) },
    charts: charts.map(({ corner, right, up, normal, ...area }) => ({
      ...area, corner: corner.toArray(), right: right.toArray(), up: up.toArray(), normal: normal.toArray(),
    })),
    lamps: lights.lamps.map((matrix) => ends(matrix, lights.lampLength)),
    strips: lights.strips.map((matrix) => ends(matrix, lights.stripLength)),
    crystal: CRYSTAL.y,
    outside: RING.radius / Math.cos(Math.PI / RING.sides) + 0.03,
  };
}

// Dirt that gathers in corners and runs down the walls, where the light is stored anyway.
function makeNoise(seed) {
  const value = (x, y) => {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const smooth = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [smooth(x - i), smooth(y - j)];
    const top = value(i, j) * (1 - u) + value(i + 1, j) * u;
    return top * (1 - v) + (value(i, j + 1) * (1 - u) + value(i + 1, j + 1) * u) * v;
  };
  return (x, y) => noise(x, y) * 0.5 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.2;
}
const blots = makeNoise(1);
const runs = makeNoise(2);
const clamp = (value) => Math.min(1, Math.max(0, value));

function dirtAt([x, y, z], [, up]) {
  if (Math.abs(up) > 0.5) {
    const out = Math.hypot(x, z);
    // People have kept a path around the ring a little cleaner.
    const path_ = clamp(1 - Math.abs(out - 3.7) / 0.9);
    return 1 - 0.55 * clamp((blots(x * 0.9, z * 0.9) - 0.38) * 2.6) * (1 - 0.6 * path_) - 0.25 * clamp((out - 4.6) / 0.7);
  }
  const along = Math.atan2(x, z) * Math.hypot(x, z);
  const low = clamp(1 - y / 1.1) * (0.35 + 0.65 * blots(along * 1.6, y * 1.2));
  const run = clamp((runs(along * 5, y * 0.35) - 0.5) * 3) * clamp((y - 0.6) / 1.5) * clamp((3 - y) / 0.2 + 0.4);
  return (1 - 0.5 * low) * (1 - 0.45 * run) * (1 - 0.35 * clamp((blots(along * 0.8 + 40, y * 0.8) - 0.45) * 3));
}

async function main() {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } });
  page.on('pageerror', (error) => console.error(error));
  await page.goto(`file://${path.join(ROOT, 'index.html')}?room=engine`);
  await page.waitForFunction('typeof engineRoom !== "undefined" && engineRoom.ring', null, { polling: 500 });
  await page.evaluate('renderer.setAnimationLoop(null)');
  const room = await page.evaluate(readRoom);
  const numbers = (text) => new Float32Array(Uint8Array.from(Buffer.from(text, 'base64')).buffer);
  const readMesh = (mesh) => Object.fromEntries(Object.entries(mesh).map(([name, text]) => [name, numbers(text)]));
  const shell = room.shell.map(readMesh);
  const names = Object.keys(room.parts);
  const parts = names.map((name) => readMesh(room.parts[name]));

  // The spots: first the pixels of every chart, then the corners of the parts.
  const spots = [];
  const normals = [];
  const pixelSpots = new Uint32Array(1024 * 1024); // the number of a pixel's spot plus one
  for (const { x, y, width, height, corner, right, up, normal } of room.charts) {
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const [u, v] = [i / (width - 1), j / (height - 1)];
        const place = corner.map((value, k) => value + right[k] * u + up[k] * v);
        if (Math.abs(normal[1]) > 0.5 && Math.abs(place[2]) < 6 && width === 512 && Math.hypot(place[0], place[2]) > room.outside) continue;
        spots.push(...place);
        normals.push(...normal);
        pixelSpots[(y + j) * 1024 + x + i] = spots.length / 3;
      }
    }
  }
  const pixels = spots.length / 3;
  const starts = parts.map(({ places, normals: directions }) => {
    const start = spots.length / 3;
    for (const value of places) spots.push(value);
    for (const value of directions) normals.push(value);
    return start;
  });
  const count = spots.length / 3;

  const triangles = [];
  const shellSpots = [];
  const pistonTriangles = [];
  const partSpots = [];
  for (const { places, index, spots: at } of shell) {
    for (const i of index) {
      triangles.push(places[i * 3], places[i * 3 + 1], places[i * 3 + 2]);
      shellSpots.push(at[i * 2], at[i * 2 + 1]);
    }
  }
  const shellTriangles = triangles.length / 9;
  parts.forEach(({ places, index }, k) => {
    const list = names[k] === 'pistons' ? pistonTriangles : triangles;
    for (const i of index) {
      list.push(places[i * 3], places[i * 3 + 1], places[i * 3 + 2]);
      if (list === triangles) partSpots.push(starts[k] + i);
    }
  });
  console.log(`${pixels} pixels, ${count - pixels} corners, ${triangles.length / 9} triangles`);

  const shared = (values, Type) => {
    const array = new Type(new SharedArrayBuffer(values.length * Type.BYTES_PER_ELEMENT));
    array.set(values);
    return array;
  };
  const stored = new Float32Array(new SharedArrayBuffer(count * 5 * 4)); // light that arrives, from all rounds together
  const scene = {
    triangles: shared(triangles, Float32Array), pistonTriangles: shared(pistonTriangles, Float32Array),
    shellSpots: shared(shellSpots, Float32Array), partSpots: shared(partSpots, Uint32Array), pixelSpots: shared(pixelSpots, Uint32Array),
    spots: shared(spots, Float32Array), normals: shared(normals, Float32Array), stored: stored.buffer,
    lamps: room.lamps, strips: room.strips, crystal: room.crystal, shellTriangles,
    albedo: { shell: 0.42, parts: 0.25 },
  };
  const workers = Array.from({ length: os.availableParallelism() }, () => new Worker(__filename, { workerData: { scene } }));
  const runRound = (round) => new Promise((resolve, reject) => {
    const results = new Float32Array(count * 5);
    let next = 0;
    let done = 0;
    for (const worker of workers) {
      const send = () => {
        if (next >= count) return;
        const from = next;
        next = Math.min(count, next + BLOCK);
        worker.postMessage({ from, to: next, round });
      };
      worker.removeAllListeners('message');
      worker.on('error', reject);
      worker.on('message', ({ from, result }) => {
        results.set(result, from * 5);
        done += result.length / 5;
        if (done === count) resolve(results);
        else send();
      });
      send();
    }
  });

  // Smooths the grain in each chart, but not across the edge of a shadow.
  const smoothCharts = (values, passes) => {
    for (let pass = 0; pass < passes; pass++) {
      const before = values.slice();
      for (const { x, y, width, height } of room.charts) {
        for (let j = 0; j < height; j++) {
          for (let i = 0; i < width; i++) {
            const spot = pixelSpots[(y + j) * 1024 + x + i] - 1;
            if (spot < 0) continue;
            for (let c = 0; c < 5; c++) {
              const own = before[spot * 5 + c];
              let [sum, weight] = [own, 1];
              for (let dj = -2; dj <= 2; dj++) {
                for (let di = -2; di <= 2; di++) {
                  if ((!di && !dj) || i + di < 0 || i + di >= width || j + dj < 0 || j + dj >= height) continue;
                  const other = pixelSpots[(y + j + dj) * 1024 + x + i + di] - 1;
                  if (other < 0) continue;
                  const value = before[other * 5 + c];
                  const apart = (value - own) / (0.35 * own + 0.02);
                  const w = Math.exp(-(di * di + dj * dj) / 4 - apart * apart);
                  sum += value * w;
                  weight += w;
                }
              }
              values[spot * 5 + c] = sum / weight;
            }
          }
        }
      }
    }
  };

  const total = new Float32Array(count * 5);
  for (let round = 0; round <= BOUNCES; round++) {
    const results = await runRound(round);
    smoothCharts(results, round ? 3 : 2);
    // Each round gathers what the one before gave, so only that is kept for it.
    stored.set(results);
    for (let i = 0; i < total.length; i++) total[i] += results[i];
    console.log(`Round ${round + 1} of ${BOUNCES + 1} done`);
  }
  for (const worker of workers) worker.terminate();

  const RANGE = 2;                   // BAKED_RANGE in industrial.js
  const store = (value) => Math.round(255 * Math.sqrt(clamp(value / RANGE)));
  const picture = new Uint8Array(1024 * 4096);
  let brightest = [0, 0, 0];
  for (let pixel = 0; pixel < pixelSpots.length; pixel++) {
    const spot = pixelSpots[pixel] - 1;
    if (spot < 0) continue;
    const dirt = dirtAt(spots.slice(spot * 3, spot * 3 + 3), normals.slice(spot * 3, spot * 3 + 3));
    const light = [0, 1, 2, 3, 4].map((c) => total[spot * 5 + c]);
    brightest = brightest.map((value, c) => Math.max(value, light[c]));
    for (let c = 0; c < 3; c++) picture[c * 1048576 + pixel] = store(light[c] * dirt);
    picture[3 * 1048576 + pixel] = Math.round(255 * Math.sqrt(clamp((light[3] + light[4] + 0.01) / (light[0] + light[1] + 0.01))));
  }
  // Carries the colours at the edge of a chart outwards, so that nothing dark leaks in from outside.
  for (let pass = 0; pass < 6; pass++) {
    const known = pixelSpots.slice();
    for (let pixel = 1024; pixel < known.length - 1024; pixel++) {
      if (known[pixel]) continue;
      const from = [pixel - 1, pixel + 1, pixel - 1024, pixel + 1024].find((other) => known[other]);
      if (from === undefined) continue;
      for (let c = 0; c < 4; c++) picture[c * 1048576 + pixel] = picture[c * 1048576 + from];
      pixelSpots[pixel] = known[from];
    }
  }
  console.log(`Brightest: lamps ${brightest[0].toFixed(2)}, crystal ${brightest[1].toFixed(2)}, strips ${brightest[2].toFixed(2)}`);

  const atlas = await page.evaluate((text) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 4096;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(1024, 4096);
    const bytes = atob(text);
    for (let i = 0; i < bytes.length; i++) {
      const value = bytes.charCodeAt(i);
      image.data.set([value, value, value, 255], i * 4);
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.86);
  }, Buffer.from(picture).toString('base64'));
  await browser.close();

  const corners = names.map((name, k) => {
    const size = parts[k].places.length / 3;
    const bytes = new Uint8Array(size * 3);
    for (let i = 0; i < size; i++) for (let c = 0; c < 3; c++) bytes[i * 3 + c] = store(total[(starts[k] + i) * 5 + c]);
    return `    ${name}: '${Buffer.from(bytes).toString('base64')}',\n`;
  });
  fs.writeFileSync(path.join(ROOT, 'baked-light.js'),
    `'use strict';\n// Made by tools/bake-light.js: the light on the walls, floor and ceiling as a picture, and on the corners of all other parts.\nconst BAKED_LIGHT = {\n  atlas: '${atlas}',\n  parts: {\n${corners.join('')}  },\n};\n`);
  console.log('Wrote baked-light.js');
}

if (isMainThread) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
