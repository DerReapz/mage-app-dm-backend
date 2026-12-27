import test from 'node:test';
import assert from 'node:assert/strict';
import { googleMap, keepPlace, lastPlace, loadGoogle, tapReach } from './google.js';

const client = (reply, calls = []) => ({ calls, rpc: async (...call) => { calls.push(call); return reply; } });

test('without database update 028 there is no Google Maps', async () => {
  assert.deepEqual(await googleMap(client({ error: { code: 'PGRST202' } }), 's'), { ready: false });
  await assert.rejects(googleMap(client({ error: { code: 'P0001', message: 'You are not in this chronicle' } }), 's'), { code: 'P0001' });
});

test('only an opening or a search is counted', async () => {
  const db = client({ data: { ready: true, key: 'k' } });
  await googleMap(db, 's'); await googleMap(db, 's', 'open');
  assert.deepEqual(db.calls, [['google_map', { p_session: 's' }], ['google_map', { p_session: 's', p_use: 'open' }]]);
});

test('the script loads once, and can be tried again after a failure', async () => {
  const tags = [];
  const page = { google: { maps: 'maps' }, document: { createElement: () => ({ remove() {} }), head: { append: (tag) => tags.push(tag) } } };
  const first = loadGoogle('a&b', page);
  assert.equal(new URL(tags[0].src).searchParams.get('key'), 'a&b');
  tags[0].onerror();
  await assert.rejects(first, /did not load/);
  const second = loadGoogle('k', page);
  page.mageGoogleReady();
  assert.equal(await second, 'maps');
  assert.equal(await loadGoogle('k', page), 'maps');
  assert.equal(tags.length, 2);
});

test('the last place is kept, and nonsense is ignored', () => {
  const kept = {}, store = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  assert.equal(lastPlace(store).zoom, 2);
  keepPlace({ lat: 51.38, lng: .52, zoom: 14 }, store);
  assert.deepEqual(lastPlace(store), { lat: 51.38, lng: .52, zoom: 14 });
  for (const bad of ['{', '{"lat":"x"}', '{"lat":900,"lng":0,"zoom":3}']) {
    store.setItem('mage-google-place', bad);
    assert.equal(lastPlace(store).zoom, 2);
  }
});

test('a tap looks further when the map is zoomed out', () => {
  assert.equal(tapReach(51, 20), 30);
  assert.ok(tapReach(51, 12) > 500 && tapReach(51, 12) < 1000);
  assert.equal(tapReach(0, 2), 100000);
});
