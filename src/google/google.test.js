import test from 'node:test';
import assert from 'node:assert/strict';
import { googleMap, keepPlace, lastPlace, loadGoogle, sharedPlace, tapReach, toEarth, toScreen, touches } from './google.js';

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

const near = (a, b, by = 1e-6) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < by, `${a} is not ${b}`));

test('the screen and the Earth agree', () => {
  const view = { lat: 51.38, lng: .52, zoom: 15, width: 390, height: 440 };
  near(toScreen([51.38, .52], view), [195, 220]);
  near(toScreen(toEarth([10, 400], view), view), [10, 400]);
  // One tile of 256 is 360 degrees wide at zoom 0.
  near(toEarth([192, 128], { lat: 0, lng: 0, zoom: 0, width: 256, height: 256 }), [0, 90]);
  const pacific = { lat: 0, lng: 179.99, zoom: 12, width: 400, height: 400 };
  const [, lng] = toEarth([400, 200], pacific);
  assert.ok(lng < -179.9);
  near(toScreen([0, lng], pacific), [400, 200]);
});

test('the eraser finds lines between their points, and markers', () => {
  const view = { lat: 0, lng: 0, zoom: 10, width: 400, height: 400 };
  const line = [toEarth([100, 100], view), toEarth([300, 100], view)], pin = [toEarth([200, 300], view)];
  assert.equal(touches(line, [200, 106], 10, view), true);
  assert.equal(touches(line, [200, 120], 10, view), false);
  assert.equal(touches(line, [330, 100], 10, view), false);
  assert.equal(touches(pin, [200, 280], 10, view), true);
  assert.equal(touches(pin, [200, 340], 10, view), false);
});

test('a shared place is used for thirty days', () => {
  const home = { lat: 51, lng: 0, zoom: 15, at: 1000 };
  assert.equal(sharedPlace(home, 2000), home);
  assert.equal(sharedPlace(home, 1000 + 31 * 864e5), null);
  assert.equal(sharedPlace(null), null);
  assert.equal(sharedPlace({ lat: 'x' }), null);
});
