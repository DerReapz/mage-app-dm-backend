// What someone can roll in a fight, read from their sheet. Keep src/combat/pools.js identical in the
// player and DM apps. The rules are in docs/character-sheet-editions/COMBAT-POOLS.md of the player app.
import { condition, levelsOf, tracksOf } from '../tracks/tracks.js';
import { forms, inForm } from '../editions/werewolf-the-apocalypse-2e/schema.js';

const MAGE = 'mage-ascension-2e', MUMMY = 'mummy-the-resurrection', WEREWOLF = 'werewolf-the-apocalypse-2e';
const ARMOUR = [[0, 0], [1, 0], [2, 1], [3, 2], [4, 3], [6, 4]]; // 2nd Edition Mage: soak dice, and what it adds to Dexterity difficulties
const STANDARD = 6;
export const FIGHTING = ['Brawl', 'Melee', 'Firearms', 'Do'];
export const formsOf = (edition) => (edition === WEREWOLF ? Object.keys(forms) : []);

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const whole = (v) => (/^\d{1,2}$/.test(text(v)) ? Number(v) : null);

// Dice of damage: a number, or Strength with something added. Null when it says something else.
export function damageDice(value, strength) {
  const found = /^(str(?:ength)?)?\s*([+-]?\s*\d{1,2})?\s*[BLA]?$/i.exec(text(value));
  if (!found || (!found[1] && !found[2])) return null;
  const n = (found[1] ? strength : 0) + Number((found[2] || '0').replace(/\s/g, ''));
  return n >= 0 ? n : 0;
}

// A weapon with ammunition is fired. The player can choose another ability.
const guess = (w) => (text(w.Rate) || text(w.Clip) || text(w.Ammo) || /pistol|rifle|gun|revolver|smg|bow/i.test(w.Weapon) ? 'Firearms'
  : /punch|kick|claw|bite|fist|grapple/i.test(w.Weapon) ? 'Brawl' : 'Melee');

export function fighter(edition, sheet, { form } = {}) {
  const attributes = { ...sheet.attributes, ...(edition === WEREWOLF && Object.hasOwn(forms, form ?? '') ? Object.fromEntries(inForm(sheet, form)) : {}) };
  const track = tracksOf(edition).health, state = track ? condition(sheet.health, levelsOf(sheet, track)) : 'Unhurt';
  const penalty = Number(/−(\d)$/.exec(state)?.[1] ?? 0);
  // Everything from Incapacitated on.
  const down = track ? track.names.slice(track.names.indexOf('Incapacitated')).includes(state) : false;
  const worn = edition === MAGE ? ARMOUR[sheet.combat?.armour ?? 0] : [edition === MUMMY ? whole(sheet.armor?.rating) ?? 0 : 0, 0];
  const weapons = (Array.isArray(sheet.weapons) ? sheet.weapons : []).flatMap((w, i) => (text(w.Weapon) ? [{ id: i, name: text(w.Weapon), skill: guess(w),
    difficulty: whole(w.Difficulty), damage: damageDice(w.Damage, attributes.Strength),
    about: ['Difficulty', 'Damage', 'Range', 'Rate', 'Clip', 'Ammo'].filter((k) => text(w[k])).map((k) => `${k} ${text(w[k])}`).join(' · ') }] : []));
  const armour = typeof sheet.armor === 'string' ? text(sheet.armor) : [text(sheet.armor?.class), text(sheet.armor?.description)].filter(Boolean).join(', ');
  return { edition, attributes, abilities: sheet.abilities, state, penalty, down, worn, weapons, armour, arete: sheet.arete, willpower: sheet.willpower };
}

const sum = (parts) => parts.map(([name, n], i) => (i ? (n < 0 ? ' − ' : ' + ') : '') + name + ' ' + Math.abs(n)).join('');
const limit = (n) => Math.min(10, Math.max(2, n));
const build = (parts, more) => ({ dice: Math.max(0, parts.reduce((all, [, n]) => all + n, 0)), parts: sum(parts), ...more });
const wounds = (who) => (who.penalty ? [['wounds', -who.penalty]] : []);

// Any attribute, with an ability or without one.
export function pool(who, attribute, ability, difficulty = STANDARD) {
  return build([[attribute, who.attributes[attribute]], ...(ability ? [[ability, who.abilities[ability] ?? 0]] : []), ...wounds(who)],
    { difficulty: limit(difficulty + (attribute === 'Dexterity' ? who.worn[1] : 0)) });
}

// The rolls that everybody has.
export function rolls(who) {
  const mage = who.edition === MAGE;
  // Mummy counts in the later way: one die, and Dexterity and Wits are added to it.
  const initiative = who.edition === MUMMY ? { dice: 1, difficulty: STANDARD, add: Math.max(0, who.attributes.Dexterity + who.attributes.Wits),
    parts: `1 die, then add Dexterity ${who.attributes.Dexterity} + Wits ${who.attributes.Wits}` } : pool(who, 'Wits', 'Alertness', 4);
  // Wounds take dice from soak only in 2nd Edition Mage.
  const soak = build([['Stamina', who.attributes.Stamina], ...(who.worn[0] ? [['armour', who.worn[0]]] : []), ...(mage ? wounds(who) : [])], { difficulty: STANDARD });
  return [
    { id: 'initiative', label: 'Initiative', ...initiative },
    { id: 'dodge', label: 'Dodge', ...pool(who, 'Dexterity', 'Dodge') },
    { id: 'soak', label: 'Soak', ...soak },
    { id: 'brawl', label: 'Unarmed attack', ...pool(who, 'Dexterity', 'Brawl') },
    { id: 'fist', label: 'Unarmed damage', ...build([['Strength', who.attributes.Strength], ...(mage ? wounds(who) : [])], { difficulty: STANDARD }) },
    { id: 'willpower', label: 'Willpower', ...build([['Willpower', who.willpower], ...(mage ? wounds(who) : [])], { difficulty: STANDARD }) },
    ...(who.arete > 0 ? [{ id: 'arete', label: 'Arete', ...build([['Arete', who.arete]], { difficulty: STANDARD }) }] : []),
  ];
}

export const attack = (who, weapon, skill = weapon.skill) => ({ label: `${weapon.name} attack`, ...pool(who, 'Dexterity', skill, weapon.difficulty ?? STANDARD) });
// Null when the sheet has no damage that can be read as dice.
export const damage = (who, weapon) => (weapon.damage === null ? null
  : { label: `${weapon.name} damage`, ...build([['Damage', weapon.damage], ...(who.edition === MAGE ? wounds(who) : [])], { difficulty: STANDARD }) });
