import test from 'node:test';
import assert from 'node:assert/strict';
import { createVersionSync, GRACE } from './versionSync.js';

function setup({ reply = {}, saved = {} } = {}) {
  const seen = [], timers = [], clock = { now: 1e6 };
  const t = { reply, saved, seen, timers, clock };
  t.sync = createVersionSync({
    apk: { check: async () => { if (t.reply instanceof Error) throw t.reply; return t.reply; } },
    storage: { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: k => { delete saved[k]; } },
    onState: s => seen.push(s.step), now: () => clock.now,
    wait: (fn, ms) => timers.push({ fn, ms }), stopWaiting: () => {},
  });
  return t;
}
const rollback = { available: '9', name: '2.2.3', required: true };

test('ordinary updates never lock the app', async () => {
  const t = setup({ reply: { available: '9', name: '2.3.0', required: false } });
  await t.sync.check();
  assert.deepEqual(t.seen, ['open']);
  assert.deepEqual(t.saved, {});
});

test('a rollback gives an open app time to finish, then locks it', async () => {
  const t = setup({ reply: rollback });
  await t.sync.check();
  assert.equal(t.sync.state().step, 'soon');
  assert.equal(t.timers[0].ms, GRACE);
  await t.sync.check();
  assert.equal(t.timers.length, 1, 'checking again does not restart the countdown');
  t.timers[0].fn();
  assert.deepEqual(t.sync.state(), { step: 'locked', name: '2.2.3', live: true });
});

test('a phone that slept through the countdown locks when it wakes', async () => {
  const t = setup({ reply: rollback });
  await t.sync.check();
  t.clock.now += GRACE;
  t.sync.wake();
  assert.equal(t.sync.state().step, 'locked');
});

test('opening the app again locks at once', async () => {
  const t = setup({ reply: rollback, saved: { mage_sync_required: '1' } });
  assert.equal(t.sync.state().step, 'starting');
  await t.sync.check();
  assert.deepEqual(t.sync.state(), { step: 'locked', name: '2.2.3' });
});

test('an offline phone opens, and is told when it reconnects', async () => {
  const t = setup({ reply: new Error('offline'), saved: { mage_sync_required: '1' } });
  await t.sync.check();
  assert.equal(t.sync.state().step, 'open');
  t.reply = rollback;
  t.sync.wake();
  assert.equal(t.sync.state().step, 'open', 'no more than one check a minute');
  t.clock.now += 60000;
  t.sync.wake();
  await new Promise(setImmediate);
  assert.equal(t.sync.state().step, 'soon');
});

test('an updated app forgets the requirement', async () => {
  const t = setup({ saved: { mage_sync_required: '1' } });
  await t.sync.check();
  assert.equal(t.sync.state().step, 'open');
  assert.deepEqual(t.saved, {});
});

test('browsers and apps without the updater open normally', async () => {
  const sync = createVersionSync({ apk: null, storage: { getItem: () => '1' }, onState: assert.fail });
  await sync.check();
  assert.equal(sync.state().step, 'open');
});
