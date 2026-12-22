import test from 'node:test';
import assert from 'node:assert/strict';
import { createTypingLock, HOLD_MS, SEND_MS } from './typingLock.js';

// Clients share one simulated clock and a network with adjustable latency.
function room(t, latency = 50) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const clients = [];
  const join = (id) => {
    const c = { id, yields: 0, sent: 0 };
    c.lock = createTypingLock({
      id, name: id.toUpperCase(),
      send: (m) => {
        c.sent++;
        for (const o of clients) if (o !== c) setTimeout(() => o.lock.receive(m), latency);
      },
      onYield: () => { c.yields++; },
    });
    clients.push(c);
    return c;
  };
  return { join, tick: (ms) => { for (let i = 0; i < ms; i += 10) t.mock.timers.tick(10); } };
}

test('typing bars others until 2 seconds after the last keystroke', (t) => {
  const { join, tick } = room(t);
  const a = join('a'), b = join('b');
  for (let i = 0; i < 30; i++) { assert.equal(a.lock.typed('p'), true); tick(100); }
  assert.equal(b.lock.holder('p').name, 'A');
  assert.equal(b.lock.typed('p'), false);
  tick(HOLD_MS - 200);
  assert.equal(b.lock.typed('p'), false, 'still barred just before 2 seconds');
  tick(SEND_MS + 200);
  assert.equal(b.lock.holder('p'), null);
  assert.equal(b.lock.typed('p'), true);
  assert.equal(a.lock.typed('p'), true, 'message has not arrived yet');
});

test('the typist is never barred by their own messages', (t) => {
  const { join, tick } = room(t);
  const a = join('a');
  a.lock.typed('p'); a.lock.receive({ page: 'p', id: 'a', name: 'A', held: 0 }); tick(100);
  assert.equal(a.lock.holder('p'), null);
});

test('chapters lock independently', (t) => {
  const { join, tick } = room(t);
  const a = join('a'), b = join('b');
  a.lock.typed('p1'); tick(100);
  assert.equal(b.lock.typed('p1'), false);
  assert.equal(b.lock.typed('p2'), true);
});

test('a simultaneous start leaves exactly one typist', (t) => {
  const { join, tick } = room(t, 100);
  const a = join('a'), b = join('b');
  b.lock.typed('p'); tick(30); a.lock.typed('p'); tick(300);
  assert.equal(a.lock.typed('p'), true);
  assert.equal(b.lock.typed('p'), false);
  assert.deepEqual([a.yields, b.yields], [0, 1]);
});

test('someone who opens the chapter late cannot take over', (t) => {
  const { join, tick } = room(t);
  const b = join('b');
  for (let i = 0; i < 20; i++) { b.lock.typed('p'); tick(100); }
  const a = join('a');
  a.lock.typed('p'); tick(50); b.lock.typed('p'); tick(500);
  assert.equal(b.yields, 0);
  assert.equal(a.yields, 1);
  assert.equal(a.lock.typed('p'), false);
});

test('fast typing is throttled and malformed messages are ignored', (t) => {
  const { join, tick } = room(t);
  const a = join('a'), b = join('b');
  for (let i = 0; i < 100; i++) { a.lock.typed('p'); tick(10); }
  tick(1000);
  assert.ok(a.sent <= 5, String(a.sent));
  for (const m of [null, {}, { page: 'q', id: 3 }, { page: 'q', id: 'x', held: 'no' }]) b.lock.receive(m);
  assert.equal(b.lock.holder('q'), null);
});

test('destroy stops timers and messages', (t) => {
  const { join, tick } = room(t);
  const a = join('a');
  a.lock.typed('p'); tick(10); a.lock.typed('p'); a.lock.destroy(); tick(1000);
  assert.equal(a.sent, 1);
});
