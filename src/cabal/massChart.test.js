import test from 'node:test';
import assert from 'node:assert/strict';
import { fitZoom } from './cabal.js';
import { arrange, gather, joinCharts, partsOf } from './massChart.js';

const m = (id, name) => ({ id, name, x: 0, y: 0 });
const l = (id, from, to, label) => ({ id, from, to, label });
const aria = { id: 'A', name: 'Aria', chart: { members: [m('1', 'Aria'), m('2', 'Marcus'), m('3', 'Selene')], links: [l('x', '1', '2', 'Allies')] } };
const bran = { id: 'B', name: 'Bran', chart: { members: [m('1', 'marcus '), m('2', 'Aria')], links: [l('x', '1', '2', 'Rivals')] } };
const cato = { id: 'C', name: 'Cato' };
const map = (shown = []) => joinCharts(gather([aria, bran, cato], new Set(shown)));
const lines = ({ nodes, edges }) => edges.map(e => [e.from, e.to].map(id => nodes.find(n => n.id === id).name).sort().join('-') + ':' + e.label).sort();

test('charts join where they name the same person', () => {
  const all = map();
  assert.deepEqual(all.nodes.map(n => n.name).sort(), ['Aria', 'Bran', 'Cato', 'Marcus', 'Selene']);
  assert.deepEqual(all.nodes.filter(n => n.pc).map(n => n.name), ['Aria', 'Bran', 'Cato']);
  assert.deepEqual(lines(all), ['Aria-Marcus:Allies', 'Aria-Marcus:Rivals', 'Aria-Selene:', 'Bran-Marcus:']);
  assert.ok(all.nodes.every(n => !n.shown) && all.edges.every(e => !e.shown));
});

test('characters who share a name stay apart', () => {
  const twins = joinCharts(gather([{ ...aria }, { ...aria, id: 'Z' }, bran], new Set()));
  assert.equal(twins.nodes.filter(n => n.name === 'Aria' && n.pc).length, 2);
  assert.equal(twins.nodes.filter(n => n.name === 'Aria').length, 3);
});

test('a choice covers every chart that names the person, and a connection covers its people', () => {
  const all = map();
  const marcus = all.nodes.find(n => n.name === 'Marcus');
  assert.deepEqual(partsOf(marcus, all), [['A', '2'], ['B', '1']]);
  const rivals = all.edges.find(e => e.label === 'Rivals');
  const chosen = partsOf(rivals, all).map(p => p.join('/'));
  assert.deepEqual(chosen.sort(), ['B/1', 'B/2', 'B/x']);
  const after = map(chosen);
  assert.deepEqual(after.edges.filter(e => e.shown).map(e => e.label), ['Rivals']);
  assert.deepEqual(after.nodes.filter(n => n.shown).map(n => n.name).sort(), ['Aria', 'Marcus']);
});

test('a line players can see stays on the DM’s map when the chart changes', () => {
  const chart = { members: [m('1', 'Aria'), m('2', 'Marcus')], links: [l('x', '1', '2', 'Allies')] };
  const seen = gather([{ ...aria, chart }], new Set(['A/', 'A/2', 'A/>2']));
  assert.deepEqual(seen.links.map(e => [e.item, e.shown]), [['x', false], ['>2', true]]);
});

test('people get their own place, and keep it when someone joins', () => {
  const big = n => ({ nodes: Array.from({ length: n }, (_, i) => ({ id: 'n' + i, pc: i < 5 })),
    edges: Array.from({ length: n - 5 }, (_, i) => ({ from: 'n' + (i % 5), to: 'n' + (i + 5) })) });
  const spots = arrange(big(40)), list = [...spots.values()];
  assert.ok(list.every(p => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100));
  // Cards as large as on a phone that shows the whole map.
  const zoom = fitZoom(40), wide = 96 * zoom / (338 - 102 * zoom) * 100, tall = 42 * zoom / (440 - 60 * zoom) * 100;
  list.forEach((a, i) => list.slice(i + 1).forEach(b =>
    assert.ok(Math.abs(a.x - b.x) >= wide || Math.abs(a.y - b.y) >= tall, 'cards overlap')));
  const next = arrange(big(41), spots);
  const moved = [...spots].map(([id, p]) => Math.hypot(p.x - next.get(id).x, p.y - next.get(id).y));
  assert.ok(moved.reduce((a, b) => a + b) / moved.length < 2, 'moved ' + moved);
  assert.deepEqual(arrange({ nodes: [], edges: [] }), new Map());
});
