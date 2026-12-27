import test from 'node:test';
import assert from 'node:assert/strict';
import { dmNotes } from './dmNotes.js';
import { createNotebook } from './notebook.js';
import { disk, server, wait } from './notebookFake.js';

test('what version 2.4.24 left on the device is found and sent', async () => {
  const of = dmNotes('dm', 's'), storage = disk(), db = server(of);
  // Printed by that version: a renamed folder, a new note in it and more text about a character, all without a connection.
  storage.setItem('mage_dm_notebook:dm:s', '{"rows":{"folder:a":{"title":"Session one","parent":null,"position":0,"removed":false,"subject":"folder:a","kind":"folder"},"note:b":{"title":"New note","parent":"folder:a","position":0,"removed":false,"subject":"note:b","kind":"note"}},"pending":{"note:b":"new","folder:a":"changed"},"place":{"open":["folder:a"],"current":"note:b"}}');
  storage.setItem('mage_dm_note:dm:s:char-1', '{"text":"Owes a favour. To Mara.","revision":3}');
  storage.setItem('mage_dm_note:dm:s:note:b', '{"text":"The lamp lies","revision":0}');
  storage.setItem('mage_dm_note:dm:other:', '{"text":"Another chronicle","revision":0}');
  db.tree.push({ id: 1, session_id: 's', subject: 'folder:a', kind: 'folder', title: 'Session 1', parent: null, position: 0, removed: false });
  db.notes.push({ id: 1, session_id: 's', subject: 'char-1', content: 'Owes a favour.', revision: 3 });

  const book = createNotebook(db, of, () => {}, { storage, pause: 1, retry: 5, note: { pause: 1, retry: 5 } });
  assert.deepEqual(book.place(), { open: ['folder:a'], current: 'note:b' });
  await wait(60); book.stop();
  assert.deepEqual(db.tree.map((r) => [r.session_id, r.subject, r.title, r.parent]), [['s', 'folder:a', 'Session one', null], ['s', 'note:b', 'New note', 'folder:a']]);
  assert.deepEqual(db.notes.map((r) => [r.session_id, r.subject, r.content]), [['s', 'char-1', 'Owes a favour. To Mara.'], ['s', 'note:b', 'The lamp lies']]);
  assert.equal(storage.getItem('mage_dm_note:dm:s:char-1'), null);
  assert.ok(storage.getItem('mage_dm_note:dm:other:'));
});
