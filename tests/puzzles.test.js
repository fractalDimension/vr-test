'use strict';

// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const {
  createRandom, permutations, createMatchPuzzle, createRoutePuzzle, traceRoute, createScannerPuzzle, crystalViews,
  createWiring,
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
  const text = (seed) => JSON.stringify(createMatchPuzzle(4, createRandom(seed)).clues);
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

test('winding channels join their ends, avoid what is in the way and never touch', () => {
  let made = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const random = createRandom(seed);
    const isFree = (x, y) => !(x > 10 && x < 20 && y > 5 && y < 12);
    const canClimb = (x) => x !== 25;
    const links = [2, 9, 15].map((y) => ({ from: [0, y, 1, 0], to: [39, y + Math.floor(random() * 3), -1, 0] }));
    const paths = createWiring({ width: 40, height: 20, isFree, canClimb, links }, random);
    if (!paths) continue;
    made++;
    const used = new Set();
    paths.forEach((points, i) => {
      assert.deepEqual(points[0], links[i].from.slice(0, 2));
      assert.deepEqual(points[points.length - 1], links[i].to.slice(0, 2));
      for (let k = 1; k < points.length; k++) {
        const [[x1, y1], [x2, y2]] = [points[k - 1], points[k]];
        assert.ok((x1 === x2) !== (y1 === y2), 'runs are level or upright');
        if (x1 === x2) assert.ok(canClimb(x1), `seed ${seed} climbs where it may not`);
        const length = Math.abs(x1 - x2) + Math.abs(y1 - y2);
        for (let step = k === 1 ? 0 : 1; step <= length; step++) {
          const point = [x1 + Math.sign(x2 - x1) * step, y1 + Math.sign(y2 - y1) * step];
          assert.ok(isFree(...point), `seed ${seed} runs into something`);
          assert.ok(!used.has(`${point}`), `seed ${seed} crosses at ${point}`);
          used.add(`${point}`);
        }
      }
    });
    assert.ok(paths.some((points) => points.length > 8), `seed ${seed} hardly winds`);
  }
  assert.ok(made > 250, `only ${made} of 300 found a way through`);
});
