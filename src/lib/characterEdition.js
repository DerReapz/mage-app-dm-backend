import { ID as OTHER_GAME, validate, willpower } from '../editions/world-of-darkness/schema.js';

const currentProfile = 'mage-ascension-unconfirmed';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const scalar = value => value == null || ['string', 'number', 'boolean'].includes(typeof value);

const narrativeKeys = ['appearance', 'distFeatures', 'history', 'possessions', 'notes', 'awakening'];

export function narrativeFields(sheet) {
  return narrativeKeys.filter(key => sheet[key]);
}

// Check the portions the current dashboard iterates or renders as text.
// Never use these fields to identify an edition.
function compatible(sheet) {
  if (!object(sheet)) return false;
  for (const key of ['identity', 'physical', 'social', 'mental']) {
    if (sheet[key] != null && !object(sheet[key])) return false;
  }
  for (const key of ['health', 'willpower', 'paradox', 'arete', 'quint']) {
    // A missing track inherits defaults; an explicit null would replace the
    // default and crash the view's .map() or .filter().
    if (Object.hasOwn(sheet, key) && (!Array.isArray(sheet[key]) || !sheet[key].every(scalar))) return false;
  }
  for (const key of ['physSkills', 'socSkills', 'mentSkills', 'spheres', 'backgrounds', 'merits', 'flaws', 'weapons']) {
    const rows = sheet[key];
    if (rows != null && (!Array.isArray(rows) || !rows.every(row => object(row) &&
      ['name','label','spec','value','dmg'].every(field => scalar(row[field]))))) return false;
  }
  return ['name','tradition','concept','chronicle','ambition','desire','avatar','paradigm','tutor']
    .every(field => scalar(sheet.identity?.[field])) &&
    [...narrativeKeys, 'xpTotal', 'xpSpent']
      .every(field => scalar(sheet[field]));
}

// The parts of a sheet that a page for its edition needs. Anything else falls back to the
// read-only data, so a damaged sheet can never break the dashboard.
const within = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const track = (v, length, max) => Array.isArray(v) && v.length === length && v.every(n => within(n, max));
const ratings = (v, max) => object(v) && Object.values(v).every(n => within(n, max));
const named = (sheet, ...keys) => object(sheet) && object(sheet.identity) &&
  ['name', ...keys].every(k => typeof sheet.identity[k] === 'string');

function secondEdition(sheet) {
  return named(sheet, 'tradition') && within(sheet.arete, 10) &&
    ['attributes', 'abilities', 'spheres'].every(k => ratings(sheet[k], 5)) &&
    track(sheet.health, 7, 2) && track(sheet.willBoxes, 10, 2);
}

// Health runs from bashing to aggravated, and Balance above five lifts the Attributes.
function mummy(sheet) {
  return named(sheet, 'amenti') && ['balance', 'willpower', 'sekhem'].every(k => within(sheet[k], 10)) &&
    ratings(sheet.attributes, 10) && ratings(sheet.abilities, 5) && ratings(sheet.hekau, 5) &&
    track(sheet.health, 12, 3) && track(sheet.willBoxes, 10, 2) && track(sheet.sekhemBoxes, 10, 2);
}

function werewolf(sheet) {
  return named(sheet, 'tribe') && within(sheet.rank, 5) &&
    ['rage', 'gnosis', 'willpower'].every(k => within(sheet[k], 10) && track(sheet[k + 'Boxes'], 10, 2)) &&
    ratings(sheet.attributes, 5) && ratings(sheet.abilities, 5) && ratings(sheet.renown, 10) && ratings(sheet.temporary, 10) &&
    track(sheet.health, 7, 3);
}

// A kith can lift an Attribute to seven. Both kinds of health hold up to three extra levels.
function changeling(sheet) {
  return named(sheet, 'kith', 'seeming') && ['banality', 'temporaryBanality'].every(k => within(sheet[k], 10)) &&
    ['glamour', 'willpower'].every(k => within(sheet[k], 10) && track(sheet[k + 'Boxes'], 10, 2)) &&
    ratings(sheet.attributes, 7) && ratings(sheet.abilities, 5) && ratings(sheet.realms, 5) &&
    within(sheet.extraBruised, 3) && ['health', 'chimerical'].every(k => track(sheet[k], 10, 2));
}

const mage = {
  unnamed: 'Unnamed Mage', chart: 'Cabal chart',
  group: s => s.identity?.tradition,
  rating: ['Arete', s => Number.isInteger(s.arete) ? s.arete : (s.arete || []).filter(Boolean).length],
};
// One entry for each edition. `check` decides if its page can show a sheet, `group` and
// `rating` fill the character list, `reward` names it on the Rewards tab, and `update` is the
// database update that allows rewards. Its page is in screens/CharacterSheetView.jsx.
export const editions = {
  'mage-ascension-2e': { ...mage, label: 'Mage · 2nd Edition', check: secondEdition, reward: 'Second Edition', update: '017' },
  'mummy-the-resurrection': { label: 'Mummy · The Resurrection', check: mummy, unnamed: 'Unnamed mummy', chart: 'Group chart',
    group: s => s.identity.amenti, rating: ['Balance', s => s.balance], reward: 'Mummy', update: '023' },
  'werewolf-the-apocalypse-2e': { label: 'Werewolf · The Apocalypse, 2nd Edition', check: werewolf, unnamed: 'Unnamed werewolf', chart: 'Pack chart',
    group: s => s.identity.tribe, rating: ['Rank', s => s.rank], reward: 'Werewolf', update: '027' },
  'changeling-the-dreaming-2e': { label: 'Changeling · The Dreaming, 2nd Edition', check: changeling, unnamed: 'Unnamed changeling', chart: 'Motley chart',
    group: s => [s.identity.kith, s.identity.seeming].filter(Boolean).join(' '), rating: ['Glamour', s => s.glamour], reward: 'Changeling', update: '030' },
  // Any other game. Its sheet describes itself, so one entry is enough for all of them.
  [OTHER_GAME]: { label: 'World of Darkness · other game', check: sheet => validate(sheet).valid, unnamed: 'Unnamed character', chart: 'Group chart',
    group: s => s.game.name, rating: ['Willpower', willpower] },
  [currentProfile]: { ...mage, label: 'Mage · edition unconfirmed', check: compatible },
};
const editionOf = id => Object.hasOwn(editions, id) ? editions[id] : mage;
export const chartName = row => editionOf(row.edition_id).chart;

// The two lines under a name in the character list. Only for a sheet that can be shown.
export function characterSummary(row) {
  const { group, rating: [label, value] } = editionOf(row.edition_id);
  return { group: group(row.sheet) || '—', rating: label.toUpperCase() + '\u00a0' + value(row.sheet) };
}

const rewarded = Object.entries(editions).filter(([, e]) => e.reward);
// "Second Edition, Mummy, Werewolf and Changeling"
export const rewardNames = rewarded.map(([, e]) => e.reward).join(', ').replace(/, ([^,]*)$/, ' and $1');
// Characters that could be rewarded, if the database knew their edition.
export const waitingEditions = (rows, allowed) => rewarded.filter(([id]) => !allowed.includes(id) && rows.some(r => canReward(r, [id])))
  .map(([id, e]) => ({ id, name: e.reward, update: e.update }));

// Which editions the database lets a DM reward. Before update 023 it cannot say, and only
// 2nd Edition works. A failed check answers null, so that it can be made again.
export async function rewardEditions(client) {
  const { data, error } = await client.rpc('reward_editions');
  if (!error) return data;
  return error.code === 'PGRST202' ? ['mage-ascension-2e'] : null;
}

export const canReward = (row, allowed) => allowed.includes(row.edition_id) && row.schema_version === 1 &&
  !!row.source_char_id && describeCharacter(row).supported;

export function describeCharacter(row) {
  const id = typeof row.edition_id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.edition_id)
    ? row.edition_id : currentProfile;
  const version = Number.isSafeInteger(row.schema_version) && row.schema_version >= 1 ? row.schema_version : 1;
  const { label = id, check, unnamed } = editionOf(id);
  const supported = version === 1 && !!check && check(row.sheet);
  // The player app calls every shared character without a name an Unnamed Mage.
  const shared = row.name === mage.unnamed ? '' : row.name;
  const name = (supported && row.sheet.identity?.name) || shared || unnamed;
  return { id, version, name, supported, label: label + ' · schema ' + version };
}

// Older servers lack the metadata columns until migration 012 is deployed.
export async function sessionCharacters(client, sessionId) {
  const query = extended => {
    const columns = ['id', 'name', 'sheet', 'updated_at', 'profiles:player_id(handle)', 'player_id'];
    if (extended) columns.push('edition_id', 'schema_version', 'source_char_id');
    return client.from('characters').select(columns.join(',')).eq('session_id', sessionId).order('updated_at', { ascending: false });
  };
  const result = await query(true);
  if (result.error?.code === '42703' && /\b(edition_id|schema_version|source_char_id)\b/.test(result.error.message)) {
    return query(false);
  }
  return result;
}
