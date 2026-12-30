import test from 'node:test';
import assert from 'node:assert/strict';
import { START, acting, groups, inOrder, nextName, shown, step } from './fight.js';

const who = (id, initiative = null, out = false) => ({ id, name: id, initiative, out });
const ids = (list) => list.map((e) => e.id).join('');

test('copies are numbered', () => {
  assert.equal(nextName('Thug', []), 'Thug');
  assert.equal(nextName('Thug', ['Thug']), 'Thug 2');
  assert.equal(nextName('Thug 2', ['Thug', 'Thug 2', 'Thug 10', 'Thugee', 'Thug boss']), 'Thug 11');
  assert.equal(nextName('HIT Mark 5', []), 'HIT Mark 5');
});

test('the highest initiative acts first, and nobody without one', () => {
  const all = [who('a'), who('b', 3), who('c', 7), who('d', 0), who('e', 9, true)];
  assert.equal(ids(inOrder(all)), 'ecbda');
  assert.equal(ids(acting(all)), 'cbd');
  assert.equal(ids(acting([who('b'), who('a')])), 'ab');
});

test('turns go round, and back again', () => {
  const all = [who('a', 5), who('b', 4), who('c', 3)];
  let state = START; const seen = [];
  for (let i = 0; i < 5; i++) { state = step(all, state); seen.push(state.round + state.turn); }
  assert.deepEqual(seen, ['1a', '1b', '1c', '2a', '2b']);
  state = step(all, step(all, state, -1), -1);
  assert.deepEqual(state, { round: 1, turn: 'c' });
  assert.deepEqual(step(all, { round: 1, turn: 'a' }, -1), START);
});

test('it goes on from the place of someone who is defeated', () => {
  const all = [who('a', 5), who('b', 4, true), who('c', 3)];
  assert.deepEqual(step(all, { round: 1, turn: 'b' }), { round: 1, turn: 'c' });
  assert.deepEqual(step(all, { round: 1, turn: 'b' }, -1), { round: 1, turn: 'a' });
  assert.deepEqual(step([who('a', 5), who('c', 3, true)], { round: 1, turn: 'c' }), { round: 2, turn: 'a' });
  assert.deepEqual(step([who('a', 5, true)], { round: 2, turn: 'a' }), { round: 2, turn: null });
  assert.deepEqual(step(all, { round: 2, turn: 'gone' }), { round: 2, turn: 'a' });
});

test('the list stays still until the fight starts, and is the turn order after that', () => {
  const all = [who('a'), who('b', 3), who('c', 7), who('d', 9, true)];
  const parts = (started) => Object.values(groups(all, started)).map(ids);
  assert.deepEqual(parts(false), ['abc', '', 'd']);
  assert.deepEqual(parts(true), ['cb', 'a', 'd']);
  assert.deepEqual(Object.values(groups([who('b'), who('a')], true)).map(ids), ['ab', '', '']);
});

test('players see names in turn order and nothing else', () => {
  const all = [{ ...who('a', 3), row: { sheet: { health: [1] } } }, { ...who('b', 7), player: { id: 'b', player_id: 'ada', sheet: {} } }, who('c', 9, true), who('d')];
  assert.deepEqual(shown(all, { round: 2, turn: 'a' }), { round: 2, turn: 'a', line: [{ id: 'b', name: 'b', player: 'ada' }, { id: 'a', name: 'a' }] });
  assert.deepEqual(shown(all, { round: 2, turn: null }), { round: 1, turn: null, line: [] });
});
