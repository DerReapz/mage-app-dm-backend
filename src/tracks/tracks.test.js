import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, applyToValues, condition, describeChange, diffValues, hurt, joinChanges, levelsOf, limitOf, mend, readTracks, tracksOf } from './tracks.js';

const mage = 'mage-ascension-2e', faerie = 'changeling-the-dreaming-2e';
const zeros = (n) => Array(n).fill(0);
const sheet = (more) => ({ willpower: 5, willBoxes: [1, 1, 1, 1, 2, 0, 0, 0, 0, 0], quintessence: 3, paradox: 0, health: zeros(7), notes: 'Mine', ...more });

test('a sheet is read as what is left of each track', () => {
  assert.deepEqual(readTracks(mage, sheet()), { health: zeros(7), willpower: 4, quintessence: 3, paradox: 0 });
  assert.equal(limitOf(mage, sheet(), 'willpower'), 5);
  assert.equal(limitOf(mage, sheet(), 'paradox'), 10);
  assert.deepEqual(readTracks('an-unknown-edition', {}), {});
});

test('a change touches only what it names, and taking it in twice changes nothing', () => {
  const before = sheet({ health: [1, 0, 0, 0, 0, 0, 0] });
  const patch = { health: { 1: 1 }, willpower: 2 };
  const after = applyChange(mage, before, patch);
  assert.deepEqual(after.health, [1, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(after.willBoxes, [1, 1, 2, 2, 2, 0, 0, 0, 0, 0]);
  assert.equal(after.notes, 'Mine');
  assert.deepEqual(applyChange(mage, after, patch), after);
  assert.deepEqual(applyChange(mage, after, { willpower: 5 }).willBoxes, [1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
});

test('numbers stay within the sheet, and nonsense is left out', () => {
  assert.equal(applyChange(mage, sheet(), { paradox: 99 }).paradox, 10);
  assert.equal(readTracks(mage, applyChange(mage, sheet(), { willpower: 9 })).willpower, 5);
  for (const patch of [null, 'x', { health: 3 }, { health: { 0: 9, 20: 1 } }, { quintessence: '4' }, { notes: 'Changed', arete: 9 }]) {
    assert.deepEqual(applyChange(mage, sheet(), patch), sheet());
  }
  assert.ok(Object.values(tracksOf('constructor')).length === 0);
});

test('the combat page keeps up with the health marks', () => {
  const combat = { wounds: ['Aggravated', 'Normal', '', '', '', '', ''], treated: 2, dead: false, log: ['T1'] };
  const hurtMage = sheet({ health: [1, 1, 0, 0, 0, 0, 0], combat });
  const worse = applyChange(mage, hurtMage, { health: { 2: 1 } }).combat;
  assert.deepEqual([worse.wounds.slice(0, 4), worse.treated, worse.log], [['Aggravated', 'Normal', 'Normal', ''], 2, ['T1']]);
  const better = applyChange(mage, hurtMage, { health: { 1: 0 } }).combat;
  assert.deepEqual([better.wounds.slice(0, 2), better.treated], [['Aggravated', ''], 1]);
});

test('damage fills the levels in order and healing empties them from the worst', () => {
  const extra = { extraBruised: 1, health: zeros(10) };
  const levels = levelsOf(extra, tracksOf(faerie).health);
  assert.deepEqual(levels.slice(0, 2), [[7, 'Extra Bruised'], [0, 'Bruised']]);
  const twice = hurt(hurt(extra.health, levels), levels);
  assert.deepEqual([twice[7], twice[0], condition(twice, levels)], [1, 1, 'Bruised']);
  assert.equal(condition(mend(twice, levels), levels), 'Extra Bruised');
  assert.equal(mend(zeros(10), levels), undefined);
  assert.equal(hurt([...Array(8).fill(1), 0, 0], levels), undefined);
});

test('changes join, and the difference between two sheets is a change', () => {
  assert.deepEqual(joinChanges({ health: { 0: 1 }, willpower: 4 }, { health: { 1: 1 }, willpower: 3 }), { health: { 0: 1, 1: 1 }, willpower: 3 });
  const before = readTracks(mage, sheet()), patch = { health: { 0: 1 }, paradox: 2 };
  assert.deepEqual(diffValues(before, applyToValues(before, patch)), patch);
  assert.deepEqual(diffValues(before, before), {});
});

test('the player reads the result in words', () => {
  const patch = { health: { 0: 1, 1: 1 }, willpower: 2 };
  assert.equal(describeChange(mage, applyChange(mage, sheet(), patch), patch), 'Health: Hurt −1 · Willpower: 2');
});
