import test from 'node:test';
import assert from 'node:assert/strict';
import { createNotebook, EVERY } from './dmNotebook.js';

const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const disk = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
function server() {
  const db = { dm_note_tree: [], dm_notes: [], offline: false, missing: false, reads: 0 };
  db.from = (table) => {
    let job = 'read', values, one = false; const tests = [];
    const q = {
      select: () => q, order: () => q, limit: () => q, maybeSingle: () => { one = true; return q; },
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; }, gt: (k, v) => { tests.push((r) => r[k] > v); return q; },
      insert: (v) => { job = 'insert'; values = v; return q; }, update: (v) => { job = 'update'; values = v; return q; }, upsert: (v) => { job = 'upsert'; values = v; return q; },
      then: (done) => Promise.resolve().then(() => {
        if (db.offline) return { data: null, error: new Error('Failed to fetch') };
        if (db.missing && table === 'dm_note_tree') return { data: null, error: { code: 'PGRST205' } };
        const rows = db[table], hits = rows.filter((r) => tests.every((t) => t(r)));
        if (job === 'read') { if (table === 'dm_note_tree') db.reads++; return { data: one ? hits[0] || null : structuredClone(hits), error: null }; }
        if (job === 'insert') { const row = { id: rows.length + 1, revision: 1, ...values }; rows.push(row); return { data: [row], error: null }; }
        if (job === 'update') { hits.forEach((r) => Object.assign(r, values)); return { data: hits, error: null }; }
        for (const v of structuredClone(values)) { const old = rows.find((r) => r.subject === v.subject); if (old) Object.assign(old, v); else rows.push({ id: rows.length + 1, ...v }); }
        return { data: null, error: null };
      }).then(done),
    };
    return q;
  };
  return db;
}
const open = (db, storage = disk(), more) => createNotebook(db, { userId: 'dm', sessionId: 's' }, () => {}, { storage, pause: 1, retry: 5, note: { pause: 1, retry: 5 }, ...more });
const titles = (book) => book.rows().map((r) => `${r.parent ?? ''}/${r.title}`).sort();
const folder = (subject, title, parent = null) => ({ subject, kind: 'folder', title, parent, position: 0 });

test('folders reach the other device at its next sync', async () => {
  const db = server(), a = open(db), b = open(db, disk(), { every: 40 });
  await wait(); a.create(folder('f1', 'Session 0')); a.create(folder('f2', 'Session 1')); a.change({ f2: { parent: 'f1' } });
  await wait(80);
  assert.deepEqual(titles(b), ['/Session 0', 'f1/Session 1']);
  assert.ok(a.state().syncedAt && !a.state().waiting);
  a.stop(); b.stop();
});

test('it syncs every five minutes', () => assert.equal(EVERY, 300000));

test('what is made without a connection survives closing the app', async () => {
  const db = server(), storage = disk(); db.offline = true;
  const first = open(db, storage); await wait();
  first.create({ subject: 'n1', kind: 'note', title: 'Idea', parent: null, position: 0 });
  first.show('n1').edit('The lamp lies'); first.hide(); first.stop(); await wait();
  assert.deepEqual([db.dm_note_tree.length, db.dm_notes.length], [0, 0]);
  db.offline = false;
  const second = open(db, storage); await wait(60);
  assert.equal(db.dm_note_tree[0].title, 'Idea');
  assert.equal(db.dm_notes[0].content, 'The lamp lies');
  assert.equal(second.state().waiting, false);
  second.stop();
});

test('a change made while syncing is not undone by it', async () => {
  const db = server(), book = open(db); await wait();
  book.create(folder('f1', 'One')); const going = book.sync(); book.change({ f1: { title: 'Two' } });
  await going; assert.deepEqual(titles(book), ['/Two']);
  await wait(); assert.equal(db.dm_note_tree[0].title, 'Two');
  book.stop();
});

test('without the database update, folders stay on this device and notes still sync', async () => {
  const db = server(), storage = disk(); db.missing = true;
  const book = open(db, storage); await wait();
  book.create(folder('f1', 'Session 0')); const note = book.show(''); await wait(); note.edit('Text'); await wait(30);
  assert.deepEqual([book.state().missing, book.state().error, db.dm_notes[0].content], [true, null, 'Text']);
  book.stop();
  db.missing = false;
  const later = open(db, storage); await wait();
  assert.equal(db.dm_note_tree[0].title, 'Session 0');
  later.stop();
});
