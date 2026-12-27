import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, flatten, move } from './noteTree.js';

const row = (subject, parent, position, kind = 'folder') => ({ subject, parent, position, kind, title: subject });
const show = (rows) => flatten(arrange(rows)).map((r) => '.'.repeat(r.depth) + r.subject).join(' ');
const after = (rows, change) => rows.map((r) => ({ ...r, ...change[r.subject] }));
const rows = [row('s0', null, 0), row('s1', null, 1), row('s2', null, 2), row('n', 's1', 0, 'note')];

test('a folder dropped into another becomes its sub-folder, with everything in it', () => {
  let now = after(rows, move(arrange(rows), 's1', 's0'));
  assert.equal(show(now), 's0 .s1 ..n s2');
  now = after(now, move(arrange(now), 's2', 's1'));
  assert.equal(show(now), 's0 .s1 ..n ..s2');
  now = after(now, move(arrange(now), 's1', null, 's0'));
  assert.equal(show(now), 's1 .n .s2 s0');
});

test('a note goes under another note, and further down', () => {
  const notes = [row('a', null, 0, 'note'), row('b', null, 1, 'note'), row('c', null, 2, 'note')];
  let now = after(notes, move(arrange(notes), 'b', 'a'));
  now = after(now, move(arrange(now), 'c', 'b'));
  assert.equal(show(now), 'a .b ..c');
  assert.deepEqual(move(arrange(now), 'a', 'c'), {});
  assert.equal(show(after(now, { a: { removed: true } })), 'b .c');
});

test('a folder does not go into itself or into its own sub-folder', () => {
  const now = after(rows, move(arrange(rows), 's1', 's0'));
  assert.deepEqual(move(arrange(now), 's0', 's1'), {});
  assert.deepEqual(move(arrange(now), 's0', 's0'), {});
});

test('rows keep their order when there is no number left between two of them', () => {
  const close = [row('a', null, 1), row('b', null, 1), row('c', null, 5)];
  assert.equal(show(after(close, move(arrange(close), 'c', null, 'b'))), 'a c b');
  let now = rows;
  for (let i = 0; i < 80; i++) now = after(now, move(arrange(now), i % 2 ? 's0' : 's1', null, 's2'));
  assert.equal(show(now), 's1 .n s0 s2');
});

test('nothing gets lost when devices disagree', () => {
  assert.equal(show([row('a', 'b', 0), row('b', 'a', 1), row('c', 'a', 0)]), 'a .c b');
  assert.equal(show([row('a', 'gone', 0), { ...row('b', null, 1), removed: true }, row('c', 'b', 2)]), 'a c');
});
