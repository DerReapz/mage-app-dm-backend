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

export function describeCharacter(row) {
  const id = typeof row.edition_id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.edition_id)
    ? row.edition_id : currentProfile;
  const version = Number.isSafeInteger(row.schema_version) && row.schema_version >= 1 ? row.schema_version : 1;
  const label = id === 'mage-ascension-2e' ? 'Mage · 2nd Edition' : id === currentProfile ? 'Mage · edition unconfirmed' : id;
  const supported = version === 1 && (id === 'mage-ascension-2e' ? secondEdition(row.sheet) : id === currentProfile && compatible(row.sheet));
  const name = (supported && row.sheet.identity?.name) || row.name || 'Unnamed Mage';
  return { id, version, name, supported, label: label + ' · schema ' + version };
}

// Use a narrow projection for downloadable session backups. Older servers
// lack the metadata columns until migration 012 is deployed.
export async function sessionCharacters(client, sessionId, backup = false) {
  const query = extended => {
    const columns = ['id', 'name', 'sheet', 'updated_at', 'profiles:player_id(handle)'];
    if (!backup) columns.push('player_id');
    if (extended) columns.push('edition_id', 'schema_version', 'source_char_id');
    const request = client.from('characters').select(columns.join(',')).eq('session_id', sessionId);
    return backup ? request : request.order('updated_at', { ascending: false });
  };
  const result = await query(true);
  if (result.error?.code === '42703' && /\b(edition_id|schema_version|source_char_id)\b/.test(result.error.message)) {
    return query(false);
  }
  return result;
}
