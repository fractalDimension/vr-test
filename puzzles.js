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
function createMatchPuzzle(count, random) {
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
      // Being told a pad outright skips the thinking, so allow it only once.
      if (clue.kind === 'exact' && exactClues > 0) continue;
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

if (typeof module !== 'undefined') {
  module.exports = { createRandom, shuffle, permutations, createMatchPuzzle, createRoutePuzzle, traceRoute };
}
