'use strict';

// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const {
  createRandom, permutations, createMatchPuzzle, createRoutePuzzle, traceRoute, createScannerPuzzle, crystalViews,
  createWiring, createShutdownPuzzle, createPistonsPuzzle, pistonAt, createJudge,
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

// The same as in LEVELS, which cannot be loaded without a browser.
const SHUTDOWN = {
  easy: { stages: [{ pieces: ['tap', 'rest'], hits: 6, panel: 1 }, { pieces: ['tap', 'rest'], hits: 9, panel: 0 }] },
  medium: {
    stages: [
      { pieces: ['tap', 'rest'], hits: 8 }, { pieces: ['tap', 'rest', 'double'], hits: 12 },
      { pieces: ['tap', 'rest', 'double'], hits: 14, changes: 2 },
    ],
  },
  hard: {
    stages: [
      { pieces: ['tap', 'rest', 'double'], hits: 10 }, { pieces: ['tap', 'rest', 'double', 'hold'], hits: 14 },
      { pieces: ['tap', 'rest', 'double', 'hold'], hits: 18, changes: 4 },
    ],
  },
};

for (const [level, settings] of Object.entries(SHUTDOWN)) {
  test(`${level} shutdown sequences have the right pieces and can be played`, () => {
    for (let seed = 1; seed <= 300; seed++) {
      createShutdownPuzzle(settings, createRandom(seed)).forEach(({ notes, panels }, i) => {
        const { pieces, hits, panel = 1, changes = 0 } = settings.stages[i];
        assert.strictEqual(notes.length, hits);
        assert.strictEqual(notes[0].beat, 0);
        assert.strictEqual(notes.some((note) => note.length > 0), pieces.includes('hold'));
        assert.strictEqual(notes.some((note) => note.beat % 1), pieces.includes('double'));
        assert.deepStrictEqual(panels, changes ? [0, 1] : [panel]);
        assert.ok(notes.every((note) => panels.includes(note.panel)));
        let changed = 0;
        for (let k = 1; k < notes.length; k++) {
          const [before, note] = [notes[k - 1], notes[k]];
          const gap = note.beat - before.beat - before.length;
          assert.ok(note.button >= 0 && note.button < 4);
          assert.ok(gap >= 0.5 && gap <= 2, `seed ${seed} has a gap of ${gap}`);
          if (note.beat % 1 === 0 && before.beat % 1 === 0) assert.ok(gap >= 1);
          if (note.panel !== before.panel) {
            changed++;
            assert.ok(gap >= 1.5, `seed ${seed} leaves no time to look across`);
          }
        }
        assert.strictEqual(changed, changes);

        // Played a little unevenly, it still counts.
        const judge = createJudge(notes, 0.5, 0.11);
        notes.forEach((note, k) => {
          const time = note.beat * 0.5 + (k % 2 ? 0.1 : -0.1);
          judge.tick(time);
          assert.strictEqual(judge.press(note.panel, note.button, time), 'hit', `seed ${seed}`);
          if (note.length) judge.release(time + note.length * 0.5);
        });
        judge.tick((notes[notes.length - 1].beat + 1) * 0.5);
        assert.ok(judge.done);
      });
    }
  });
}

const PISTONS = {
  easy: [{ count: 2, taps: 2, loops: 3 }, { count: 4, taps: 4, rests: 1, loops: 2 }],
  medium: [
    { count: 2, taps: 4, rests: 1, loops: 2 }, { count: 4, taps: 4, rests: 1, loops: 3 },
    { count: 4, taps: 6, rests: 1, doubles: 1, loops: 2 },
  ],
  hard: [
    { count: 2, taps: 4, rests: 1, doubles: 1, loops: 2 }, { count: 4, taps: 6, rests: 1, doubles: 1, loops: 2 },
    { count: 4, taps: 7, rests: 1, doubles: 2, loops: 2 },
  ],
};

for (const [level, stages] of Object.entries(PISTONS)) {
  test(`${level} pistons reach the ring exactly when they have to be hit`, () => {
    for (let seed = 1; seed <= 300; seed++) {
      createPistonsPuzzle({ stages }, createRandom(seed)).forEach(({ pistons, strokes, notes }, i) => {
        const { count, taps, rests = 0, doubles = 0, loops } = stages[i];
        assert.strictEqual(new Set(pistons).size, count);
        assert.ok(pistons.every((piston) => pistons.includes(3 - piston)), 'the hands mirror each other');
        assert.deepStrictEqual([...new Set(strokes.map(({ piston }) => piston))].sort(), pistons);
        assert.strictEqual(notes.length, (taps + doubles) * loops);
        // The pattern repeats.
        strokes.slice(taps).forEach((stroke, k) => {
          assert.deepStrictEqual({ ...stroke, beat: stroke.beat - taps - rests }, strokes[k]);
        });
        notes.forEach((note, k) => {
          const piston = note.panel * 2 + note.button;
          if (k) assert.ok(note.beat - notes[k - 1].beat >= 0.5);
          // The first cap is at the ring, or the second one, half a beat's rise below it.
          const { height, double } = pistonAt(strokes, piston, note.beat);
          const second = k > 0 && note.beat % 1 === 0.5;
          assert.ok(Math.abs(height - (second ? 1 + 0.5 / 1.5 : 1)) < 1e-9, `seed ${seed} is at ${height}`);
          if (second) assert.ok(double);
        });
        // Between strokes each comes all the way down.
        for (let k = 1; k < strokes.length; k++) assert.notStrictEqual(strokes[k].piston, strokes[k - 1].piston);
      });
    }
  });
}

test('after a pause the judge goes back to a beat', () => {
  const notes = [
    { beat: 0, panel: 0, button: 1, length: 0 }, { beat: 1, panel: 0, button: 2, length: 2 }, { beat: 4, panel: 1, button: 2, length: 0 },
  ];
  const judge = createJudge(notes, 0.5, 0.1);
  judge.press(0, 1, 0);
  judge.press(0, 2, 0.5);
  judge.rewind(1);
  assert.ok(!judge.holding && judge.next === 1, 'the bar has to be held again');
  judge.press(0, 2, 0.5);
  judge.release(1.5);
  judge.rewind(3);
  assert.strictEqual(judge.next, 2, 'what came before is not played again');
  assert.strictEqual(judge.press(1, 2, 2), 'hit');
  assert.ok(judge.done);
});

test('the judge catches every kind of mistake', () => {
  const notes = [
    { beat: 0, panel: 0, button: 1, length: 0 }, { beat: 1, panel: 0, button: 2, length: 1 }, { beat: 3, panel: 1, button: 2, length: 0 },
  ];
  const start = () => createJudge(notes, 0.5, 0.1);
  let judge = start();
  assert.strictEqual(judge.press(0, 3, -0.8), 'ignored', 'fidgeting during the count in');
  assert.strictEqual(judge.press(0, 3, 0), 'miss', 'wrong button');
  assert.strictEqual(judge.press(0, 1, 0), 'ignored', 'too late to put right');
  assert.strictEqual(start().press(1, 1, 0), 'miss', 'wrong panel');
  assert.strictEqual(start().press(0, 1, -0.2), 'miss', 'too early');
  judge = start();
  judge.tick(0.09);
  assert.ok(!judge.failed);
  judge.tick(0.11);
  assert.ok(judge.failed, 'never pressed');
  judge = start();
  judge.press(0, 1, 0);
  judge.press(0, 2, 0.5);
  judge.release(0.7);
  assert.ok(judge.failed && judge.next === 1, 'let go too soon');
  judge = start();
  judge.press(0, 1, 0);
  judge.press(0, 2, 0.5);
  judge.release(0.95);
  assert.ok(!judge.failed);
  assert.strictEqual(judge.press(1, 2, 1.5), 'hit');
  assert.ok(judge.done);
});
