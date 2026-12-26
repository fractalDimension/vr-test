'use strict';

// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const {
  createRandom, permutations, createMatchPuzzle, createRoutePuzzle, traceRoute, createScannerPuzzle, crystalViews,
  createWindingPath,
} = require('../puzzles.js');

for (const count of [3, 4, 5, 6]) {
  test(`every ${count} pad puzzle has exactly one answer`, () => {
    const all = permutations(Array.from({ length: count }, (_, i) => i));
    for (let seed = 1; seed <= 300; seed++) {
      const { clues, solution } = createMatchPuzzle(count, createRandom(seed));
      const answers = all.filter((at) => clues.every((clue) => clue.test(at)));
      assert.deepStrictEqual(answers, [solution], `seed ${seed}`);
      assert.ok(clues.length <= 6, `seed ${seed} has too many clues`);
    }
  });
}

test('the same number gives the same puzzle, and others differ', () => {
  const text = (seed) => JSON.stringify(createMatchPuzzle(4, createRandom(seed)).clues.map((clue) => clue.text));
  assert.strictEqual(text(1234), text(1234));
  const seen = new Set(Array.from({ length: 200 }, (_, i) => text(1000 + i)));
  assert.ok(seen.size > 190, `only ${seen.size} different puzzles in 200`);
});

for (const [columns, rows] of [[6, 3], [9, 3], [12, 4]]) {
  test(`every ${columns} by ${rows} route puzzle starts unsolved and can be solved`, () => {
    for (let seed = 1; seed <= 300; seed++) {
      const puzzle = createRoutePuzzle(columns, rows, createRandom(seed));
      assert.strictEqual(puzzle.tiles.length, columns * rows);
      assert.ok(!traceRoute(puzzle).complete, `seed ${seed} starts solved`);
      const tiles = puzzle.tiles.map(({ kind }, i) => ({ kind, turns: puzzle.solution[i] }));
      assert.ok(traceRoute({ ...puzzle, tiles }).complete, `seed ${seed} cannot be solved`);
    }
  });
}

test('six pads can be solved without being told any pad outright', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const { clues } = createMatchPuzzle(6, createRandom(seed), 0);
    assert.ok(clues.every((clue) => clue.kind !== 'exact'), `seed ${seed}`);
  }
});

for (const settings of [{ boxes: 3, chunks: 0 }, { boxes: 4, chunks: 5, sharedViews: 1 }, { boxes: 5, chunks: 6, sharedViews: 2 }]) {
  test(`${settings.boxes} scanner boxes need more than one scan, and can be told apart`, () => {
    for (let seed = 1; seed <= 150; seed++) {
      const { crystals, answer } = createScannerPuzzle(settings, createRandom(seed));
      assert.strictEqual(crystals.length, settings.boxes);
      const views = crystals.map(crystalViews);
      const fronts = views.map((view) => view[2]);
      assert.ok(fronts.some((front, i) => i !== answer && front === fronts[answer]), `seed ${seed}: the front gives it away`);
      const all = views.map((view) => [...view].sort().join('|'));
      assert.strictEqual(new Set(all).size, all.length, `seed ${seed}: two boxes look the same`);
    }
  });
}

test('winding paths bend often, stay in their patch and never touch themselves', () => {
  const pitch = 0.17;
  for (let seed = 1; seed <= 500; seed++) {
    const random = createRandom(seed);
    const length = 0.5 + random() * 6;
    const points = createWindingPath({
      from: [0, 1.1], to: [length, 1.1], low: 0.9, high: 1.28, pitch, canCross: (u) => Math.abs(u - 1) > 0.2,
    }, random);
    assert.deepEqual(points[0], [0, 1.1]);
    assert.deepEqual(points[points.length - 1], [length, 1.1]);
    if (length > 2) assert.ok(points.length > 6, `seed ${seed} hardly winds`);
    const runs = points.slice(1).map((to, i) => {
      const from = points[i];
      assert.ok(from[0] === to[0] || from[1] === to[1], 'runs are level or upright');
      assert.ok(to[1] >= 0.9 && to[1] <= 1.28);
      if (from[0] === to[0]) assert.ok(Math.abs(to[0] - 1) > 0.2);
      return [0, 1].map((axis) => [Math.min(from[axis], to[axis]), Math.max(from[axis], to[axis])]);
    });
    runs.forEach((a, i) => runs.slice(i + 2).forEach((b) => {
      const gap = Math.max(...[0, 1].map((axis) => Math.max(a[axis][0], b[axis][0]) - Math.min(a[axis][1], b[axis][1])));
      assert.ok(gap >= pitch - 1e-6, `seed ${seed} comes within ${gap} of itself`);
    }));
  }
});
