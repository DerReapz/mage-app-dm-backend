// Enemies on the sheets of their edition: the DM's library, and copies of them in a fight.
import { describeCharacter, editions } from '../lib/characterEdition.js';
import * as mage from '../editions/mage-ascension-2e/schema.js';
import * as mummy from '../editions/mummy-the-resurrection/schema.js';
import * as werewolf from '../editions/werewolf-the-apocalypse-2e/schema.js';
import * as changeling from '../editions/changeling-the-dreaming-2e/schema.js';
import { nextName } from './fight.js';

const schemas = Object.fromEntries([mage, mummy, werewolf, changeling].map((s) => [s.ID, s]));
export const enemyEditions = Object.keys(schemas).map((id) => ({ id, label: editions[id].label }));

// The edition that most of the players use, for a new enemy.
export function usualEdition(players) {
  const count = (id) => players.filter((p) => p.edition_id === id).length;
  return enemyEditions.map((e) => e.id).reduce((best, id) => (count(id) > count(best) ? id : best));
}

const UNNAMED = 'Unnamed enemy';
export function describeEnemy(row) {
  const { supported, label } = describeCharacter({ ...row, schema_version: 1, name: UNNAMED });
  const known = supported && Object.hasOwn(schemas, row.edition_id);
  const { name, concept } = known ? row.sheet.identity : {};
  return { known, name: name?.trim() || UNNAMED, about: [editions[row.edition_id]?.label ?? label, concept?.trim()].filter(Boolean).join(' · ') };
}

const named = (sheet, name) => ({ ...sheet, identity: { ...sheet.identity, name } });
export const newEnemy = (edition, id = crypto.randomUUID()) => ({ id, session_id: null, edition_id: edition, sheet: schemas[edition].blank(), fight: {} });
export const copyEnemy = (row, library, id = crypto.randomUUID()) => ({ ...newEnemy(row.edition_id, id),
  sheet: named(row.sheet, nextName(describeEnemy(row).name, library.map((e) => describeEnemy(e).name))) });
// What happens in a fight happens to this copy, and the one in the library stays as it is.
export const intoFight = (row, session, fighters, id = crypto.randomUUID()) => ({ ...copyEnemy(row, fighters, id), session_id: session,
  fight: { initiative: null, out: false, note: '' } });

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const words = (key) => key.replace(/^./, (c) => c.toUpperCase());
// What the DM rolls for an enemy, without opening the sheet: [heading, text].
export function atAGlance(sheet) {
  const list = (key) => (Array.isArray(sheet[key]) ? sheet[key] : []);
  const dots = (key) => Object.entries(sheet[key] || {}).filter(([, n]) => n > 0).map(([name, n]) => name + ' ' + n).join(', ');
  const rows = (key) => list(key).filter((r) => text(r?.name)).map((r) => text(r.name) + ' ' + r.value).join(', ');
  const lines = (key) => list(key).map(text).filter(Boolean).join(', ');
  const weapons = list('weapons').filter((w) => text(w.Weapon)).map((w) => [text(w.Weapon),
    ...['Difficulty', 'Damage', 'Range', 'Rate'].filter((k) => text(w[k])).map((k) => k.toLowerCase() + ' ' + text(w[k]))].join(', ')).join('\n');
  const armour = typeof sheet.armor === 'object' && sheet.armor ? Object.entries(sheet.armor).filter(([, v]) => text(v)).map(([k, v]) => k + ' ' + text(v)).join(', ') : text(sheet.armor);
  return [
    ...['attributes', 'abilities'].map((k) => [words(k), dots(k)]),
    ['Arete', sheet.arete > 0 ? String(sheet.arete) : ''], ['Balance', sheet.balance > 0 ? String(sheet.balance) : ''],
    ...['spheres', 'hekau'].map((k) => [words(k), dots(k)]), ['Arts', rows('arts')], ['Realms', dots('realms')],
    ['Gifts', lines('gifts')], ['Rites', lines('rites')], ['Weapons', weapons], ['Armour', armour],
  ].filter(([, value]) => value);
}
