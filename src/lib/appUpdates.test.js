import test from 'node:test';
import assert from 'node:assert/strict';
import { joinUpdates } from './appUpdates.js';

function parts({ apk = {}, web = {} } = {}) {
  const log = [];
  const reply = (name, value) => async (options) => {
    log.push(options?.install ? `${name} ${options.install}` : name);
    if (value instanceof Error) throw value;
    return value;
  };
  return {
    log,
    web: { ready: reply('web ready', { version: 5 }), check: reply('web', web) },
    apk: { ready: reply('apk ready', { version: 9 }), check: reply('apk', apk), install: reply('apk install') },
  };
}

test('a newer app is offered before a newer interface', async () => {
  const p = parts({ apk: { available: '30', name: '2.3.0' }, web: { available: '7' } });
  assert.deepEqual(await joinUpdates(p.web, p.apk).check(), { available: 'apk-30', name: '2.3.0' });
  assert.deepEqual(p.log, ['apk']);
});

test('without a newer app, the interface update is offered as before', async () => {
  const p = parts({ web: { available: '7' } });
  assert.deepEqual(await joinUpdates(p.web, p.apk).check(), { available: '7' });
});

test('installing uses the part that was offered', async () => {
  const p = parts({ web: { installed: true } });
  const all = joinUpdates(p.web, p.apk);
  assert.equal((await all.check({ install: 'apk-30' })).opened, true);
  assert.equal((await all.check({ install: '7' })).installed, true);
  assert.deepEqual(p.log, ['apk install', 'web 7']);
});

test('a failed app check is reported unless the interface can still update', async () => {
  const offline = new Error('offline');
  let p = parts({ apk: offline });
  await assert.rejects(joinUpdates(p.web, p.apk).check(), /offline/);
  p = parts({ apk: offline, web: { available: '7' } });
  assert.deepEqual(await joinUpdates(p.web, p.apk).check(), { available: '7' });
});

test('the DM app has only app updates, and older player apps only interface updates', async () => {
  const p = parts({ apk: { available: '30' } });
  const dm = joinUpdates(null, p.apk);
  assert.equal((await dm.ready()).version, 9);
  assert.equal((await dm.check()).available, 'apk-30');
  const old = joinUpdates(p.web, null);
  assert.equal((await old.ready()).version, 5);
  assert.deepEqual(await old.check(), {});
  assert.equal(joinUpdates(null, null), null);
});

test('an empty interface feed does not hide that the app is up to date', async () => {
  const web = { check: async () => ({ empty: true }) };
  assert.deepEqual(await joinUpdates(web, { check: async () => ({}) }).check(), {});
  assert.deepEqual(await joinUpdates(web, null).check(), { empty: true });
});
