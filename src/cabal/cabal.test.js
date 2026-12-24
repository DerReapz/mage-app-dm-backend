import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch, clampZoom, connected, diffChart, disconnectMember, emptyChart, fitZoom, freePosition, isEmptyPatch,
  joinPatches, minZoom, position, sameChart } from './cabal.js';

const chart = { members: ['a','b','c'].map(id => ({id,name:id,x:10,y:60})),
  links: [{from:'a',to:'b',label:'Allies'}, {from:'c',to:'a',label:'Rivals'}, {from:'b',to:'c',label:'Friends'}] };
test('connections reject self-links and reversed duplicates, movement stays within the board', () => {
  assert.equal(connected(chart.links,'b','a'), true);
  assert.equal(connected([], 'b','b'), true);
  assert.equal(connected([], 'a','b'), false);
  assert.deepEqual(position(-1,150),{x:0,y:100});
});

test('small cabals open at full size and larger organizations open zoomed out', () => {
  assert.deepEqual([0,1,6].map(fitZoom),[1,1,1]);
  assert.equal(fitZoom(24),.5);
  assert.equal(fitZoom(5000),minZoom);
  assert.deepEqual([0,.5,3].map(clampZoom),[minZoom,.5,1]);
});

test('new members of a large organization do not land on top of each other', () => {
  const members = [];
  while (members.length < 40) members.push(freePosition(members));
  members.forEach((a,i) => {
    assert.deepEqual(position(a.x,a.y),a);
    members.slice(i+1).forEach(b => assert.ok(Math.hypot(a.x-b.x,a.y-b.y) > 8));
  });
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
});
