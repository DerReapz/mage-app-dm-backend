import test from 'node:test';
import assert from 'node:assert/strict';
import { createCabalEditor } from './cabalEditor.js';

const m = (id, x = 10) => ({ id, name: id, x, y: 20 });
const sheet = (...members) => ({ page4: { cabal: { members, links: [] } } });
const wait = ms => new Promise(done => setTimeout(done, ms));
const quick = { pause: 5, retry: 20, poll: 15, settle: 1000 };
function server() {
  const s = { rows: [], fail: null, next: 1,
    list: async () => (s.fail ? { error: s.fail } : { data: s.rows.map(r => ({ ...r })) }),
    add: async patch => { if (s.fail) return { error: s.fail }; const row = { id: s.next++, patch }; s.rows.push(row); return { data: { id: row.id } }; } };
  return s;
}
const move = (id, x) => c => ({ ...c, members: c.members.map(p => p.id === id ? { ...p, x } : p) });
const at = (editor, id) => editor.chart().members.find(p => p.id === id)?.x;

test('a drag shows at once and is sent as one change', async () => {
  const s = server(), e = createCabalEditor(s, sheet(m('a')), () => {}, quick);
  await wait(1);
  for (let x = 11; x <= 40; x++) e.change(move('a', x));
  assert.equal(at(e, 'a'), 40);
  assert.equal(e.state().pending, true);
  await wait(12);
  assert.deepEqual(s.rows.map(r => r.patch), [{ members: { a: { x: 40 } }, links: {} }]);
  assert.deepEqual(e.state(), { ready: true, error: null, pending: false, waiting: true });
  e.stop();
});

test('nothing jumps back between the player’s app taking a change and its sheet arriving', async () => {
  const s = server(), e = createCabalEditor(s, sheet(m('a'), m('b')), () => {}, quick);
  await wait(1);
  e.change(move('a', 40));
  await wait(12);
  s.rows = [];
  await wait(25);
  assert.equal(at(e, 'a'), 40);
  assert.equal(e.state().waiting, false);
  // The player has since moved the same person again.
  e.receive(sheet(m('a', 77), m('b')));
  await wait(2);
  assert.equal(at(e, 'a'), 77);
  e.stop();
});

test('changes made offline are kept and sent later, in order', async () => {
  const s = server(), e = createCabalEditor(s, sheet(m('a')), () => {}, quick);
  await wait(1);
  s.fail = { message: 'offline' };
  e.change(move('a', 40));
  await wait(10);
  assert.equal(e.state().error.message, 'offline');
  e.change(c => ({ ...c, members: [...c.members, m('new')] }));
  s.fail = null;
  await wait(40);
  assert.deepEqual(s.rows.map(r => r.patch), [{ members: { a: { x: 40 }, new: { name: 'new', x: 10, y: 20 } }, links: {} }]);
  assert.equal(e.state().error, null);
  e.stop();
});

test('leaving the chart sends the last change', async () => {
  const s = server(), e = createCabalEditor(s, sheet(m('a')), () => {}, { ...quick, pause: 5000 });
  await wait(1);
  e.change(move('a', 55));
  e.stop();
  await wait(5);
  assert.equal(s.rows.length, 1);
});

test('without the database update the chart can be read but not changed', async () => {
  const s = server();
  s.fail = { code: '42P01' };
  const e = createCabalEditor(s, sheet(m('a')), () => {}, quick);
  await wait(2);
  e.change(move('a', 55));
  assert.equal(at(e, 'a'), 10);
  assert.equal(e.state().error.code, '42P01');
  e.stop();
});
