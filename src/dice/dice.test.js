import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DICE, EASIEST, HARDEST, clampDice, d10, isSuccess, rerollTens, rollDice, rollPool, tally, tensToReroll } from './dice.js';

test('every face of a D10 is equally likely', () => {
  const faces = Array(11).fill(0);
  for (let byte = 0; byte < 250; byte++) faces[d10(() => byte)]++;
  assert.deepEqual(faces, [0, ...Array(10).fill(25)]);
  // Bytes that would favour the low faces are rolled again.
  const bytes = [255, 250, 9];
  assert.equal(d10(() => bytes.shift()), 10);
});

test('rolls the number of dice asked for, highest first', () => {
  const faces = [3, 10, 1, 7];
  assert.deepEqual(rollDice(4, () => faces.shift()), [10, 7, 3, 1]);
  assert.deepEqual(rollDice(0), []);
  assert.equal(rollDice(999).length, MAX_DICE);
  assert.ok(rollDice(MAX_DICE).every((v) => Number.isInteger(v) && v >= 1 && v <= 10));
});

test('the number of dice stays between none and the maximum', () => {
  assert.deepEqual([-1, 0, 5, MAX_DICE + 1].map(clampDice), [0, 0, 5, MAX_DICE]);
});

test('a die succeeds when it reaches the difficulty', () => {
  assert.deepEqual([5, 6, 7].map((v) => isSuccess(v, 6)), [false, true, true]);
  assert.equal(isSuccess(1, EASIEST), false);
  assert.equal(isSuccess(10, HARDEST), true);
});

test('counts the successes, the tens and the ones', () => {
  assert.equal(tally([10, 10, 6, 5, 1], 6), '3 successes · 2 tens · 1 one');
  assert.equal(tally([10, 10, 6, 5, 1], 10), '2 successes · 2 tens · 1 one');
  assert.equal(tally([6, 5], 6), '1 success · 0 tens · 0 ones');
});

test('each 10 is rolled again and adds to the total', () => {
  const first = [[10, 10, 6, 1]];
  assert.equal(tensToReroll(first), 2);
  const faces = [10, 3];
  const second = rerollTens(first, () => faces.shift());
  assert.deepEqual(second, [[10, 10, 6, 1], [10, 3]]);
  assert.equal(tally(second.flat(), 6), '4 successes · 3 tens · 1 one');
  // Only the new 10 is left to roll, and a roll without one ends it.
  const third = rerollTens(second, () => 7);
  assert.deepEqual(third.at(-1), [7]);
  assert.equal(tally(third.flat(), 6), '5 successes · 3 tens · 1 one');
  assert.equal(tensToReroll(third), 0);
  assert.equal(rerollTens(third), third);
});

test('Paradox dice are part of the total, not extra', () => {
  const sizes = (total, paradox) => { const pool = rollPool(total, paradox); return [pool.dice[0].length, pool.paradox[0].length]; };
  assert.deepEqual(sizes(10, 2), [8, 2]);
  assert.deepEqual(sizes(10, 0), [10, 0]);
  assert.deepEqual(sizes(3, 7), [0, 3]);
});
