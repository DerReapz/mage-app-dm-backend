import test from 'node:test';
import assert from 'node:assert/strict';
import { findPlaces, inkColor, inkWidth, nearestPicture, NO_INK, parsePlace, readable, readSatellite, readStrokes, tidyPoints } from './satellite.js';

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
  for (const text of ['', '12 5 Main Street', '221 Baker Street, 10', 'Chicago', '99, 10', '10, 200', '12']) assert.equal(parsePlace(text), null, text);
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

// Answers from a list of searches, and remembers what was asked.
function esri(answers) {
  const asked = [];
  const get = async (url) => {
    const query = new URL(url).searchParams;
    asked.push([query.get('singleLine'), query.get('location')]);
    const answer = answers[query.get('singleLine')];
    return { json: async () => (answer?.error ? answer : { candidates: (answer || []).map(([address, score, Addr_type, y = 51, x = 0]) =>
      ({ address, score, location: { x, y }, attributes: { Addr_type } })) }) };
  };
  return { asked, get };
}

test('a good match takes one search', async () => {
  const { asked, get } = esri({ 'Chatham, Kent': [['Chatham, Kent, England', 98, 'Locality'], ['Kent', 85, 'Locality']] });
  const places = await findPlaces('Chatham, Kent', { lat: 40, lng: -70 }, 'k', get);
  assert.deepEqual(places.map((p) => p.name), ['Chatham, Kent, England', 'Kent']);
  assert.deepEqual(asked, [['Chatham, Kent', '-70,40']]);
});

test('a town is found with the wrong areas behind it', async () => {
  for (const whole of [[], [['London, England', 80, 'Locality']], [['Chatham Avenue, London', 86, 'StreetName']], [['Essex, England', 95, 'Locality']]]) {
    const { asked, get } = esri({ 'Chatham, London, Essex': whole, 'London, Essex': [['London, England', 88, 'Locality', 51.5, -0.1]],
      Chatham: [['Chatham, Kent, England', 100, 'Locality'], ['Chatham, Ontario', 100, 'Locality']] });
    const places = await findPlaces('Chatham, London, Essex', { lat: 0, lng: 0 }, 'k', get);
    assert.equal(places[0].name, 'Chatham, Kent, England');
    assert.deepEqual(asked.at(-1), ['Chatham', '-0.1,51.5'], 'near the other names');
  }
});

test('an address with a typing error stays with the address', async () => {
  const { get } = esri({ '10 Downing Street, Londn': [['10 Downing Street, London', 88, 'PointAddress']], '10 Downing Street': [['10 Downing Street, Ohio', 100, 'PointAddress']] });
  assert.equal((await findPlaces('10 Downing Street, Londn', null, 'k', get))[0].name, '10 Downing Street, London');
});

test('searching says what is wrong', async () => {
  assert.deepEqual(await findPlaces(' , ', null, 'k', () => assert.fail()), []);
  assert.deepEqual(await findPlaces('Nowhere', null, 'k', esri({}).get), []);
  await assert.rejects(findPlaces('X', null, 'k', esri({ X: { error: { code: 403, message: 'no' } } }).get), /not switched on/);
  await assert.rejects(findPlaces('X', null, 'k', async () => { throw TypeError('Failed to fetch'); }), /connection/);
});

test('where Esri has no close-up picture, the right part of the nearest wider one is used', async () => {
  const asked = [], missing = new Set();
  const load = async ({ z, y, x }) => { asked.push(`${z}/${y}/${x}`); if (z > 17) throw Error('404'); return `${z}/${y}/${x}`; };
  assert.deepEqual(await nearestPicture({ z: 17, y: 5, x: 9 }, load, missing), { picture: '17/5/9', left: 0, top: 0, size: 1 });
  assert.deepEqual(await nearestPicture({ z: 19, y: 22, x: 39 }, load, missing), { picture: '17/5/9', left: .75, top: .5, size: .25 });
  asked.length = 0;
  await nearestPicture({ z: 19, y: 22, x: 39 }, load, missing);
  assert.deepEqual(asked, ['17/5/9'], 'missing pictures are asked for only once');
});

test('without any picture there is nothing to show, and nothing is remembered as missing', async () => {
  const missing = new Set();
  let asked = 0;
  assert.equal(await nearestPicture({ z: 19, y: 22, x: 39 }, async () => { asked++; throw Error('no connection'); }, missing), null);
  assert.ok(asked > 1 && asked < 12);
  assert.equal(missing.size, 0);
  assert.equal(await nearestPicture({ z: 1, y: 0, x: 1 }, async () => { throw Error('no connection'); }, missing), null);
});
