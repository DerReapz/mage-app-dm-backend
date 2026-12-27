import test from 'node:test';
import assert from 'node:assert/strict';
import { createNote } from './dmNotes.js';

const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const disk = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
function server(row = null) {
  const db = { row, offline: false };
  db.from = () => {
    let job = 'read', values, revision;
    const q = {
      select: () => q, maybeSingle: () => q, eq: (k, v) => { if (k === 'revision') revision = v; return q; },
      insert: (v) => { job = 'insert'; values = v; return q; }, update: (v) => { job = 'update'; values = v; return q; },
      then: (done) => Promise.resolve().then(() => {
        if (db.offline) return { data: null, error: new Error('Failed to fetch') };
        if (job === 'read') return { data: db.row && { ...db.row }, error: null };
        if (job === 'insert') {
          if (db.row) return { data: null, error: { code: '23505' } };
          db.row = { content: values.content, revision: 1 };
        } else if (db.row?.revision !== revision) return { data: [], error: null };
        else db.row = { ...values };
        return { data: [{ revision: db.row.revision }], error: null };
      }).then(done),
    };
    return q;
  };
  return db;
}
const open = (db, storage = disk()) => createNote(db, { userId: 'dm', sessionId: 's', subject: '' }, () => {}, { storage, pause: 1, retry: 2 });

test('a note is saved, and saved again', async () => {
  const db = server(), storage = disk(), note = open(db, storage);
  await wait(); note.edit('One'); await wait(); note.edit('One two'); await wait();
  assert.deepEqual(db.row, { content: 'One two', revision: 2 });
  assert.ok(note.state().saved);
  assert.equal(storage.m.size, 0);
  note.stop();
});

test('text typed without a connection survives closing the app', async () => {
  const db = server({ content: 'Old', revision: 1 }), storage = disk(), first = open(db, storage);
  await wait(); db.offline = true; first.edit('Old and new'); first.stop(); await wait();
  assert.equal(db.row.content, 'Old');
  db.offline = false;
  const second = open(db, storage); await wait(30);
  assert.equal(second.text(), 'Old and new');
  assert.equal(db.row.content, 'Old and new');
  second.stop();
});

test('when two devices write, neither text is lost', async () => {
  const db = server({ content: 'Start', revision: 1 }), a = open(db), b = open(db);
  await wait(); a.edit('From the tablet'); await wait(); b.edit('From the phone'); await wait(30);
  assert.match(db.row.content, /From the tablet[^]*From the phone/);
  assert.equal(b.text(), db.row.content);
  a.refresh(); await wait();
  assert.equal(a.text(), db.row.content);
  a.stop(); b.stop();
});

test('two devices starting the same note keep both', async () => {
  const db = server(), a = open(db), b = open(db);
  await wait(); a.edit('A'); b.edit('Bee'); await wait(40);
  assert.match(db.row.content, /A[^]*Bee|Bee[^]*A/);
  a.stop(); b.stop();
});

test('a note that cannot be read is never overwritten', async () => {
  const db = server({ content: 'Keep', revision: 4 }); db.offline = true;
  const note = open(db); await wait();
  assert.equal(note.state().ready, false);
  db.offline = false; await wait(30);
  assert.equal(note.text(), 'Keep');
  note.stop();
});

test('a new note can be written without a connection', async () => {
  const db = server(); db.offline = true;
  const note = createNote(db, { userId: 'dm', sessionId: 's', subject: 'n' }, () => {}, { storage: disk(), pause: 1, retry: 2, fresh: true });
  note.edit('Idea'); await wait();
  assert.equal(note.state().saved, false);
  db.offline = false; await wait(30);
  assert.deepEqual([db.row.content, note.state().saved], ['Idea', true]);
  note.stop();
});

test('reading again while typing does not bring back the older text', async () => {
  const db = server({ content: 'Old', revision: 1 }), note = open(db); await wait();
  const from = db.from; let release;
  db.from = () => { const q = from(), then = q.then; q.then = (done) => { const row = { ...db.row }; release = () => done({ data: row, error: null }); return then(() => {}); }; db.from = from; return q; };
  note.refresh(); await wait(); note.edit('New'); await wait(); assert.equal(db.row.content, 'New');
  release(); await wait();
  assert.equal(note.text(), 'New');
  note.stop();
});
