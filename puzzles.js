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
// Each clue has a test, and the items and pads it is about, so that it can be drawn.
function possibleClues(count) {
  const clues = [];
  const add = (kind, items, pads, test) => clues.push({ kind, items, pads, test });
  for (let a = 0; a < count; a++) {
    add('end', [a], [0, count - 1], (at) => at[a] === 0 || at[a] === count - 1);
    for (let pad = 0; pad < count; pad++) {
      add('exact', [a], [pad], (at) => at[a] === pad);
      add('not', [a], [pad], (at) => at[a] !== pad);
    }
    for (let b = 0; b < count; b++) {
      if (a === b) continue;
      add('left', [a, b], [], (at) => at[a] < at[b]);
      if (a > b) continue;
      add('next', [a, b], [], (at) => Math.abs(at[a] - at[b]) === 1);
      add('apart', [a, b], [], (at) => Math.abs(at[a] - at[b]) !== 1);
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

// The winding channels of the routing puzzle, drawn on a sheet of squared paper.
//
// Each link joins two points. A link's from and to are [x, y, dx, dy]: a point, and the step it has
// to leave by. isFree says which points may be used, and canClimb in which columns a path may go
// up or down. No two paths share a point, so they never touch. Returns a list of points for each
// link, or null if one of them found no way through.
function createWiring({ width, height, isFree, canClimb, links }, random) {
  const used = new Uint8Array(width * height);
  const at = (x, y) => y * width + x;
  const isOpen = (x, y) => x >= 0 && y >= 0 && x < width && y < height && !used[at(x, y)] && isFree(x, y);
  const firstStep = ([x, y, dx, dy]) => [x + dx, y + dy];

  for (const { from, to } of links) for (const [x, y] of [from, to]) used[at(x, y)] = 1;
  // Keep the way out of every end clear before drawing anything.
  const exits = links.map(({ from, to }) => [firstStep(from), firstStep(to)]);
  for (const [[x1, y1], [x2, y2]] of exits) {
    if (!isOpen(x1, y1)) return null;
    used[at(x1, y1)] = 1;
    if (x1 === x2 && y1 === y2) continue;
    if (!isOpen(x2, y2)) return null;
    used[at(x2, y2)] = 1;
  }

  // The shortest way for each link.
  const paths = [];
  for (const [[x1, y1], [x2, y2]] of exits) {
    const start = at(x1, y1);
    const goal = at(x2, y2);
    used[goal] = 0;
    const cameFrom = new Map([[start, -1]]);
    const queue = [start];
    for (let i = 0; i < queue.length && !cameFrom.has(goal); i++) {
      const x = queue[i] % width;
      const y = Math.floor(queue[i] / width);
      for (const [dx, dy] of EDGE_STEPS) {
        const next = at(x + dx, y + dy);
        if ((dy && !canClimb(x)) || !isOpen(x + dx, y + dy) || cameFrom.has(next)) continue;
        cameFrom.set(next, queue[i]);
        queue.push(next);
      }
    }
    if (!cameFrom.has(goal)) return null;
    const path = [];
    for (let point = goal; point !== -1; point = cameFrom.get(point)) {
      path.unshift([point % width, Math.floor(point / width)]);
      used[point] = 1;
    }
    paths.push(path);
  }

  // Then make them wander: push stretches of them out sideways, wherever there is room.
  const pick = (count) => Math.floor(random() * count);
  for (let round = 0; round < 14; round++) {
    for (const path of paths) {
      for (let tries = Math.ceil(path.length / 6); tries > 0; tries--) {
        const start = pick(path.length - 1);
        const length = 1 + pick(5);
        const end = start + length;
        if (end >= path.length) continue;
        const [x1, y1] = path[start];
        const [x2, y2] = path[end];
        if (Math.abs(x1 - x2) + Math.abs(y1 - y2) !== length || (x1 !== x2 && y1 !== y2)) continue;
        const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
        const side = random() < 0.5 ? 1 : -1;
        const depth = 1 + pick(4);
        const place = (along, out) => [x1 + dx * along - dy * side * out, y1 + dy * along + dx * side * out];
        let hasRoom = true;
        for (let along = 0; along <= length && hasRoom; along++) {
          for (let out = 1; out <= depth && hasRoom; out++) hasRoom = isOpen(...place(along, out));
        }
        // Going out and back, or along at the far side, must not climb where that is not allowed.
        const climbs = dx ? [x1, x2] : [place(0, depth)[0]];
        if (!hasRoom || !climbs.every(canClimb)) continue;
        const detour = [];
        for (let out = 1; out < depth; out++) detour.push(place(0, out));
        for (let along = 0; along <= length; along++) detour.push(place(along, depth));
        for (let out = depth - 1; out > 0; out--) detour.push(place(length, out));
        for (const [x, y] of path.splice(start + 1, length - 1, ...detour)) used[at(x, y)] = 0;
        for (const [x, y] of detour) used[at(x, y)] = 1;
      }
    }
  }
  return paths.map((path, i) => {
    const { from, to } = links[i];
    return tidyPath([from.slice(0, 2), ...path, to.slice(0, 2)]);
  });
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

// ---- rhythm

// The shutdown puzzle: button sequences to play in time, one for each stage.
//
// A sequence is built from small pieces: a tap (one press, one beat), a rest (a beat of nothing),
// a double (two quick presses in one beat) and a hold (kept down for a beat, then a beat to let go).
// Each note has the beat it starts on, its panel (0 or 1), its button and how many beats it is held.
function createShutdownStage({ pieces, hits, panel: only = 1, changes = 0 }, buttons, random) {
  // One of each special piece for every six presses, and taps make up the rest.
  const special = pieces.filter((piece) => piece !== 'tap' && piece !== 'rest');
  const list = Array.from({ length: Math.max(1, Math.floor(hits / 6)) }, () => special).flat();
  const count = () => list.reduce((sum, piece) => sum + (piece === 'double' ? 2 : 1), 0);
  const rests = pieces.includes('rest') ? Math.floor(hits / 4) : 0;
  while (count() < hits) list.push('tap');
  const order = shuffle(list, random);
  // Rests go between pieces, never two together. Changing panel gets a beat to look across.
  const gaps = shuffle(order.slice(1).map((_, i) => i + 1), random).slice(0, rests);
  const turns = Array.from({ length: changes }, (_, i) => Math.round(((i + 1) * order.length) / (changes + 1)));

  const notes = [];
  let beat = 0;
  let panel = changes ? Math.floor(random() * 2) : only;
  let button = -1;
  order.forEach((piece, i) => {
    if (turns.includes(i)) panel = 1 - panel;
    if (turns.includes(i) || gaps.includes(i)) beat += 1;
    // Never the same button twice in a row, except in a double.
    button = button < 0 ? Math.floor(random() * buttons) : (button + 1 + Math.floor(random() * (buttons - 1))) % buttons;
    notes.push({ beat, panel, button, length: piece === 'hold' ? 1 : 0 });
    if (piece === 'double') notes.push({ beat: beat + 0.5, panel, button, length: 0 });
    beat += piece === 'hold' ? 2 : 1;
  });
  return { notes, panels: changes ? [0, 1] : [only] };
}

function createShutdownPuzzle({ stages }, random, buttons = 4) {
  return stages.map((stage) => createShutdownStage(stage, buttons, random));
}

// ---------------------------------------------------------------- pistons

const PISTON_RISE = 1.5;             // beats a piston takes to reach the ring

// One stage: a pattern of strokes that comes round again and again, so that each piston pumps on
// its own beats. The pattern has taps strokes, some of them double, and rests in between.
// A piston never strokes twice in a row, so that it has time to come down.
function createPistonsStage({ count, taps, rests = 0, doubles = 0, loops }, random) {
  // The middle two first, then one on the outside. Two pistons are one for each hand.
  const pistons = [1, 2, ...shuffle([0, 3], random)].slice(0, count).sort();
  let order;
  do {
    // Everyone gets a turn, and the rest is chance.
    order = [...pistons];
    while (order.length < taps) order.push(pistons[Math.floor(random() * count)]);
    order = shuffle(order, random);
  } while (order.some((piston, i) => piston === order[(i + 1) % taps]));

  const places = order.map((_, i) => i);
  const restAfter = shuffle(places, random).slice(0, rests);
  const doubled = shuffle(places, random).slice(0, doubles);
  const strokes = [];
  let beat = 0;
  for (let loop = 0; loop < loops; loop++) {
    order.forEach((piston, i) => {
      strokes.push({ piston, beat, double: doubled.includes(i) });
      beat += restAfter.includes(i) ? 2 : 1;
    });
  }
  // The same as presses, for the judge. Panel is the hand and button its piston, 0 or 1.
  const notes = strokes.flatMap(({ piston, beat: at, double }) => (double ? [at, at + 0.5] : [at]).map((when) => (
    { beat: when, panel: Math.floor(piston / 2), button: piston % 2, length: 0 }
  )));
  return { pistons, strokes, notes };
}

function createPistonsPuzzle({ stages }, random) {
  return stages.map((stage) => createPistonsStage(stage, random));
}

// Where a piston is at a beat: a height of 0 is at rest, and 1 has the cap at the ring. It always
// rises at the same speed. A double carries on until its second cap reaches the ring.
function pistonAt(strokes, piston, beat) {
  const FALL_BEATS = 0.4;
  let height = 0;
  let double = false;
  for (const stroke of strokes) {
    if (stroke.piston !== piston || beat < stroke.beat - PISTON_RISE) continue;
    const end = stroke.beat + (stroke.double ? 0.5 : 0);
    const top = 1 + (end - stroke.beat) / PISTON_RISE;
    const now = beat <= end ? 1 + (beat - stroke.beat) / PISTON_RISE : top * (1 - (beat - end) / FALL_BEATS);
    if (now > height) ({ double } = stroke);
    height = Math.max(height, now);
  }
  return { height, double };
}

// ---------------------------------------------------------------- judging

// Follows one attempt at a sequence. Times are in seconds from its first beat, and window is how
// far off a press may be. The first mistake ends the attempt.
function createJudge(notes, secondsPerBeat, window) {
  const judge = {
    notes,
    next: 0,                         // the note to play next; after a mistake, the one that was missed
    holding: null,                   // the note being held down
    failed: false,
    get done() { return !this.failed && !this.holding && this.next === notes.length; },
    timeOf: (note) => note.beat * secondsPerBeat,

    press(panel, button, time) {
      const note = notes[judge.next];
      if (judge.failed || !note) return 'ignored';
      const early = judge.timeOf(note) - time;
      // Fidgeting during the count in does no harm.
      if (judge.next === 0 && early > Math.max(window, secondsPerBeat / 2)) return 'ignored';
      if (judge.holding || Math.abs(early) > window || note.panel !== panel || note.button !== button) {
        judge.failed = true;
        return 'miss';
      }
      judge.next += 1;
      if (note.length) judge.holding = note;
      return 'hit';
    },

    release(time) {
      const note = judge.holding;
      if (!note || judge.failed) return;
      if (time < judge.timeOf(note) + note.length * secondsPerBeat - window) {
        judge.failed = true;
        judge.next -= 1;
      }
      judge.holding = null;
    },

    // Goes back to a beat after a pause, to play everything from there on again.
    rewind(beat) {
      const first = notes.findIndex((note) => note.beat >= beat);
      judge.next = first < 0 ? notes.length : first;
      judge.holding = null;
    },

    // Call often, to notice presses that never came.
    tick(time) {
      if (judge.failed) return;
      const held = judge.holding;
      if (held && time >= judge.timeOf(held) + held.length * secondsPerBeat) judge.holding = null;
      const note = notes[judge.next];
      if (note && time > judge.timeOf(note) + window) judge.failed = true;
    },
  };
  return judge;
}

if (typeof module !== 'undefined') {
  module.exports = {
    createRandom, shuffle, permutations, createMatchPuzzle, createRoutePuzzle, traceRoute, createScannerPuzzle, crystalViews,
    createWiring, createShutdownPuzzle, createPistonsPuzzle, pistonAt, createJudge,
  };
}
