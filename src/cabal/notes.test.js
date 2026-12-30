import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch, diffChart } from './cabal.js';
import { adoptNotes, changeNotes, followNames, listNotes, notesOn, sameNotes } from './notes.js';

const m = (id, name = id) => ({ id, name, x: 1, y: 1 });
const e = (id, text = id) => ({ id, at: '2026-12-30T10:00:00.000Z', text });
const chart = { members: [m('1', 'Marcus'), m('2', 'Selene')], links: [] };

test('notes belong to a name, however it is written', () => {
  const one = changeNotes(chart, 'Marcus', n => ({ ...n, bio: 'Runs the docks' }));
  const two = changeNotes(one, ' marcus ', n => ({ ...n, log: [...n.log, e('x')] }));
  assert.deepEqual(two.notes, [{ name: 'Marcus', bio: 'Runs the docks', log: [e('x')] }]);
  assert.deepEqual(notesOn(two, 'MARCUS'), { bio: 'Runs the docks', log: [e('x')] });
  assert.deepEqual(notesOn(two, 'Selene'), { bio: '', log: [] });
  assert.equal(chart.notes, undefined);
  assert.deepEqual(changeNotes(two, 'Marcus', () => ({ bio: ' ', log: [] })).notes, []);
});

test('damaged notes do not break a chart', () => {
  for (const notes of [undefined, 'no', [null, 3, { name: 7 }, { name: ' ' }]]) assert.deepEqual(listNotes({ notes }), []);
  assert.deepEqual(listNotes({ notes: [{ name: 'A', bio: 5, log: [null, { id: 'x' }, { id: 'y', text: 'z' }] }] }),
    [{ name: 'A', bio: '', log: [{ id: 'y', at: '', text: 'z' }] }]);
});

test('notes follow a new name, and join what is there already', () => {
  const written = { ...chart, notes: [{ name: 'Marcus', bio: 'Docks', log: [e('x')] }, { name: 'Vane', bio: 'Rich', log: [e('y')] }] };
  const members = [m('1', 'Vane'), m('2', 'Selene')];
  assert.deepEqual(followNames({ ...written, members }, written.members).notes, [{ name: 'Vane', bio: 'Rich\n\nDocks', log: [e('y'), e('x')] }]);
  const patched = applyPatch(written, diffChart(written, { ...written, members: [m('1', 'Marc'), m('2', 'Selene')] }));
  assert.equal(notesOn(patched, 'Marc').bio, 'Docks');
  // Someone who is removed keeps their notes, and so does a name that is still on the chart.
  assert.deepEqual(applyPatch(written, { members: { 1: null }, links: {} }).notes, written.notes);
  assert.deepEqual(followNames({ ...written, members: [m('1', 'New'), m('2', 'Marcus')] }, written.members).notes, written.notes);
});

test('changes from elsewhere join unsaved ones about other people', () => {
  const note = (name, bio) => ({ name, bio, log: [] }), of = (...notes) => ({ ...chart, notes });
  const before = of(note('A', '1'), note('B', '1'), note('C', '1')), after = of(note('A', '1'), note('B', '2'));
  assert.ok(sameNotes(before, structuredClone(before)) && !sameNotes(before, after));
  assert.deepEqual(adoptNotes(of(note('A', 'mine'), note('B', '1'), note('C', '1')), before, after).notes, [note('A', 'mine'), note('B', '2')]);
  assert.equal(adoptNotes(chart, before, before), chart);
});
