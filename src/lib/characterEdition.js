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

function secondEdition(sheet) {
  const valid = (v,max) => Number.isInteger(v) && v>=0 && v<=max;
  return object(sheet) && object(sheet.identity) && typeof sheet.identity.name==='string' &&
    typeof sheet.identity.tradition==='string' && valid(sheet.arete,10) &&
    ['attributes','abilities','spheres'].every(k=>object(sheet[k]) && Object.values(sheet[k]).every(n=>valid(n,5))) &&
    Array.isArray(sheet.health) && sheet.health.length===7 && sheet.health.every(n=>valid(n,2)) &&
    Array.isArray(sheet.willBoxes) && sheet.willBoxes.length===10 && sheet.willBoxes.every(n=>valid(n,2));
}

// Health runs from bashing to aggravated, and Balance above five lifts the Attributes.
function mummy(sheet) {
  const valid = (v,max) => Number.isInteger(v) && v>=0 && v<=max;
  const list = (v,length,max) => Array.isArray(v) && v.length===length && v.every(n=>valid(n,max));
  return object(sheet) && object(sheet.identity) && typeof sheet.identity.name==='string' &&
    typeof sheet.identity.amenti==='string' && ['balance','willpower','sekhem'].every(k=>valid(sheet[k],10)) &&
    [['attributes',10],['abilities',5],['hekau',5]].every(([k,max])=>object(sheet[k]) && Object.values(sheet[k]).every(n=>valid(n,max))) &&
    list(sheet.health,12,3) && list(sheet.willBoxes,10,2) && list(sheet.sekhemBoxes,10,2);
}

function werewolf(sheet) {
  const valid = (v,max) => Number.isInteger(v) && v>=0 && v<=max;
  const list = (v,length,max) => Array.isArray(v) && v.length===length && v.every(n=>valid(n,max));
  return object(sheet) && object(sheet.identity) && ['name','tribe'].every(k=>typeof sheet.identity[k]==='string') &&
    valid(sheet.rank,5) && ['rage','gnosis','willpower'].every(k=>valid(sheet[k],10) && list(sheet[k+'Boxes'],10,2)) &&
    [['attributes',5],['abilities',5],['renown',10],['temporary',10]].every(([k,max])=>object(sheet[k]) && Object.values(sheet[k]).every(n=>valid(n,max))) &&
    list(sheet.health,7,3);
}

const editions = {
  'mage-ascension-2e': ['Mage · 2nd Edition', secondEdition],
  'mummy-the-resurrection': ['Mummy · The Resurrection', mummy],
  'werewolf-the-apocalypse-2e': ['Werewolf · The Apocalypse, 2nd Edition', werewolf],
  [currentProfile]: ['Mage · edition unconfirmed', compatible],
};

const unnamed = new Map([['mummy-the-resurrection', 'Unnamed mummy'], ['werewolf-the-apocalypse-2e', 'Unnamed werewolf']]);
const charts = new Map([['mummy-the-resurrection', 'Group chart'], ['werewolf-the-apocalypse-2e', 'Pack chart']]);
export const chartName = row => charts.get(row.edition_id) || 'Cabal chart';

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
  const [label, check] = Object.hasOwn(editions, id) ? editions[id] : [id];
  const supported = version === 1 && !!check && check(row.sheet);
  const name = (supported && row.sheet.identity?.name) || row.name || unnamed.get(id) || 'Unnamed Mage';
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
