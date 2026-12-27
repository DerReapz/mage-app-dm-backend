import test from 'node:test';
import assert from 'node:assert/strict';
import { createNotebook, EVERY } from './notebook.js';
import { disk, server, store, wait } from './notebookFake.js';

const OF = { own: { owner: 'me' }, tree: 'tree', notes: 'notes', book: 'book', draft: 'draft:' };
const books = [];
const open = (db, storage = disk(), more) => { const book = createNotebook(db, OF, () => {}, { storage, pause: 1, retry: 5, note: { pause: 1, retry: 5 }, ...more }); books.push(book); return book; };
test.afterEach(() => books.splice(0).forEach((book) => book.stop()));
const hold = (db, columns) => { let release; db.hold = { columns, until: new Promise((r) => { release = r; }) }; return release; };
const titles = (book) => book.rows().map((r) => `${r.parent ?? ''}/${r.title}`).sort();
const folder = (subject, title, parent = null) => ({ subject, kind: 'folder', title, parent, position: 0 });
const write = async (book, subject, text) => { const note = book.show(subject); await wait(); note.edit(text); await wait(); book.hide(); };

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
  assert.deepEqual([db.tree.length, db.notes.length], [0, 0]);
  db.offline = false;
  const second = open(db, storage); await wait(60);
  assert.equal(db.tree[0].title, 'Idea');
  assert.equal(db.notes[0].content, 'The lamp lies');
  assert.equal(second.state().waiting, false);
  second.stop();
});

test('a change made while syncing is not undone by it', async () => {
  const db = server(), book = open(db); await wait();
  book.create(folder('f1', 'One')); const going = book.sync(); book.change({ f1: { title: 'Two' } });
  await going; assert.deepEqual(titles(book), ['/Two']);
  await wait(); assert.equal(db.tree[0].title, 'Two');
  book.stop();
});

test('without the table for folders, they stay on this device and notes still sync', async () => {
  const db = server(), storage = disk(); db.missing = 'tree';
  const book = open(db, storage); await wait();
  book.create(folder('f1', 'Session 0')); const note = book.show(''); await wait(); note.edit('Text'); await wait(30);
  assert.deepEqual([book.state().missing, book.state().error, db.notes[0].content], [true, null, 'Text']);
  book.stop();
  db.missing = false;
  const later = open(db, storage); await wait();
  assert.equal(db.tree[0].title, 'Session 0');
  later.stop();
});

test('without a connection it asks only once each time', async () => {
  const db = server(); db.offline = true;
  const book = open(db, disk(), { copies: store(), retry: 10000 }); await wait(); db.asked = 0;
  await book.sync(); assert.equal(db.asked, 1);
  assert.ok(book.state().error);
});

// Such as when the connection returns, or when the player has just left a chronicle.
test('a sync that is asked for while another one is running starts right after it', async () => {
  const db = server(), copies = store(), book = open(db, disk(), { copies, retry: 60000 });
  await book.sync();
  // The running one has already asked who can read the notes, and gets the answer from before.
  await write(book, 'n', 'Text');
  await book.share('n', 'c1');
  const release = hold(db, 'shared_with'), running = book.sync();
  await wait();
  db.notes[0].shared_with = null;
  void book.sync();
  release();
  await running;
  await wait();
  assert.equal(book.shared('n'), null);

  db.offline = true;
  const failing = book.sync();
  void book.sync();
  await failing;
  assert.ok(book.state().error);
  db.offline = false;
  await wait();
  assert.equal(book.state().error, null);
  const asked = db.asked;
  await wait();
  assert.equal(db.asked, asked, 'It asks again and again');
});

test('a note that was opened without a connection is read at the next sync', async () => {
  const db = server(); db.notes.push({ id: 1, subject: 'ana', content: 'Owes Bo', revision: 2 }); db.offline = true;
  const book = open(db, disk(), { note: { pause: 1, retry: 10000 } }), note = book.show('ana'); await wait();
  assert.equal(note.state().ready, false);
  db.offline = false; await book.sync();
  assert.deepEqual([note.state().ready, note.text(), book.state().error], [true, 'Owes Bo', null]);
});

test('nothing is sent or forgotten while another account is signed in', async () => {
  const db = server(), storage = disk(), copies = store(); let mine = true;
  const first = open(db, storage, { copies, mine: () => mine }); await wait();
  first.create(folder('f1', 'Mine')); await write(first, 'n1', 'My text'); await wait(30);
  // The other account sees no rows of this one, and may not write any.
  mine = false; const { tree, notes } = db; db.tree = []; db.notes = [];
  first.change({ f1: { title: 'Still mine' } }); await first.sync(); first.stop(); await wait(30);
  assert.deepEqual([db.tree, db.notes, copies.rows.get('n1').content], [[], [], 'My text']);
  mine = true; Object.assign(db, { tree, notes });
  const second = open(db, storage, { copies }); await wait(40);
  assert.deepEqual([titles(second), db.tree[0].title], [['/Still mine'], 'Still mine']);
  second.stop();
});

// ── Copies on this device, and sharing (only players have them) ──
test('every note is here without a connection, opened before or not', async () => {
  const db = server(), a = open(db); await wait();
  await write(a, '', 'General'); await write(a, 'n1', 'Met a stranger'); a.stop();
  const b = open(db, disk(), { copies: store() }); await wait(30); db.offline = true;
  for (const [subject, text] of [['', 'General'], ['n1', 'Met a stranger']]) {
    const note = b.show(subject);
    assert.deepEqual([note.state().ready, note.text()], [true, text]);
    b.hide();
  }
  b.stop();
});

test('every written page can be found without a connection, also one that is not online yet', async () => {
  const db = server(), storage = disk(), copies = store([{ subject: 'ana', content: 'Left the city', revision: 2, shared_with: null }], true); db.offline = true;
  const book = open(db, storage, { copies }); await wait();
  assert.deepEqual(book.written(), ['ana']);
  await write(book, 'bo', 'New in town'); book.show('');
  assert.deepEqual(book.written().sort(), ['ana', 'bo']);
});

test('only the notes that changed are fetched again', async () => {
  const db = server(), copies = store(), a = open(db); await wait();
  for (let i = 0; i < 45; i++) db.notes.push({ id: i + 1, subject: `n${i}`, content: `Text ${i}`, revision: 1, shared_with: null });
  const b = open(db, disk(), { copies }); await wait(30);
  assert.deepEqual([db.fetched.length, copies.rows.size, copies.rows.get('n44').content], [45, 45, 'Text 44']);
  db.fetched = []; Object.assign(db.notes[7], { content: 'Newer', revision: 2 }); db.notes.splice(3, 1);
  await b.sync();
  assert.deepEqual([db.fetched, copies.rows.get('n7').content, copies.rows.has('n3'), copies.rows.size], [['n7'], 'Newer', false, 44]);
  a.stop(); b.stop();
});

test('what is written while the list or its texts are on the way stays on this device', async () => {
  const db = server(), copies = store(); db.notes.push({ id: 1, subject: 'old', content: 'Old', revision: 1, shared_with: null });
  const book = open(db, disk(), { copies }); await wait();
  let release = hold(db, 'shared_with'), going = book.sync(); await wait();
  await write(book, 'new', 'Met a stranger'); release(); await going;
  assert.equal(copies.rows.get('new').content, 'Met a stranger');
  Object.assign(db.notes[0], { content: 'Older', revision: 2 });
  release = hold(db, 'content'); going = book.sync(); await wait();
  await write(book, 'old', 'Newest'); release(); await going;
  assert.equal(copies.rows.get('old').content, 'Newest');
});

test('a note that is online but not here yet is not shown as an empty one', async () => {
  const db = server(), copies = store(); db.notes.push({ id: 1, subject: 'n1', content: 'Long text', revision: 3, shared_with: null });
  let cut = true; const from = db.from;
  db.from = (table) => { const q = from(table), select = q.select; q.select = (c) => { select(c); if (cut && c.includes('content')) q.then = (done) => done({ data: null, error: new Error('Failed to fetch') }); return q; }; return q; };
  const book = open(db, disk(), { copies }); await wait();
  assert.deepEqual([book.show('n1').state().ready, book.show('other').state().ready], [false, true]);
  cut = false; book.show('n1'); await wait(30);
  assert.equal(book.current('n1').text(), 'Long text');
  book.stop();
});

test('without the database update everything stays on this device, and can be written', async () => {
  const db = server(), storage = disk(); db.missing = true;
  const book = open(db, storage, { copies: store() }); await wait();
  book.create({ subject: 'n1', kind: 'note', title: 'Idea', parent: null, position: 0 });
  await write(book, '', 'General'); await write(book, 'n1', 'The lamp lies');
  assert.equal(book.state().missing, true); book.stop();
  const again = open(db, storage, { copies: store() }); await wait();
  assert.deepEqual([again.show('').text(), again.show('n1').text(), titles(again)], ['General', 'The lamp lies', ['/Idea']]);
  db.missing = false; await again.sync(); await wait(30);
  assert.deepEqual([db.notes.map((n) => n.content).sort(), db.tree[0].title], [['General', 'The lamp lies'], 'Idea']);
  again.stop();
});

test('who can read a note is shown as the server confirmed it', async () => {
  const db = server(), book = open(db, disk(), { copies: store() }); await wait();
  await write(book, 'n1', 'Met a stranger');
  assert.equal(book.shared('n1'), null);
  await book.share('n1', 's');
  assert.deepEqual([book.shared('n1'), db.notes[0].shared_with], ['s', 's']);
  await assert.rejects(book.share('n1', 'elsewhere'), /not in this chronicle/);
  assert.equal(book.shared('n1'), 's');
  await book.share('n1', null);
  assert.deepEqual([book.shared('n1'), db.notes[0].shared_with], [null, null]);
  book.stop();
});

test('without an answer it does not claim to know who can read the note', async () => {
  const db = server(), storage = disk(), copies = store(), book = open(db, storage, { copies, retry: 40 }); await wait();
  await write(book, 'n1', 'Met a stranger');
  // The server shares it, but the answer is lost.
  const { rpc } = db; db.rpc = (...ask) => { rpc(...ask).then(() => {}); return { then: (done) => setTimeout(() => done({ data: null, error: { message: 'Failed to fetch', code: '' } }), 1) }; };
  await assert.rejects(book.share('n1', 's')); db.offline = true;
  assert.equal(book.shared('n1'), undefined);
  await wait(); assert.equal(book.shared('n1'), undefined);
  // Not even after the app was closed.
  book.stop(); const again = open(db, storage, { copies, retry: 40 }); await wait();
  assert.equal(again.shared('n1'), undefined);
  db.offline = false; await wait(80);
  assert.equal(again.shared('n1'), 's');
});

test('an empty page can be shared, and written afterwards', async () => {
  const db = server(), book = open(db, disk(), { copies: store() }); await wait();
  await book.share('ana', 's'); assert.equal(book.shared('ana'), 's');
  await write(book, 'ana', 'Owes a favour'); await wait(30);
  assert.deepEqual([db.notes.length, db.notes[0].content, book.shared('ana')], [1, 'Owes a favour', 's']);
  book.stop();
});

test('a note shared before its text has been read is not shown as an empty one', async () => {
  const db = server(); db.notes.push({ id: 1, subject: 'n1', content: 'Long text', revision: 3, shared_with: null });
  const release = hold(db, 'shared_with'), book = open(db, disk(), { copies: store() }); await wait();
  await book.share('n1', 's');
  assert.equal(book.show('n1').state().ready, false);
  await wait(); assert.equal(book.current('n1').text(), 'Long text');
  release(); await wait(30);
  assert.equal(book.shared('n1'), 's');
});

test('a sync that started before does not show the old readers again', async () => {
  const db = server(), book = open(db, disk(), { copies: store() }); await wait();
  await write(book, 'n1', 'Met a stranger');
  const release = hold(db, 'shared_with');
  const going = book.sync(); await wait(); await book.share('n1', 's');
  release(); await going;
  assert.equal(book.shared('n1'), 's');
  book.stop();
});

test('sharing on another device shows here after a sync', async () => {
  const db = server(), a = open(db, disk(), { copies: store() }), b = open(db, disk(), { copies: store() }); await wait();
  await write(a, 'n1', 'Met a stranger'); await b.sync(); assert.equal(b.shared('n1'), null);
  b.show('n1'); await a.share('n1', 's'); await b.sync();
  assert.equal(b.shared('n1'), 's');
  a.stop(); b.stop();
});

test('it says so while it does not know who can read a note', async () => {
  const db = server(), book = open(db, disk(), { copies: store([], true) }); await wait();
  // Written and shared on another device since the last sync, then opened here.
  db.notes.push({ id: 1, subject: 'n1', content: 'Met a stranger', revision: 1, shared_with: 's' });
  const release = hold(db, 'shared_with');
  book.show('n1'); await wait();
  assert.deepEqual([book.current('n1').text(), book.shared('n1')], ['Met a stranger', undefined]);
  release(); await wait(30);
  assert.equal(book.shared('n1'), 's');
  book.stop();
});
