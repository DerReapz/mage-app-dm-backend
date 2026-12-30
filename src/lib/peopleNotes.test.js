import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const mock = 'data:text/javascript,export const supabase={};';
const hooks = registerHooks({ resolve: (s, c, next) => (s === './supabase.js' ? { url: mock, shortCircuit: true } : next(s, c)) });
const { createPeopleNotes } = await import('./peopleNotes.js').finally(() => hooks.deregister());

const wait = (ms = 5) => new Promise(r => setTimeout(r, ms));
function server() {
  const db = { rows: [], shown: [], offline: false, sheets: [
    { id: 'A', source: 'a', name: 'Aria', notes: [{ name: 'marcus', bio: 'Docks', log: [{ id: 'e1', at: '2026-12-01', text: 'Paid' }] }] },
    { id: 'B', source: 'b', name: 'Bran', notes: 'broken' }] };
  const lost = { error: { message: 'offline' } };
  return Object.assign(db, {
    load: async () => (db.offline ? lost : structuredClone({ rows: db.rows, shown: db.shown, sheets: db.sheets })),
    save: async row => { if (db.offline) return lost; db.rows = [...db.rows.filter(r => r.id !== row.id), structuredClone(row)]; return {}; },
    remove: async id => { if (db.offline) return lost; db.rows = db.rows.filter(r => r.id !== id); return {}; },
    choose: async (list, on) => { if (db.offline) return lost;
      db.shown = [...db.shown.filter(s => !list.some(c => c.item === s.item)), ...(on ? list : [])]; return {}; },
  });
}
let n = 0;
async function open(db, more) {
  const notes = createPeopleNotes(db, () => {}, { poll: 1e6, retry: 10, makeId: () => 'id' + ++n, ...more });
  await wait();
  return notes;
}
const event = (id, text = id) => ({ id, at: '2026-12-30T10:00:00Z', text });

test('the DM writes a biography and a log, and reads the players’', async () => {
  const db = server(), notes = await open(db);
  notes.save('Marcus', o => ({ ...o, bio: 'A vampire' }));
  notes.save('MARCUS', o => ({ ...o, bio: 'An old vampire', log: [...o.log, event('x', 'At the opera')] }));
  assert.equal(notes.own('marcus').bio, 'An old vampire');
  await wait();
  assert.deepEqual(db.rows.map(r => [r.kind, r.content, r.shown]), [['bio', 'An old vampire', false], ['event', 'At the opera', false]]);
  assert.deepEqual(notes.others('Marcus').map(o => [o.by, o.kind, o.text, o.shown]), [['Aria', 'bio', 'Docks', false], ['Aria', 'event', 'Paid', false]]);
  notes.save('Marcus', o => ({ ...o, log: [] }));
  await wait();
  assert.equal(db.rows.length, 1);
  notes.stop();
});

test('nothing is shown to players until the DM chooses it', async () => {
  const db = server(), notes = await open(db);
  notes.save('Marcus', o => ({ bio: 'Secret', log: [event('x')] }));
  notes.show('Marcus', [{ own: true, id: 'x' }, ...notes.others('Marcus')], true);
  await wait();
  assert.deepEqual(db.rows.map(r => r.shown), [false, true]);
  assert.deepEqual(db.shown.map(s => [s.character_id, s.source_id, s.item]), [['A', 'a', '!bio:marcus'], ['A', 'a', '!event:e1']]);
  notes.show('Marcus', notes.others('Marcus').slice(0, 1), false);
  await wait();
  assert.deepEqual(db.shown.map(s => s.item), ['!event:e1']);
  await notes.reload();
  assert.deepEqual(notes.others('Marcus').map(o => o.shown), [false, true]);
  notes.stop();
});

test('without a connection nothing written is lost, and leaving still sends it', async () => {
  const db = server(), notes = await open(db);
  db.offline = true;
  notes.save('Marcus', o => ({ ...o, bio: 'Kept' }));
  await wait();
  assert.ok(notes.state().error);
  await notes.reload();
  assert.equal(notes.own('Marcus').bio, 'Kept');
  notes.stop();
  db.offline = false;
  await wait(30);
  assert.equal(db.rows[0].content, 'Kept');
});

test('notes can move to another name without showing what was hidden', async () => {
  const db = server(), notes = await open(db);
  notes.save('Old', () => ({ bio: 'Hidden', log: [event('x')] }));
  notes.save('New', () => ({ bio: 'Known', log: [] }));
  notes.show('New', [{ own: true, id: 'bio' }], true);
  assert.deepEqual(notes.names(), ['marcus', 'New', 'Old']);
  notes.move('Old', 'New');
  await wait();
  assert.deepEqual(notes.own('New'), { bio: 'Known\n\nHidden', bioShown: false, log: [{ ...event('x'), shown: false }] });
  assert.deepEqual([notes.names(), db.rows.length], [['marcus', 'New'], 2]);
  notes.stop();
});
