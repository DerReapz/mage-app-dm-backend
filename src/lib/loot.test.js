import assert from 'node:assert/strict';
import test from 'node:test';
import { answerable, awaiting, colourOf, lootError, rewardFields, rewardLabel, tapTarget } from './loot.js';

const offer = {
  status: 'open',
  players: [
    { id: 'a', name: 'Ada', active: true, answer: true },
    { id: 'b', name: 'Bram', active: true, answer: null },
    { id: 'c', name: 'Cato', active: false, answer: null },
  ],
  items: [{ id: '1', holder: 'a' }, { id: '2', holder: null }, { id: '3', holder: 'c' }],
};
const [held, free, awayHeld] = offer.items;

test('a tap takes a free item, puts back your own, and leaves others alone', () => {
  assert.equal(tapTarget(offer, free, 'a'), 'a');
  assert.equal(tapTarget(offer, held, 'a'), null);
  assert.equal(tapTarget(offer, held, 'b'), undefined);
  assert.equal(tapTarget(offer, awayHeld, 'b'), null, 'an away player cannot release it themselves');
});

test('only a full split can be confirmed', () => {
  assert.equal(answerable(offer), false);
  assert.equal(answerable({ ...offer, items: [held, awayHeld] }), true);
  assert.equal(answerable({ ...offer, status: 'delivered', items: [held] }), false);
});

test('the group waits for active players and for anyone who disagrees', () => {
  assert.deepEqual(awaiting(offer).map(p => p.name), ['Bram']);
  const angry = { ...offer, players: offer.players.map(p => p.id === 'c' ? { ...p, answer: false } : p) };
  assert.deepEqual(awaiting(angry).map(p => p.name), ['Bram', 'Cato']);
});

test('each player keeps one colour on every screen', () => {
  const colours = offer.players.map(p => colourOf(offer.players, p.id));
  assert.equal(new Set(colours).size, 3);
  assert.deepEqual([...offer.players].reverse().map(p => colourOf([...offer.players].reverse(), p.id)).reverse(), colours);
});

test('rewards read the same everywhere', () => {
  assert.equal(rewardLabel({ kind: 'xp', quantity: 3 }), '3 XP');
  assert.equal(rewardLabel({ kind: 'item', quantity: 1, item: 'Lamp' }), 'Lamp');
  assert.equal(rewardLabel({ kind: 'item', quantity: 2, item: 'Lamp' }), '2 × Lamp');
  assert.equal(rewardFields({ kind: 'talisman', details: { Level: '3', Arete: '', Appearance: 'Ash' } }), 'Level 3 · Appearance: Ash');
  assert.equal(rewardFields({ kind: 'item', details: {} }), '');
});

test('a missing database update is explained', () => {
  assert.match(lootError({ code: 'PGRST202', message: 'x' }), /018/);
  assert.equal(lootError({ code: 'P0001', message: 'Ada already has this item' }), 'Ada already has this item');
  assert.match(lootError({ message: 'TypeError: Failed to fetch' }), /connection/i);
});
