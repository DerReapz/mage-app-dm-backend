import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, readTracks, tracksOf } from '../tracks/tracks.js';
import { atAGlance, copyEnemy, describeEnemy, enemyEditions, intoFight, newEnemy, usualEdition } from './enemies.js';

test('every edition starts with a sheet that can be shown and tracked', () => {
  for (const { id } of enemyEditions) {
    const row = newEnemy(id);
    assert.equal(describeEnemy(row).known, true, id);
    assert.equal(describeEnemy(row).name, 'Unnamed enemy');
    const before = readTracks(id, row.sheet);
    assert.deepEqual(Object.keys(before), Object.keys(tracksOf(id)));
    const hurt = { ...row, sheet: applyChange(id, row.sheet, { health: before.health.with(0, 1), willpower: 0 }) };
    assert.equal(describeEnemy(hurt).known, true, id);
    assert.equal(readTracks(id, hurt.sheet).health[0], 1);
  }
});

test('a copy in a fight leaves the library alone', () => {
  const thug = newEnemy('mage-ascension-2e');
  thug.sheet.identity.name = 'Thug';
  const first = intoFight(thug, 's', []), second = intoFight(thug, 's', [first]);
  assert.deepEqual([first, second].map((e) => e.sheet.identity.name), ['Thug', 'Thug 2']);
  assert.deepEqual([first.session_id, thug.session_id, thug.sheet.identity.name], ['s', null, 'Thug']);
  assert.equal(copyEnemy(first, [thug]).sheet.identity.name, 'Thug 2');
  assert.equal(new Set([thug, first, second].map((e) => e.id)).size, 3);
  assert.notEqual(applyChange(first.edition_id, first.sheet, { health: [1] }).health, thug.sheet.health);
});

test('new enemies use the edition of most players', () => {
  const of = (...list) => usualEdition(list.map((edition_id) => ({ edition_id })));
  assert.equal(of(), 'mage-ascension-2e');
  assert.equal(of('mage-ascension-2e', 'werewolf-the-apocalypse-2e', 'werewolf-the-apocalypse-2e'), 'werewolf-the-apocalypse-2e');
  assert.equal(of('mage-ascension-m20'), 'mage-ascension-2e');
});

test('what an enemy can do, at a glance', () => {
  const { sheet } = newEnemy('mage-ascension-2e');
  sheet.abilities.Firearms = 3; sheet.spheres.Forces = 2; sheet.armor = 'Vest';
  Object.assign(sheet.weapons[0], { Weapon: 'Pistol', Damage: '4', Difficulty: '4' });
  const glance = Object.fromEntries(atAGlance(sheet));
  assert.match(glance.Attributes, /^Strength 1, Dexterity 1/);
  assert.deepEqual([glance.Abilities, glance.Spheres, glance.Weapons, glance.Armour], ['Firearms 3', 'Forces 2', 'Pistol, difficulty 4, damage 4', 'Vest']);
  for (const { id } of enemyEditions) assert.ok(atAGlance(newEnemy(id).sheet).every(([, v]) => typeof v === 'string' && v), id);
});

test('a sheet from a newer version or a damaged one is not opened', () => {
  assert.equal(describeEnemy({ edition_id: 'vampire', sheet: { identity: { name: 'V' } } }).known, false);
  assert.equal(describeEnemy({ edition_id: 'mage-ascension-2e', sheet: {} }).known, false);
});
