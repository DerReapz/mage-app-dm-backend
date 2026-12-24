import test from 'node:test';
import assert from 'node:assert/strict';
import { inkColor, inkWidth, NO_INK, parsePlace, readable, readSatellite, readStrokes, tidyPoints } from './satellite.js';

test('nobody shares a color, however many play', () => {
  const colors = Array.from({ length: 40 }, (_, slot) => inkColor(slot));
  assert.equal(new Set(colors).size, 40);
  assert.equal(inkColor(undefined), NO_INK);
});

test('ink scales with the map and stays visible', () => {
  assert.equal(inkWidth(4, 15, 15), 4);
  assert.equal(inkWidth(4, 15, 17), 16);
  assert.equal(inkWidth(4, 15, 3), 2);
  assert.equal(inkWidth(14, 5, 21), 60);
});

test('long lines keep both ends', () => {
  const line = Array.from({ length: 9001 }, (_, i) => [i / 1000 + 1e-9, -i / 100]);
  const kept = tidyPoints(line);
  assert.ok(kept.length <= 4000 && kept.length > 2000);
  assert.deepEqual([kept[0], kept.at(-1)], [[0, 0], [9, -90]]);
  assert.ok(JSON.stringify(tidyPoints(line.map(() => [-41.123456789, -170.123456789]))).length < 190000);
});

test('ink that cannot be drawn is left out', () => {
  assert.ok(readable({ points: [[1, 2]] }));
  for (const points of [null, [], [1, 2], [[1, null]], [['1', 2]], [[91, 0]]]) assert.ok(!readable({ points }));
  assert.ok(!readable(undefined));
});

test('places can be pasted', () => {
  const at = (text) => { const p = parsePlace(text); return p && [p.lat, p.lng, p.zoom]; };
  assert.deepEqual(at('41.8781, -87.6298'), [41.8781, -87.6298, 16]);
  assert.deepEqual(at(' -33.86 151.2 '), [-33.86, 151.2, 16]);
  assert.deepEqual(at('41.8781° N, 87.6298° W'), [41.8781, -87.6298, 16]);
  assert.deepEqual(at('33.8° S, 151.2° E'), [-33.8, 151.2, 16]);
  assert.deepEqual(at('https://www.google.com/maps/place/X/@41.8781,-87.6298,12.5z/data=!3m1'), [41.8781, -87.6298, 12.5]);
  assert.deepEqual(at('https://www.google.com/maps/@41.8781,-87.6298,950m/data=!3m1!1e3'), [41.8781, -87.6298, 16]);
  for (const text of ['', 'Chicago', '99, 10', '10, 200', '12']) assert.equal(parsePlace(text), null, text);
});

test('without the database update there is no satellite view, other errors are told', async () => {
  const client = (reply) => ({ rpc: async () => reply });
  assert.equal(await readSatellite(client({ error: { code: 'PGRST202' } }), 's'), null);
  await assert.rejects(readSatellite(client({ error: { code: '42501', message: 'no' } }), 's'));
  assert.deepEqual(await readSatellite(client({ data: { key: null, people: null } }), 's'), { key: null, people: [] });
});

test('more than 1,000 lines all arrive', async () => {
  const all = Array.from({ length: 2300 }, (_, i) => ({ id: String(i).padStart(5, '0') }));
  const client = { from: () => {
    let after = '';
    const query = { select: () => query, eq: () => query, order: () => query, limit: () => query,
      gt: (_, id) => { after = id; return query; },
      then: (done) => done({ data: all.filter((r) => r.id > after).slice(0, 1000) }) };
    return query;
  } };
  assert.equal((await readStrokes(client, 's')).length, 2300);
});
