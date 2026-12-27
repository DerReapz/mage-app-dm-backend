import test from 'node:test';
import assert from 'node:assert/strict';
import { createNote } from './note.js';

const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const disk = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
function server(row = null) {
  const db = { row, offline: false, missing: false, lost: false, asked: 0, reading: null, answering: null };
  db.from = (table) => {
    let job = 'read', values, revision;
    assert.equal(table, 'notes');
    const q = {
      select: () => q, maybeSingle: () => q, eq: (k, v) => { if (k === 'revision') revision = v; return q; },
      match: (own) => { assert.deepEqual(own, { owner: 'me' }); return q; },
      insert: (v) => { job = 'insert'; values = v; return q; }, update: (v) => { job = 'update'; values = v; return q; },
      then: (done) => Promise.resolve().then(async () => {
        if (job === 'read') { await db.reading; return work(); }
        const answer = work(); await db.answering;
        // The server did it, but its answer does not arrive.
        return db.lost ? { data: null, error: { message: 'Failed to fetch', code: '' } } : answer;
      }).then(done),
    };
    const work = () => {
      db.asked++;
      if (db.offline) return { data: null, error: new Error('Failed to fetch') };
      if (db.missing) return { data: null, error: { code: 'PGRST205' } };
      if (job === 'read') return { data: db.row && { ...db.row }, error: null };
      if (values.content.length > 100000) return { data: null, error: { code: '23514' } };
      if (job === 'insert') {
        if (db.row) return { data: null, error: { code: '23505' } };
        assert.deepEqual(values, { owner: 'me', subject: 'n', content: values.content });
        db.row = { content: values.content, revision: 1 };
      } else if (db.row?.revision !== revision) return { data: [], error: null };
      else db.row = { ...values };
      return { data: [{ revision: db.row.revision }], error: null };
    };
    return q;
  };
  return db;
}
const notes = [];
const open = (db, storage = disk(), more) => { const note = createNote(db, { own: { owner: 'me' }, table: 'notes', subject: 'n', key: 'note:n' }, () => {}, { storage, pause: 1, retry: 2, ...more }); notes.push(note); return note; };
test.afterEach(() => notes.splice(0).forEach((note) => note.stop()));
const EMPTY = { content: '', revision: 0 };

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
  const note = open(db, disk(), { known: EMPTY });
  note.edit('Idea'); await wait();
  assert.equal(note.state().saved, false);
  db.offline = false; await wait(30);
  assert.deepEqual([db.row.content, note.state().saved], ['Idea', true]);
  note.stop();
});

test('reading again while typing does not bring back the older text', async () => {
  const db = server({ content: 'Old', revision: 1 }), note = open(db); await wait();
  const from = db.from; let release;
  db.from = (table) => { const q = from(table), then = q.then; q.then = (done) => { const row = { ...db.row }; release = () => done({ data: row, error: null }); return then(() => {}); }; db.from = from; return q; };
  note.refresh(); await wait(); note.edit('New'); await wait(); assert.equal(db.row.content, 'New');
  release(); await wait();
  assert.equal(note.text(), 'New');
  note.stop();
});

test('a note read before opens at once, and is written on without a connection', async () => {
  const db = server({ content: 'Old', revision: 3 }); db.offline = true;
  const note = open(db, disk(), { known: { content: 'Old', revision: 3 } });
  assert.deepEqual([note.state().ready, note.state().saved, note.text()], [true, true, 'Old']);
  note.edit('Old and new'); await wait();
  db.offline = false; await wait(30);
  assert.deepEqual(db.row, { content: 'Old and new', revision: 4 });
  note.stop();
});

test('unsent text goes on from the copy it was written on', async () => {
  const db = server({ content: 'The lamp is out', revision: 5 }), storage = disk(); db.offline = true;
  storage.setItem('note:n', JSON.stringify({ text: 'The lamp is lit', revision: 5 }));
  const note = open(db, storage, { known: { content: 'The lamp is out', revision: 5 } });
  assert.equal(note.text(), 'The lamp is lit');
  db.offline = false; await wait(30);
  assert.deepEqual(db.row, { content: 'The lamp is lit', revision: 6 });
  note.stop();
});

test('a copy that is older than the unsent text does not count as another device', async () => {
  const db = server({ content: 'The lamp is out', revision: 6 }), storage = disk();
  storage.setItem('note:n', JSON.stringify({ text: 'The lamp is lit', revision: 6 }));
  const note = open(db, storage, { known: { content: 'The lamp', revision: 5 } });
  assert.equal(note.text(), 'The lamp is lit');
  await wait(30);
  assert.deepEqual(db.row, { content: 'The lamp is lit', revision: 7 });
  note.stop();
});

test('a note that may be new can be written as soon as reading it has failed', async () => {
  const db = server(); db.offline = true;
  const note = open(db, disk(), { start: () => true });
  assert.equal(note.state().ready, false);
  await wait(); assert.equal(note.state().ready, true);
  note.edit('Idea'); await wait(); db.offline = false; await wait(30);
  assert.equal(db.row.content, 'Idea');
  note.stop();
});

test('a note that could not be read is read as soon as it is asked to save again', async () => {
  const db = server({ content: 'Old', revision: 3 }); db.offline = true;
  const note = open(db, disk(), { retry: 30 }); await wait(5);
  await note.flush(); assert.equal(note.state().ready, false);
  db.offline = false; await note.flush();
  assert.deepEqual([note.state().ready, note.state().error, note.text()], [true, null, 'Old']);
  note.stop();
});

test('text that was saved without an answer is not taken for another device\'s', async () => {
  for (const closed of [false, true]) {
    const db = server({ content: 'The lamp is out', revision: 3 }), storage = disk();
    let note = open(db, storage); await wait(5);
    db.lost = true; note.edit('The lamp is lit'); await wait(5); db.lost = false; db.offline = true;
    assert.equal(db.row.content, 'The lamp is lit');
    note.edit('The red lamp is lit'); await wait(5);
    if (closed) { note.stop(); note = open(db, storage); await wait(5); }
    db.offline = false; await wait(30);
    assert.deepEqual([note.text(), db.row], ['The red lamp is lit', { content: 'The red lamp is lit', revision: 5 }]);
    note.stop();
  }
});

test('reading the note while it is being saved does not double it', async () => {
  const db = server({ content: 'The lamp is out', revision: 3 }); let read, answer;
  db.reading = new Promise((r) => { read = r; }); db.answering = new Promise((r) => { answer = r; });
  const note = open(db, disk(), { known: { content: 'The lamp is out', revision: 3 } });
  note.edit('The lamp is lit'); await wait(5); assert.equal(db.row.revision, 4);
  note.edit('The red lamp is lit'); read(); await wait(5); answer(); await wait(30);
  assert.deepEqual([note.text(), db.row.content], ['The red lamp is lit', 'The red lamp is lit']);
  note.stop();
});

test('a closed note leaves the text alone that was typed after it was opened again', async () => {
  for (const offline of [false, true]) {
    const db = server({ content: 'Old', revision: 3 }), storage = disk(), known = { content: 'Old', revision: 3 };
    const first = open(db, storage, { known }); await wait(5); db.offline = offline; first.edit('Old one'); first.stop();
    const second = open(db, storage, { known, pause: 1000, retry: 1000 }); second.edit('Old one two');
    await wait(30);
    assert.equal(db.row.content, offline ? 'Old' : 'Old one');
    assert.equal(JSON.parse(storage.m.get('note:n')).text, 'Old one two');
    second.stop();
  }
});

test('two tabs without a connection: neither text is lost', async () => {
  const db = server({ content: 'Old', revision: 3 }), storage = disk(), a = open(db, storage), b = open(db, storage); await wait(5);
  db.offline = true; a.edit('Old, from a'); b.edit('Old, from b'); await wait(5); a.stop(); b.stop(); await wait(5);
  db.offline = false; const later = open(db, storage); await wait(30);
  assert.match(db.row.content, /from a/); assert.match(db.row.content, /from b/);
  later.stop();
});

test('nothing is asked or saved while another account is signed in, and the text waits', async () => {
  const db = server({ content: 'Old', revision: 3 }), storage = disk(); let mine = true;
  const note = open(db, storage, { mine: () => mine }); await wait();
  mine = false; db.asked = 0; note.edit('Old and new'); note.stop(); await wait(30);
  assert.deepEqual([db.asked, db.row.content], [0, 'Old']);
  assert.deepEqual(JSON.parse(storage.m.get('note:n')), { text: 'Old and new', revision: 3 });
});

test('an answer that comes after the account has changed is not used', async () => {
  const db = server({ content: 'Old', revision: 3 }), storage = disk(), seen = []; let mine = true;
  const note = open(db, storage, { mine: () => mine, seen: (row) => seen.push(row) }); await wait();
  note.edit('Old and new'); const going = note.flush(); mine = false; db.row = null; await going; note.stop(); await wait(30);
  assert.deepEqual([JSON.parse(storage.m.get('note:n')).revision, seen.length, db.row], [3, 1, null]);
});

test('it shows what another device wrote since', async () => {
  const db = server({ content: 'Newer', revision: 4 }), note = open(db, disk(), { known: { content: 'Old', revision: 3 } });
  assert.equal(note.text(), 'Old');
  await wait();
  assert.deepEqual([note.text(), note.state().saved, db.row.revision], ['Newer', true, 4]);
  note.stop();
});

test('unsent text and what another device wrote since both stay, with or without a connection', async () => {
  const db = server({ content: 'Newer', revision: 4 }), storage = disk(); db.offline = true;
  storage.setItem('note:n', JSON.stringify({ text: 'Unsent', revision: 3 }));
  const note = open(db, storage, { known: { content: 'Newer', revision: 4 } });
  assert.match(note.text(), /Newer[^]*Unsent/);
  await wait(); db.offline = false; await wait(30);
  assert.equal(db.row.content, note.text());
  assert.equal(note.text().match(/Unsent/g).length, 1);
  note.stop();
});

test('it reports every text that is online, and nothing else', async () => {
  const db = server({ content: 'Old', revision: 1 }), seen = [], note = open(db, disk(), { seen: (row) => seen.push(row) });
  await wait(); db.offline = true; note.edit('Unsent'); await wait();
  assert.deepEqual(seen, [{ content: 'Old', revision: 1 }]);
  db.offline = false; await wait(30);
  assert.deepEqual(seen.at(-1), { content: 'Unsent', revision: 2 });
  note.stop();
});

test('without the database update it stays on this device, and seldom asks', async () => {
  const db = server(), storage = disk(); db.missing = true;
  const note = open(db, storage, { known: EMPTY }); await wait();
  note.edit('Text'); await wait(); db.asked = 0;
  await wait(60);
  assert.ok(db.asked <= 2, `asked ${db.asked} times in the time of 30 usual attempts`);
  assert.deepEqual([JSON.parse(storage.m.get('note:n')).text, note.state().ready, note.state().error.code], ['Text', true, 'PGRST205']);
  note.stop();
});

test('a text that is too long is not sent again and again, but once it is shorter', async () => {
  const db = server({ content: 'Old', revision: 1 }), storage = disk(), note = open(db, storage); await wait();
  const long = 'x'.repeat(100001); note.edit(long); await wait(); db.asked = 0;
  await wait(60);
  assert.ok(db.asked <= 2, `asked ${db.asked} times in the time of 30 usual attempts`);
  assert.deepEqual([JSON.parse(storage.m.get('note:n')).text, note.state().error.code], [long, '23514']);
  note.edit('Short'); await wait();
  assert.deepEqual([db.row.content, note.state().error, note.state().saved], ['Short', null, true]);
});
