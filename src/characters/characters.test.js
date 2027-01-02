import test from 'node:test';
import assert from 'node:assert/strict';
import { answerOrder, asText, byName, keepSame, pools, withValues } from './characters.js';
import { blank as mage } from '../editions/mage-ascension-2e/schema.js';
import { blank as werewolf } from '../editions/werewolf-the-apocalypse-2e/schema.js';
import { readTracks } from '../tracks/tracks.js';

const row = (id, name, more = {}) => {
  const sheet = mage();
  sheet.identity.name = name;
  return { id, name, edition_id: 'mage-ascension-2e', schema_version: 1, updated_at: '2027-01-01', sheet, ...more };
};

test('characters are in the order of their names, whoever saved last', () => {
  const rows = [row('3', 'Wren'), row('2', 'Adelita'), row('1', 'Adelita')];
  assert.deepEqual(byName(rows).map((r) => r.id), ['1', '2', '3']);
  assert.equal(rows[0].id, '3', 'the list itself stays as it was');
});

test('a reload keeps the characters that did not change', () => {
  const before = [row('1', 'Adelita'), row('2', 'Jonah')], after = structuredClone(before);
  after[1].sheet.health[0] = 1;
  const next = keepSame(before, after);
  assert.equal(next[0], before[0]);
  assert.equal(next[1], after[1]);
  assert.deepEqual(keepSame([], after), after);
  assert.deepEqual(keepSame(before, [after[1]]), [after[1]], 'whoever left is gone');
});

test('a sheet shows what the DM changed before the player has taken it in', () => {
  const one = row('1', 'Adelita'), values = readTracks(one.edition_id, one.sheet);
  assert.equal(withValues(one, undefined), one.sheet);
  assert.equal(withValues(one, values), one.sheet, 'nothing changed, so nothing is drawn again');
  const hurt = withValues(one, { ...values, health: [1, 1, 0, 0, 0, 0, 0], willpower: 3 });
  assert.deepEqual(hurt.health, [1, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(hurt.willBoxes.slice(0, 5), [1, 1, 1, 2, 2]);
  assert.deepEqual(one.sheet.health, [0, 0, 0, 0, 0, 0, 0]);
});

test('the header has Willpower first, then the other pools', () => {
  const one = row('1', 'Adelita');
  one.sheet.willBoxes[4] = 2;
  one.sheet.quintessence = 5;
  assert.deepEqual(pools(one), [['Will', '4/5'], ['Quint', '5'], ['Paradox', '0']]);
  assert.deepEqual(pools(one, { ...readTracks(one.edition_id, one.sheet), paradox: 2 })[2], ['Paradox', '2']);
  const wolf = { ...one, edition_id: 'werewolf-the-apocalypse-2e', sheet: werewolf() };
  assert.deepEqual(pools(wolf).map(([name]) => name), ['Will', 'Rage', 'Gnosis']);
});

test('characters that can only be looked at have no pools and keep their sheet', () => {
  for (const one of [row('1', 'Old', { edition_id: undefined, sheet: { identity: { name: 'Old' } } }),
    row('2', 'New', { edition_id: 'vampire-the-masquerade' }), row('3', 'Broken', { sheet: null })]) {
    assert.deepEqual(pools(one), []);
    assert.equal(withValues(one, undefined), one.sheet);
  }
});

test('a pool that is missing on a damaged sheet is left out', () => {
  const one = row('1', 'Adelita');
  delete one.sheet.quintessence;
  delete one.sheet.willpower;
  assert.deepEqual(pools(one), [['Paradox', '0']]);
});

test('a name that is not text does not stop the list', () => {
  const old = { id: '1', sheet: { identity: { name: 47 } } };
  assert.deepEqual(byName([row('2', 'Adelita'), old, row('3', 'Jonah')]).map((r) => r.id), ['1', '2', '3']);
});

test('whatever did not fit on a page can be shown', () => {
  assert.deepEqual(asText([['Gear', 'Rope'], ['Gear', { name: 'Rope' }], ['Gear', 7], ['Gear', undefined]]),
    [['Gear', 'Rope'], ['Gear', '{"name":"Rope"}'], ['Gear', '7'], ['Gear', '']]);
});

test('only an answer older than what is shown is left out', () => {
  const order = answerOrder();
  const one = order.ask(), two = order.ask(), three = order.ask();
  assert.equal(order.busy(), true);
  assert.equal(order.use(one), true, 'shown while later ones are still on their way');
  assert.equal(order.use(three), true);
  assert.equal(order.use(two), false);
  assert.equal(order.newest(three), true);
  assert.equal(order.newest(two), false);
  assert.equal(order.busy(), false);
});

test('an answer from before a player left is not shown', () => {
  const order = answerOrder(), before = order.ask();
  order.forget();
  const after = order.ask();
  assert.equal(order.busy(), true, 'so a second one who leaves counts too');
  assert.equal(order.use(before), false);
  assert.equal(order.use(after), true);
});
