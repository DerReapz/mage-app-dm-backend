import test from 'node:test';
import assert from 'node:assert/strict';
import { boxSize, fitView, freeSpot, repel, roomFor, separate, zoomAt } from './web.js';

const box = (id, x, y, w = 100, h = 44) => ({ id, x, y, w, h });
const none = new Map();
const apart = (a, b, gap) => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 + gap - .6 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2 + gap - .6;
const allApart = (boxes, gap = 28) => boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(apart(a, b, gap), a.id + ' ' + b.id)));

test('zooming keeps the place between the fingers where it is', () => {
  const view = { x: 40, y: -10, z: .5 }, at = { x: 200, y: 120 };
  const world = v => [(at.x - v.x) / v.z, (at.y - v.y) / v.z].map(n => Math.round(n * 1e6) / 1e6);
  assert.deepEqual(world(zoomAt(view, 2.5, at.x, at.y)), world(view));
});

test('the whole chart fits, however far apart its boxes are', () => {
  const boxes = [box('a', -3000, 10), box('b', 500, 900), box('c', 0, 0)], v = fitView(boxes, 360, 470);
  for (const b of boxes) for (const side of [-1, 1]) {
    assert.ok(v.x + (b.x + side * b.w / 2) * v.z > 0 && v.x + (b.x + side * b.w / 2) * v.z < 360);
    assert.ok(v.y + (b.y + side * b.h / 2) * v.z > 0 && v.y + (b.y + side * b.h / 2) * v.z < 470);
  }
  assert.equal(fitView([box('a', 0, 0)], 360, 470).z, 1);
  assert.deepEqual(fitView([], 360, 470), { x: 180, y: 235, z: 1 });
});

test('a crowd spreads out until everyone has room, also from one single place', () => {
  allApart(separate(Array.from({ length: 60 }, (_, i) => box('b' + i, i % 8 * 30, Math.floor(i / 8) * 20, 80 + i % 5 * 25)), none));
  allApart(separate(Array.from({ length: 12 }, (_, i) => box('b' + i, 0, 0)), none));
  const calm = [box('a', 0, 0), box('b', 0, 100)];
  assert.deepEqual(separate(structuredClone(calm), none), calm);
});

test('a held box stays under the finger while the others drift away little by little', () => {
  const boxes = [box('held', 0, 0), box('b', 90, 0), box('c', 220, 0)];
  repel(boxes, none, .1, 'held');
  assert.equal(boxes[0].x, 0);
  assert.ok(boxes[1].x > 90 && boxes[1].x < 100);
  for (let i = 0; i < 300; i++) repel(boxes, none, .1, 'held');
  assert.deepEqual([boxes[0].x, boxes[0].y], [0, 0]);
  allApart(boxes);
});

test('connected people leave room for the words between them', () => {
  const rooms = roomFor([{ from: 'b', to: 'a', label: 'Sworn enemies' }, { from: 'a', to: 'c', label: '' }]);
  assert.equal(rooms.size, 1);
  const [a, b] = separate([box('a', 0, 0), box('b', 0, 50)], rooms);
  assert.ok(b.y - a.y - 44 >= 41);
});

test('new members land near the middle without touching anyone', () => {
  const boxes = [];
  for (let i = 0; i < 40; i++) boxes.push({ id: i, ...freeSpot(boxes, 'Member ' + i), ...boxSize('Member ' + i) });
  allApart(boxes);
  assert.ok(boxes.every(b => Math.hypot(b.x, b.y) < 900));
});
