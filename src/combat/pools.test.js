import test from 'node:test';
import assert from 'node:assert/strict';
import * as mage from '../editions/mage-ascension-2e/schema.js';
import * as mummy from '../editions/mummy-the-resurrection/schema.js';
import * as werewolf from '../editions/werewolf-the-apocalypse-2e/schema.js';
import * as changeling from '../editions/changeling-the-dreaming-2e/schema.js';
import { attack, damage, damageDice, fighter, pool, rolls } from './pools.js';

const made = (edition, change) => { const sheet = edition.blank(); change?.(sheet); return sheet; };
const roll = (who, id) => rolls(who).find((r) => r.id === id);

test('every edition has the rolls of a fight', () => {
  for (const edition of [mage, mummy, werewolf, changeling]) {
    const who = fighter(edition.ID, edition.blank());
    for (const { label, dice, difficulty, parts } of rolls(who)) assert.ok(Number.isInteger(dice) && difficulty >= 2 && difficulty <= 10 && parts, `${edition.ID} ${label}`);
    assert.equal(who.down, false);
  }
  assert.equal(roll(fighter(mage.ID, mage.blank()), 'arete')?.dice, mage.blank().arete);
  assert.equal(roll(fighter(werewolf.ID, werewolf.blank()), 'arete'), undefined);
});

test('wounds take dice, and nobody has fewer than none', () => {
  const hurt = (n) => (s) => { s.attributes.Dexterity = 3; s.attributes.Stamina = 3; s.abilities.Dodge = 2; s.health.fill(1, 0, n); };
  const who = fighter(mage.ID, made(mage, hurt(4)));
  assert.deepEqual([who.state, who.penalty], ['Wounded −2', 2]);
  assert.deepEqual(roll(who, 'dodge'), { id: 'dodge', label: 'Dodge', dice: 3, difficulty: 6, parts: 'Dexterity 3 + Dodge 2 − wounds 2' });
  assert.equal(roll(who, 'soak').dice, 1);
  assert.equal(roll(fighter(werewolf.ID, made(werewolf, hurt(4))), 'soak').dice, 3);
  assert.equal(pool(fighter(mage.ID, made(mage, hurt(6))), 'Wits').dice, 0);
  assert.equal(fighter(mage.ID, made(mage, hurt(7))).down, true);
  assert.equal(fighter(mummy.ID, made(mummy, hurt(9))).down, true);
});

test('armour in 2nd Edition Mage adds soak and makes Dexterity harder', () => {
  const who = fighter(mage.ID, made(mage, (s) => { s.combat = { armour: 3 }; }));
  assert.equal(roll(who, 'soak').dice, 4);
  assert.equal(roll(who, 'dodge').difficulty, 8);
  assert.equal(roll(who, 'initiative').difficulty, 4);
});

test('a weapon is rolled as the sheet says', () => {
  const who = fighter(mage.ID, made(mage, (s) => {
    Object.assign(s.attributes, { Strength: 2, Dexterity: 3 }); s.abilities.Firearms = 2; s.abilities.Melee = 1;
    Object.assign(s.weapons[0], { Weapon: 'Heavy pistol', Difficulty: '8', Damage: '5' });
    Object.assign(s.weapons[2], { Weapon: 'Knife', Damage: 'Str + 1' });
    Object.assign(s.weapons[3], { Weapon: 'Net', Damage: 'special' });
  }));
  const [pistol, knife, net] = who.weapons;
  assert.deepEqual([attack(who, pistol).dice, attack(who, pistol).difficulty, damage(who, pistol).dice], [5, 8, 5]);
  assert.deepEqual([attack(who, knife).dice, attack(who, knife).difficulty, damage(who, knife).dice], [4, 6, 3]);
  assert.equal(attack(who, knife, 'Brawl').parts, 'Dexterity 3 + Brawl 0');
  assert.equal(damage(who, net), null);
});

test('damage as people write it', () => {
  for (const [value, dice] of [['4', 4], ['Str', 3], ['Strength+2', 5], ['str - 1', 2], ['6L', 6], ['', null], ['L', null], ['2d6', null], ['Str-9', 0]])
    assert.equal(damageDice(value, 3), dice, value);
});

test('a werewolf fights with the attributes of the form', () => {
  const who = fighter(werewolf.ID, werewolf.blank(), { form: 'Crinos' });
  assert.equal(roll(who, 'fist').dice, 5);
  assert.equal(roll(fighter(werewolf.ID, werewolf.blank()), 'fist').dice, 1);
});

test('a mummy adds to one die for initiative', () => {
  const who = fighter(mummy.ID, made(mummy, (s) => { s.attributes.Dexterity = 3; s.attributes.Wits = 2; s.armor.rating = '2'; }));
  assert.deepEqual([roll(who, 'initiative').dice, roll(who, 'initiative').add, roll(who, 'soak').dice], [1, 5, 3]);
});
