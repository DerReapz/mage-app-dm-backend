import test from 'node:test';
import assert from 'node:assert/strict';
import { disk, wait } from '../lib/notebookFake.js';
import { createRecords } from './records.js';

// A server that keeps one table in memory.
function server() {
  const db = { rows: new Map(), clock: 0, offline: false, missing: false, refuse: {}, fetched: 0, sent: 0 };
  db.from = () => {
    let job, values, columns = ''; const tests = [];
    const q = {
      select: (c) => { columns = c; job ||= 'read'; return q; }, order: () => q, limit: () => q,
      delete: () => { job = 'delete'; return q; }, upsert: (v) => { job = 'upsert'; values = structuredClone(v); return q; },
      match: (o) => { tests.push((r) => Object.entries(o).every(([k, v]) => r[k] === v)); return q; },
      in: (k, list) => { tests.push((r) => list.includes(r[k])); return q; },
      gt: (k, v) => { tests.push((r) => r[k] > v); return q; }, lt: (k, v) => { tests.push((r) => r[k] < v); return q; },
      then: (done, failed) => Promise.resolve().then(() => {
        if (db.offline) return { data: null, error: new Error('Failed to fetch') };
        if (db.missing) return { data: null, error: { code: 'PGRST205' } };
        if (job === 'upsert') {
          db.sent++;
          const code = values.map((v) => db.refuse[v.id]).find(Boolean);
          if (code) return { data: null, error: { code, message: 'refused' } };
          for (const v of values) db.rows.set(v.id, { ...db.rows.get(v.id), ...v, updated_at: new Date(Date.now() + ++db.clock).toISOString() });
          return { data: values.map((v) => db.rows.get(v.id)), error: null };
        }
        const hits = [...db.rows.values()].filter((r) => tests.every((t) => t(r)));
        if (job === 'delete') { hits.forEach((r) => db.rows.delete(r.id)); return { data: null, error: null }; }
        if (columns.includes('sheet')) db.fetched += hits.length;
        return { data: structuredClone(hits), error: null };
      }).then(done, failed),
    };
    return q;
  };
  return db;
}
const open = (db, storage = disk()) => createRecords(db, { table: 't', own: { dm_id: 'me' }, fields: ['sheet', 'removed'], key: 'k:' }, () => {}, { storage, pause: 1, retry: 1 });
const sheets = (r) => r.all().map((e) => e.sheet).sort().join();

test('a change is saved, and shows on another device without fetching the rest again', async () => {
  const db = server(), phone = open(db), tablet = open(db);
  phone.put({ id: 'a', sheet: 1 }); phone.put({ id: 'b', sheet: 2 }); await wait();
  assert.equal(phone.state().waiting, false);
  await tablet.sync(); assert.equal(sheets(tablet), '1,2'); assert.equal(db.fetched, 2);
  tablet.put({ id: 'a', sheet: 5 }); await wait(); await phone.sync();
  assert.equal(sheets(phone), '2,5'); assert.equal(db.fetched, 3);
  phone.put({ id: 'b', removed: true }); assert.equal(sheets(phone), '5'); await wait(); await tablet.sync();
  assert.equal(sheets(tablet), '5');
  phone.stop(); tablet.stop();
});

test('without a connection everything stays on the device, also after closing the app', async () => {
  const db = server(), storage = disk(); db.offline = true;
  const before = open(db, storage); before.put({ id: 'a', sheet: 1 }); await wait(); before.stop();
  assert.ok(before.state().error);
  const after = open(db, storage); assert.equal(sheets(after), '1'); await wait();
  db.offline = false; await wait(); assert.equal(db.rows.get('a').sheet, 1); assert.equal(after.state().error, null);
  after.stop();
});

test('before the database update nothing is lost', async () => {
  const db = server(); db.missing = true;
  const r = open(db); r.put({ id: 'a', sheet: 1 }); await wait();
  assert.deepEqual([r.state().missing, r.state().error, sheets(r)], [true, null, '1']);
  db.missing = false; await r.sync(); assert.equal(db.rows.size, 1); r.stop();
});

test('a change made while saving goes with the next round', async () => {
  const db = server(), r = open(db); await wait();
  r.put({ id: 'a', sheet: 1 }); const saving = r.sync(); r.put({ id: 'a', sheet: 2 }); await saving; await wait();
  assert.equal(db.rows.get('a').sheet, 2); assert.equal(sheets(r), '2'); r.stop();
});

test('a refused row does not hold up the others, and one of a deleted chronicle goes', async () => {
  const db = server(); db.refuse = { big: '23514', gone: '23503' };
  const r = open(db); for (const id of ['big', 'gone', 'fine']) r.put({ id, sheet: id }); await wait();
  assert.deepEqual([...db.rows.keys()], ['fine']);
  assert.equal(sheets(r), 'big,fine'); assert.equal(r.state().error.code, '23514');
  r.stop();
});

test('rows removed long ago are deleted for good', async () => {
  const db = server();
  for (const [id, updated_at, dm_id] of [['old', '2020-01-01', 'me'], ['new', '2999-01-01', 'me']]) db.rows.set(id, { id, dm_id, removed: true, updated_at });
  const r = open(db); await wait(); assert.deepEqual([...db.rows.keys()], ['new']); r.stop();
});
