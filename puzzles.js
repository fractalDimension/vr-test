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

if (typeof module !== 'undefined') module.exports = { createRandom, shuffle, permutations, createMatchPuzzle };
