import test from 'node:test';
import assert from 'node:assert/strict';
import { describeCharacter, narrativeFields, sessionCharacters } from './characterEdition.js';

const row = { name: 'Test', sheet: { identity: { name: 'Ada' }, arete: [true] } };
test('legacy sheets use the unconfirmed profile, never a named publication edition', () => {
  const view = describeCharacter(row);
  assert.equal(view.supported, true);
  assert.equal(view.name, 'Ada');
  assert.match(view.label, /unconfirmed/);
  assert.equal(view.version, 1);
});

test('unknown, future and malformed sheets use the original read-only data', () => {
  for (const other of [{ edition_id: 'other' }, { schema_version: 12 }, { sheet: { health: 5 } },
    { sheet: { spheres: [null] } }, { sheet: { identity: { name: {} } } }]) {
    const input = { ...row, ...other };
    const before = structuredClone(input);
    assert.equal(describeCharacter(input).supported, false);
    assert.deepEqual(input, before);
  }
});

test('session backup requests metadata, with a restricted legacy retry', async () => {
  const calls = [];
  let code = '42703';
  const client = { from: () => ({ select(columns) {
    calls.push(columns);
    return { eq: () => columns.includes('edition_id') ?
      { error: { code, message: 'missing edition_id' } } : { data: [row] } };
  } }) };
  assert.deepEqual((await sessionCharacters(client, 's', true)).data, [row]);
  assert.match(calls[0], /edition_id,schema_version,source_char_id/);
  assert.equal(calls.length, 2);
  code = '42501';
  assert.equal((await sessionCharacters(client, 's', true)).error.code, code);
  assert.equal(calls.length, 3);
});

test('explicit null tracks fall back to read-only data while omitted tracks retain defaults', () => {
  assert.equal(describeCharacter({ sheet: {} }).supported, true);
  for (const track of ['health', 'willpower', 'arete', 'quint', 'paradox']) {
    const sheet = { [track]: null };
    assert.equal(describeCharacter({ sheet }).supported, false);
    assert.equal(sheet[track], null);
  }
});

test('each narrative field can be the only visible one', () => {
  assert.deepEqual(narrativeFields({ notes: '' }), []);
  for (const key of ['appearance', 'distFeatures', 'history', 'possessions', 'notes', 'awakening']) {
    assert.deepEqual(narrativeFields({ [key]: 'A story' }), [key]);
  }
});
