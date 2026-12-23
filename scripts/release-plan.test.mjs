import test from 'node:test';
import assert from 'node:assert/strict';
import { combine, partner, partnerReady, plan } from './release-plan.mjs';

const live = { version: '2.2.2', source: 'old', code: 100 };
const base = { sha: 'new', version: '2.2.3', code: 200, run: 5000, live };

test('a release carries the version before it, one code higher', () => {
  const p = plan(base);
  assert.deepEqual(p.build, [
    { variant: 'release', version: '2.2.3', source: 'new', code: 200, stamp: 5000 },
    { variant: 'recovery', version: '2.2.2', source: 'old', code: 201, stamp: 1005000 }]);
  assert.equal(p.minimum, 0);
  assert.deepEqual(p.releases.map(r => r.version), ['2.2.3', '2.2.2']);
});

test('going back includes interface updates made since the last APK', () => {
  const web = { version: '2.2.2', source: 'talismans', build: 4000 };
  assert.equal(plan({ ...base, web }).build[1].source, 'talismans');
  assert.equal(plan({ ...base, live: { ...live, build: 4500 }, web }).build[1].source, 'old');
});

test('a bad version can be skipped, and the first release has nothing before it', () => {
  const history = [{ version: '2.2.2', source: 'old' }, { version: '2.2.1', source: 'older' }];
  assert.equal(plan({ ...base, history, recover: '2.2.1' }).build[1].source, 'older');
  assert.equal(plan({ ...base, recover: 'none' }).build.length, 1);
  assert.equal(plan({ ...base, live: null }).build.length, 1);
  assert.equal(plan({ ...base, sha: 'old', history }).build[1].source, 'older', 'a rebuild never goes back to itself');
});

test('a mass rollback is required on every older app and stays required', () => {
  const now = { version: '2.3.0', source: 'bad', code: 300, recovery: { code: 301 } };
  const history = [{ version: '2.3.0', source: 'bad' }, { version: '2.2.3', source: 'good' }];
  const p = plan({ ...base, live: now, history, code: 400, rollback: '2.2.3' });
  assert.deepEqual(p.build, [{ variant: 'release', version: '2.2.3', source: 'good', code: 400, stamp: 5000 }]);
  assert.equal(p.minimum, 400);
  assert.equal(p.check, 'bad', 'characters from the bad version must open in the good one');
  const next = plan({ ...base, version: '2.3.1', live: { ...now, version: '2.2.3', source: 'good', code: 400, build: 5000, minimum: 400 },
    web: { version: '2.3.0', source: 'bad', build: 4900 }, history, code: 500 });
  assert.equal(next.minimum, 400);
  assert.equal(next.build[1].version, '2.2.3', 'the next release goes back to the good version, not the bad one');
});

test('unknown versions and overlapping codes stop before building', () => {
  assert.throws(() => plan({ ...base, rollback: '1.0.0' }), /Choose from: 2\.2\.2/);
  assert.throws(() => plan({ ...base, live: { ...live, recovery: { code: 200 } } }), /few minutes/);
});

test('the published description stays within what installed apps read', () => {
  const file = { channel: 'mage-player-staging-apk', source: 'a'.repeat(40), code: 29966000, version: '2.2.3',
    build: 51090275622, file: 'Mage-Player-test-29966000.apk', sha256: 'b'.repeat(64) };
  const { apk } = combine({ release: file, recovery: { ...file, code: 29966001 }, minimum: 29966000, releases: [] });
  assert.ok(JSON.stringify(apk).length < 4096);
  assert.equal(apk.recovery.channel, undefined);
});

test('neither app publishes a rollback until the other is ready for the same version', () => {
  const ready = { version: '2.2.3', code: 995, minimum: 995 };
  const ask = more => partnerReady({ version: '2.2.3', now: 1000, next: null, live: null, ...more });
  assert.equal(ask({}), false);
  assert.equal(ask({ next: ready }), true);
  assert.equal(ask({ live: ready }), true);
  assert.equal(ask({ next: { ...ready, version: '2.2.2' } }), false);
  assert.equal(ask({ live: { version: '2.2.3', code: 995 } }), false, 'an ordinary release is not a rollback');
  assert.equal(ask({ next: { ...ready, code: 100, minimum: 100 } }), false, 'nor is one abandoned earlier');
});

test('the full apps roll back together, and so do the test apps', () => {
  const pairs = [['mage-player-public-apk', 'mage-dm-public-apk'], ['mage-player-staging-apk', 'mage-dm-staging-apk']];
  for (const [player, dm] of pairs) {
    assert.deepEqual(partner(player), { repo: 'mage-app-dm-backend', channel: dm });
    assert.deepEqual(partner(dm), { repo: 'self-attempt-maging-app', channel: player });
  }
});
