import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch, connected, diffChart, disconnectMember, emptyChart, isEmptyPatch, joinPatches, onPaper, placeAt, placeOf,
  position, sameChart } from './cabal.js';

const chart = { members: ['a','b','c'].map(id => ({id,name:id,x:10,y:60})),
  links: [{from:'a',to:'b',label:'Allies'}, {from:'c',to:'a',label:'Rivals'}, {from:'b',to:'c',label:'Friends'}] };
test('connections reject self-links and reversed duplicates, movement stays within the board', () => {
  assert.equal(connected(chart.links,'b','a'), true);
  assert.equal(connected([], 'b','b'), true);
  assert.equal(connected([], 'a','b'), false);
  assert.deepEqual(position(-1,150),{x:0,y:100});
});

test('a place on the endless web survives saving, and earlier versions still get one they can show', () => {
  for (const at of [{ x: 0, y: 0 }, { x: -37.4, y: 81.2 }, { x: 5000, y: -1234.5 }]) {
    const kept = { id: 'a', name: 'a', ...placeAt(at) };
    assert.deepEqual(placeOf(kept), at);
    assert.ok([kept.x, kept.y].every(n => n >= 0 && n <= 100));
  }
  assert.deepEqual(Object.values(placeAt({ x: 1e9, y: -1e9 })), [100, 0, 1e5, -1e5]);
});

test('charts from earlier versions keep their arrangement', () => {
  assert.deepEqual(placeOf({ x: 50, y: 50 }), { x: 0, y: 0 });
  assert.deepEqual(placeOf({ x: 100, y: 0 }), { x: 150, y: -200 });
  // Moved sideways by an earlier version, which knows only x and y.
  assert.deepEqual(placeOf({ ...placeAt({ x: 900, y: 700 }), x: 60 }), { x: 30, y: 700 });
});

test('the printed sheet shows the whole chart', () => {
  const old = [{ id: 'a', x: 10, y: 90 }, { id: 'b', x: 33, y: 0 }];
  onPaper(old).forEach((m, i) => { assert.ok(Math.abs(m.x - old[i].x) < 1e-9 && Math.abs(m.y - old[i].y) < 1e-9); });
  const wide = onPaper([{ x: -900, y: 0 }, { x: 0, y: 0 }, { x: 900, y: 100 }].map(placeAt));
  assert.deepEqual(wide.map(m => Math.round(m.x)), [0, 50, 100]);
  assert.deepEqual(wide.map(m => Math.round(m.y)), [50, 50, 75]);
});

test('member removal retains other connections and does not change the original graph', () => {
  const updated = disconnectMember(chart,'a');
  assert.deepEqual(updated.links,[chart.links[2]]);
  assert.equal(updated.members.length,2);
  assert.equal(chart.links.length,3);
});

const m = (id, x = 10, y = 20, name = id) => ({ id, name, x, y });
const l = (id, from, to, label = 'Allies') => ({ id, from, to, label });
const start = { members: [m('a'), m('b'), m('c')], links: [l('ab', 'a', 'b'), l('bc', 'b', 'c')] };

test('a patch carries exactly the difference between two charts', () => {
  const end = { members: [m('a', 50), m('c'), m('d')], links: [l('ac', 'a', 'c')] };
  const patch = diffChart(start, end);
  assert.deepEqual(patch.members, { a: { x: 50 }, b: null, d: { name: 'd', x: 10, y: 20 } });
  assert.deepEqual(applyPatch(start, patch), end);
  assert.deepEqual(applyPatch(applyPatch(start, patch), patch), end);
  assert.ok(isEmptyPatch(diffChart(end, end)));
  assert.ok(sameChart(undefined, emptyChart));
});

test('changes by the DM and the player to one chart are both kept', () => {
  const dm = diffChart(start, { ...start, members: [m('a', 90), m('b'), m('c'), m('new')] });
  const player = { members: [m('a', 10, 20, 'Renamed'), m('b', 70), m('c')], links: [l('ab', 'a', 'b', 'Rivals'), start.links[1]] };
  assert.deepEqual(applyPatch(player, dm), { members: [m('a', 90, 20, 'Renamed'), m('b', 70), m('c'), m('new')], links: player.links });
});

test('what one side removed stays removed, without loose connections', () => {
  const without = disconnectMember(start, 'b');
  const dm = diffChart(start, { members: [m('a'), m('b', 80), m('c')], links: [...start.links, l('new', 'b', 'a')] });
  assert.deepEqual(applyPatch(without, dm), without);
  const both = applyPatch({ ...start, links: [l('mine', 'c', 'a')] }, { members: {}, links: { theirs: l('theirs', 'a', 'c') } });
  assert.deepEqual(both.links.map(x => x.id), ['mine']);
});

test('joined patches equal one after the other', () => {
  const steps = [{ ...start, members: [m('a', 30), m('b'), m('c'), m('d')] }, { members: [m('a', 30, 60), m('c'), m('d', 1)], links: [] }];
  const one = diffChart(start, steps[0]), two = diffChart(steps[0], steps[1]);
  assert.deepEqual(applyPatch(start, joinPatches(one, two)), steps[1]);
});

test('damaged patches cannot damage a chart', () => {
  for (const patch of [null, {}, { members: 3, links: [] }, { members: { x: 'no', y: { name: '', x: 1, y: 1 }, z: { name: 'z', x: 'left', y: 1 } } },
    { links: { q: { from: 'a', to: 'nobody', label: 'x' } } }]) assert.deepEqual(applyPatch(start, patch), start);
  assert.deepEqual(applyPatch(start, { members: { a: { x: 900 } } }).members[0], m('a', 100));
  assert.deepEqual(applyPatch(undefined, null), emptyChart);
  assert.deepEqual(applyPatch(start, { members: { a: { wx: 'far' } } }), start);
});

test('a move beyond the old edge travels, and an earlier version does not undo the place', () => {
  const far = { ...start, members: [{ ...start.members[0], ...placeAt({ x: 700, y: 0 }) }, ...start.members.slice(1)] };
  const farther = { ...far, members: [{ ...far.members[0], ...placeAt({ x: 800, y: 0 }) }, ...far.members.slice(1)] };
  assert.deepEqual(diffChart(far, farther).members, { a: { wx: 800 } });
  assert.deepEqual(applyPatch(far, diffChart(far, farther)), farther);
  assert.ok(isEmptyPatch(diffChart(far, { ...far, members: far.members.map(({ wx, wy, ...rest }) => rest) })));
});
