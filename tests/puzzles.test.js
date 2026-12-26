'use strict';

// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { createRandom, permutations, createMatchPuzzle } = require('../puzzles.js');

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
