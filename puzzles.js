'use strict';

// Puzzle generators. Nothing here touches the 3D scene, so other rooms can reuse them.

// A repeatable random number source: the same seed always gives the same puzzle.
function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, random) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function permutations(list) {
  if (list.length < 2) return [list];
  return list.flatMap((item, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)])
    .map((rest) => [item, ...rest]));
}

// The matching puzzle: work out which item goes on which pad from a list of clues.
//
// An arrangement is a list where arrangement[item] is that item's pad, counted from 0.
// Each clue has a test, and text made of plain strings and item numbers.
function possibleClues(count) {
  const clues = [];
  const add = (kind, text, test) => clues.push({ kind, text, test });
  for (let a = 0; a < count; a++) {
    add('end', [a, ' is on an end pad'], (at) => at[a] === 0 || at[a] === count - 1);
    for (let pad = 0; pad < count; pad++) {
      add('exact', [a, ` goes on pad ${pad + 1}`], (at) => at[a] === pad);
      add('not', [a, ` is not on pad ${pad + 1}`], (at) => at[a] !== pad);
    }
    for (let b = 0; b < count; b++) {
      if (a === b) continue;
      add('left', [a, ' is somewhere left of ', b], (at) => at[a] < at[b]);
      if (a > b) continue;
      add('next', [a, ' is right next to ', b], (at) => Math.abs(at[a] - at[b]) === 1);
      add('apart', [a, ' is not next to ', b], (at) => Math.abs(at[a] - at[b]) !== 1);
    }
  }
  return clues;
}

// More pads make a harder puzzle. Exactly one arrangement fits the clues that come back.
function createMatchPuzzle(count, random, maxExactClues = 1) {
  const items = Array.from({ length: count }, (_, i) => i);
  const arrangements = permutations(items);
  const fits = (clues) => arrangements.filter((at) => clues.every((clue) => clue.test(at)));

  for (;;) {
    const solution = arrangements[Math.floor(random() * arrangements.length)];
    let clues = [];
    let left = arrangements;
    let exactClues = 0;
    for (const clue of shuffle(possibleClues(count), random)) {
      if (left.length === 1) break;
      if (!clue.test(solution)) continue;
      // Being told a pad outright skips the thinking, so limit it.
      if (clue.kind === 'exact' && exactClues >= maxExactClues) continue;
      const remaining = left.filter(clue.test);
      if (remaining.length === left.length) continue;
      left = remaining;
      clues.push(clue);
      if (clue.kind === 'exact') exactClues++;
    }
    // Drop clues that the others already cover.
    for (const clue of [...clues]) {
      const others = clues.filter((other) => other !== clue);
      if (fits(others).length === 1) clues = others;
    }
    // Too few clues is no puzzle, and too many do not fit on the screen.
    if (clues.length >= Math.min(3, count - 1) && clues.length <= 6) return { count, clues, solution };
  }
}

// The routing puzzle: turn the tiles until a line runs from the left edge to the right edge.
//
// Tiles are listed row by row from the top left. Each has a kind, which says which edges its
// line joins, and a number of quarter turns clockwise. Edges are numbered clockwise from the top.
const TILE_EDGES = { straight: [1, 3], corner: [0, 1] };
const EDGE_STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // column and row change across each edge
const RIGHT = 1;
const LEFT = 3;

const tileEdges = ({ kind, turns }) => TILE_EDGES[kind].map((edge) => (edge + turns) % 4);

// Follows the line in from the left. Returns the tiles it reaches, and whether it gets out on the right.
function traceRoute({ columns, rows, startRow, endRow, tiles }) {
  const reached = [];
  let column = 0;
  let row = startRow;
  let from = LEFT;
  for (;;) {
    const index = row * columns + column;
    const edges = tileEdges(tiles[index]);
    if (!edges.includes(from) || reached.includes(index)) return { reached, complete: false };
    reached.push(index);
    const out = edges.find((edge) => edge !== from);
    if (out === RIGHT && column === columns - 1 && row === endRow) return { reached, complete: true };
    column += EDGE_STEPS[out][0];
    row += EDGE_STEPS[out][1];
    if (column < 0 || column >= columns || row < 0 || row >= rows) return { reached, complete: false };
    from = (out + 2) % 4;
  }
}

// A bigger grid makes a harder puzzle. It is built around a finished winding line, so it can
// always be solved; solution holds the turns that do it.
function createRoutePuzzle(columns, rows, random) {
  const pick = (count) => Math.floor(random() * count);
  for (;;) {
    const startRow = pick(rows);
    const endRow = pick(rows);
    // Wander from the left edge until the line leaves on the right or gets stuck.
    const path = new Map();
    let column = 0;
    let row = startRow;
    let from = LEFT;
    let finished = false;
    while (!finished) {
      const exits = shuffle([0, 1, 2, 3], random).filter((edge) => {
        if (edge === from) return false;
        const x = column + EDGE_STEPS[edge][0];
        const y = row + EDGE_STEPS[edge][1];
        if (x === columns) return row === endRow;
        return x >= 0 && y >= 0 && y < rows && !path.has(y * columns + x);
      });
      if (!exits.length) break;
      const out = exits[0];
      const kind = (from + 2) % 4 === out ? 'straight' : 'corner';
      const turns = [0, 1, 2, 3].find((n) => {
        const edges = tileEdges({ kind, turns: n });
        return edges.includes(from) && edges.includes(out);
      });
      path.set(row * columns + column, { kind, turns });
      column += EDGE_STEPS[out][0];
      row += EDGE_STEPS[out][1];
      from = (out + 2) % 4;
      finished = column === columns;
    }
    // Long enough to wind about, but leaving some tiles that lead nowhere.
    if (!finished || path.size < columns + 3 || path.size > columns * rows - 3) continue;

    const finishedTiles = Array.from({ length: columns * rows }, (_, i) => path.get(i)
      || { kind: random() < 0.6 ? 'corner' : 'straight', turns: pick(4) });
    const tiles = finishedTiles.map(({ kind }) => ({ kind, turns: pick(4) }));
    const puzzle = { columns, rows, startRow, endRow, tiles, solution: finishedTiles.map(({ turns }) => turns) };
    const { reached, complete } = traceRoute(puzzle);
    if (!complete && reached.length <= 2) return puzzle;
  }
}

// The winding channels between the tiles of the routing puzzle, on walls laid out flat.
//
// A path runs from (u0, v0) to (u1, v1), always forwards along u apart from short switchbacks, and
// wanders between low and high in v. canCross says where along u it may change v. Each run keeps
// at least one pitch away from the last, so a path never touches itself.
function createWindingPath({ from: [u0, v0], to: [u1, v1], low, high, pitch, canCross }, random) {
  const stops = [];
  for (let u = u0 + pitch; u <= u1 - pitch / 2;) {
    if (canCross(u)) {
      stops.push(u);
      u += pitch * (1 + random() * 0.6);
    } else {
      u += pitch / 8;
    }
  }
  const pickLevel = (allowed) => {
    const levels = [low, high, v1].filter(allowed);
    for (let v = low + pitch / 4; v < high; v += pitch / 4) if (allowed(v)) levels.push(v);
    return levels.length ? levels[Math.floor(random() * levels.length)] : null;
  };
  const points = [[u0, v0]];
  let v = v0;
  const crossTo = (u, level) => {
    points.push([u, v], [u, level]);
    v = level;
  };
  const apart = (a, b) => Math.abs(a - b) >= pitch - 1e-6;
  // From here it can still get back to v1 without touching itself.
  const canReturn = (level) => level === v1 || apart(level, v1);

  // The last stop is kept for getting back to v1.
  let i = 0;
  while (i < stops.length - 1) {
    if (i + 3 < stops.length && random() < 0.6) {
      // A switchback: run on, double back at another level, then run on again beyond that one.
      const side = random() < 0.5 ? 1 : -1;
      const beyond = (a, b) => (a - b) * side >= pitch - 1e-6;
      const back = pickLevel((level) => beyond(level, v) && beyond(side > 0 ? high : low, level));
      const on = back === null ? null : pickLevel((level) => beyond(level, back) && canReturn(level));
      if (on !== null) {
        crossTo(stops[i + 2], back);
        crossTo(stops[i], on);
        i += 3;
        continue;
      }
    }
    const level = pickLevel((other) => apart(other, v) && canReturn(other));
    if (level !== null) crossTo(stops[i], level);
    i += 1;
  }
  if (Math.abs(v - v1) > 1e-6) crossTo(stops[stops.length - 1], v1);
  points.push([u1, v1]);
  return tidyPath(points);
}

// Drops repeated points and points in the middle of a straight run.
function tidyPath(points) {
  const result = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last && Math.abs(last[0] - point[0]) < 1e-6 && Math.abs(last[1] - point[1]) < 1e-6) continue;
    const before = result[result.length - 2];
    const straight = before && [0, 1].some((axis) => Math.abs(before[axis] - last[axis]) < 1e-6
      && Math.abs(last[axis] - point[axis]) < 1e-6);
    if (straight) result.pop();
    result.push(point);
  }
  return result;
}

// The scanner puzzle: find the box that holds the wanted crystal, seeing only flat outlines of it.
//
// Every crystal is turned a random way in its box by quarter turns, so it always lines up with
// the sides. A box then has three outlines: seen along x, y and z.

// Quarter turns about x, then y, then z.
function turnPoint([x, y, z], [aboutX, aboutY, aboutZ]) {
  let point = [x, y, z];
  for (let i = 0; i < aboutX; i++) point = [point[0], -point[2], point[1]];
  for (let i = 0; i < aboutY; i++) point = [point[2], point[1], -point[0]];
  for (let i = 0; i < aboutZ; i++) point = [-point[1], point[0], point[2]];
  return point;
}

const compareLists = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

// Moves cells so that their lowest corner is at zero, and puts them in a fixed order.
function tidyCells(cells) {
  const low = cells[0].map((_, axis) => Math.min(...cells.map((cell) => cell[axis])));
  return cells.map((cell) => cell.map((value, axis) => value - low[axis])).sort(compareLists);
}

// A name for a set of cells that stays the same however it is turned or mirrored.
function shapeName(cells) {
  const size = cells[0].length;
  const names = [];
  for (const order of permutations(Array.from({ length: size }, (_, i) => i))) {
    for (let flips = 0; flips < 2 ** size; flips++) {
      const moved = cells.map((cell) => order.map((axis, i) => (flips & (1 << i) ? -cell[axis] : cell[axis])));
      names.push(tidyCells(moved).join(';'));
    }
  }
  return names.sort()[0];
}

// The outline seen along an axis, as a name that ignores turning and mirroring.
function clusterView(cells, axis) {
  const flat = new Map(cells.map((cell) => {
    const seen = cell.filter((_, i) => i !== axis);
    return [seen.join(), seen];
  }));
  return shapeName([...flat.values()]);
}

// Six-sided crystals: all look like the same hexagon from the end, and differ from the side.
const SOLIDS = ['prism', 'pyramid', 'diamond', 'pencil', 'hourglass', 'gem'];

function crystalViews(crystal) {
  if (crystal.cells) {
    const cells = crystal.cells.map((cell) => turnPoint(cell, crystal.turns));
    return [0, 1, 2].map((axis) => clusterView(cells, axis));
  }
  const length = turnPoint([0, 1, 0], crystal.turns);
  return length.map((value) => (value ? 'hexagon' : crystal.solid));
}

function createCluster(chunks, random) {
  const cells = [[0, 0, 0]];
  while (cells.length < chunks) {
    const next = [...cells[Math.floor(random() * cells.length)]];
    next[Math.floor(random() * 3)] += random() < 0.5 ? -1 : 1;
    if (!cells.some((cell) => cell.join() === next.join())) cells.push(next);
  }
  return tidyCells(cells);
}

const sharedCount = (a, b) => {
  const left = [...b];
  return a.filter((name) => {
    const found = left.indexOf(name);
    if (found >= 0) left.splice(found, 1);
    return found >= 0;
  }).length;
};

// With no chunks the crystals are six-sided solids. Otherwise they are clusters of that many
// chunks, where each wrong one shares sharedViews of its three outlines with the wanted one.
function createScannerPuzzle({ boxes, chunks, sharedViews }, random) {
  const pick = (count) => Math.floor(random() * count);
  let shapes = [];
  if (!chunks) {
    shapes = shuffle(SOLIDS, random).slice(0, boxes).map((solid) => ({ solid }));
  } else {
    const views = (cells) => [0, 1, 2].map((axis) => clusterView(cells, axis));
    const spread = (cells) => [0, 1, 2].map((axis) => Math.max(...cells.map((cell) => cell[axis])) + 1);
    // Not flat, and small enough for the box.
    const fits = (cells) => spread(cells).every((size) => size >= 2 && size <= 3);
    while (shapes.length < boxes) {
      shapes = [];
      const wanted = createCluster(chunks, random);
      if (!fits(wanted)) continue;
      shapes.push({ cells: wanted });
      const seen = [views(wanted)];
      for (let tries = 0; tries < 400 && shapes.length < boxes; tries++) {
        const cells = createCluster(chunks, random);
        if (!fits(cells)) continue;
        const outlines = views(cells);
        if (sharedCount(outlines, seen[0]) < sharedViews) continue;
        // Any two crystals must differ in at least one outline, or scanning could not settle it.
        if (seen.some((other) => sharedCount(outlines, other) === 3)) continue;
        seen.push(outlines);
        shapes.push({ cells });
      }
    }
  }

  // The front of the wanted crystal's box always matches another box, so one scan is never enough.
  for (;;) {
    const crystals = shapes.map((shape) => ({ ...shape, turns: [pick(4), pick(4), pick(4)] }));
    const fronts = crystals.map((crystal) => crystalViews(crystal)[2]);
    if (!fronts.slice(1).includes(fronts[0])) continue;
    const order = shuffle(crystals.map((_, i) => i), random);
    return { crystals: order.map((i) => crystals[i]), answer: order.indexOf(0) };
  }
}

if (typeof module !== 'undefined') {
  module.exports = {
    createRandom, shuffle, permutations, createMatchPuzzle, createRoutePuzzle, traceRoute, createScannerPuzzle, crystalViews,
    createWindingPath,
  };
}
