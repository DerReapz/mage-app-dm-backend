import test from 'node:test';
import assert from 'node:assert/strict';
import { createChapterSaver, mergeRow } from './chapterSaver.js';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const disk = new Map();
  const storage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v), removeItem: (k) => disk.delete(k) };
  const rows = new Map([['p', { id: 'p', title: 'Prologue', content: 'old', updated_at: 1 }]]);
  const net = { up: true, loseReply: false, writes: 0, onRead: null };
  let rev = 1;
  const api = {
    read: async (id) => { if (!net.up) throw Error('offline'); const r = rows.get(id); const copy = r ? { ...r } : null; net.onRead?.(); return copy; },
    write: async (id, content, updated_at) => {
      if (!net.up) throw Error('offline');
      const r = rows.get(id); if (!r || r.updated_at !== updated_at) return null;
      Object.assign(r, { content, updated_at: ++rev }); net.writes++;
      if (net.loseReply) { net.loseReply = false; throw Error('reply lost'); }
      return { ...r };
    },
    recover: async (row) => { net.onRecover?.(); if (!net.up) throw Error('offline'); if (!rows.has(row.id)) rows.set(row.id, { ...row, updated_at: ++rev }); return { ...rows.get(row.id) }; },
  };
  let ids = 0;
  const log = [];
  const make = () => createChapterSaver({ key: 'k', storage, api, newId: () => (ids++ ? `recovered${ids}` : 'recovered'), onStatus: (s) => log.push(s) });
  const other = (content) => Object.assign(rows.get('p'), { content, updated_at: ++rev });
  const flushAsync = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const tick = async (ms) => { for (let i = 0; i < ms; i += 100) { t.mock.timers.tick(100); await flushAsync(); } };
  return { rows, net, make, other, tick, log, disk };
}
const page = { id: 'p', title: 'Prologue', position: 0, content: 'old' };

test('saves after a pause and clears the local copy', async (t) => {
  const { make, rows, tick, log } = setup(t); const s = make();
  s.edit(page, 'new'); assert.equal(s.textOf('p'), 'new');
  await tick(800);
  assert.equal(rows.get('p').content, 'new'); assert.equal(s.textOf('p'), null); assert.equal(log.at(-1), 'saved');
});

test('continuous typing is still saved every few seconds', async (t) => {
  const { make, rows, tick } = setup(t); const s = make(); let text = 'old';
  for (let i = 0; i < 60; i++) { const before = text; text += i; s.edit({ ...page, content: before }, text); await tick(100); }
  assert.ok(rows.get('p').content.length > 40, rows.get('p').content);
  await tick(3000); assert.equal(rows.get('p').content, text); assert.equal(rows.size, 1);
});

test('text survives closing the app before a save', async (t) => {
  const { make, rows, tick, net } = setup(t); net.up = false;
  const s = make(); s.edit(page, 'typed offline'); s.destroy(); await tick(200);
  net.up = true; const again = make();
  assert.equal(again.textOf('p'), 'typed offline'); again.flush(); await tick(100);
  assert.equal(rows.get('p').content, 'typed offline');
});

test('failed saves are kept, reported and retried', async (t) => {
  const { make, rows, tick, net, log } = setup(t); const s = make(); net.up = false;
  s.edit(page, 'keep me'); await tick(1000);
  assert.equal(log.at(-1), 'error'); assert.equal(s.textOf('p'), 'keep me');
  net.up = true; await tick(6000);
  assert.equal(rows.get('p').content, 'keep me'); assert.equal(log.at(-1), 'saved');
});

test('never overwrites newer text: both versions are kept', async (t) => {
  const { make, rows, tick, net, other } = setup(t); const s = make(); net.up = false;
  s.edit(page, 'mine'); await tick(1000); other('theirs'); net.up = true; await tick(6000);
  assert.equal(rows.get('p').content, 'theirs');
  assert.equal(rows.get('recovered').content, 'mine'); assert.equal(rows.get('recovered').title, 'Prologue (recovered)');
  assert.equal(s.textOf('p'), null);
});

test('a change landing between read and write is not overwritten', async (t) => {
  const { make, rows, tick, net, other } = setup(t); const s = make();
  net.onRead = () => { net.onRead = null; other('theirs'); };
  s.edit(page, 'mine'); await tick(1000);
  assert.equal(rows.get('p').content, 'theirs'); assert.equal(rows.get('recovered').content, 'mine');
});

test('a lost reply is not mistaken for someone else\'s edit', async (t) => {
  const { make, rows, tick, net } = setup(t); const s = make(); net.loseReply = true;
  s.edit(page, 'one'); await tick(1000); s.edit(page, 'one two'); await tick(6000);
  assert.equal(rows.get('p').content, 'one two'); assert.equal(rows.size, 1);
});

test('a chapter that no longer exists is recovered', async (t) => {
  const { make, rows, tick } = setup(t); const s = make();
  s.edit(page, 'mine'); rows.delete('p'); await tick(1000);
  assert.equal(rows.get('recovered').content, 'mine');
});

test('giving way drops only a turn that just began', async (t) => {
  const { make, tick, net } = setup(t); const s = make(); net.up = false;
  s.edit(page, 'x'); await tick(200); assert.equal(s.giveWay('p'), true); assert.equal(s.textOf('p'), null);
  s.edit(page, 'long unsaved'); await tick(5000); assert.equal(s.giveWay('p'), false); assert.equal(s.textOf('p'), 'long unsaved');
});

test('works when device storage is full or corrupt', async (t) => {
  const { make, rows, tick, disk } = setup(t); disk.set('k', '{bad');
  const s = make(); disk.set = () => { throw Error('quota'); };
  s.edit(page, 'new'); await tick(1000); assert.equal(rows.get('p').content, 'new');
});

test('a lost reply followed by a failed retry makes no duplicate', async (t) => {
  const { make, rows, tick, net } = setup(t); const s = make(); net.loseReply = true;
  s.edit(page, 'one'); await tick(1000);
  s.edit(page, 'one two'); net.onRead = () => { net.up = false; net.onRead = null; }; await tick(1000);
  net.up = true; await tick(6000);
  assert.equal(rows.get('p').content, 'one two'); assert.equal(rows.size, 1);
});

test('typing during a recovery continues in the recovered chapter', async (t) => {
  const { make, rows, tick, net, other } = setup(t); const s = make(); net.up = false;
  s.edit(page, 'mine'); await tick(1000); other('theirs'); net.up = true;
  net.onRecover = () => { net.onRecover = null; s.edit(page, 'mine, continued'); };
  await tick(8000);
  assert.equal(rows.get('p').content, 'theirs'); assert.equal(rows.get('recovered').content, 'mine, continued');
  assert.equal(rows.size, 2);
});

test('a closed editor does not disturb text typed after reopening', async (t) => {
  const { make, tick, disk, rows } = setup(t); const first = make();
  first.edit(page, 'one'); first.destroy();
  const second = make(); second.edit(page, 'one two'); await tick(50);
  assert.equal(JSON.parse(disk.get('k')).p.content, 'one two');
  await tick(3000); assert.equal(rows.get('p').content, 'one two'); assert.equal(rows.size, 1); assert.equal(disk.has('k'), false);
});

test('server rows never replace unsaved or newer text on screen', () => {
  const shown = { id: 'p', title: 'A', content: 'new', updated_at: '2026-01-01T00:00:02.5+00:00' };
  const old = { id: 'p', title: 'A', content: 'old', updated_at: '2026-01-01T00:00:02+00:00' };
  const next = { id: 'p', title: 'B', content: 'newer', updated_at: '2026-01-01T00:00:03+00:00' };
  assert.equal(mergeRow(shown, old, null).content, 'new');
  assert.equal(mergeRow(shown, next, null).content, 'newer');
  assert.deepEqual([mergeRow(shown, next, 'typing').content, mergeRow(shown, next, 'typing').title], ['typing', 'B']);
  assert.equal(mergeRow(undefined, next, 'typing').content, 'typing');
  // Realtime leaves out long text that a rename did not change.
  const { content, ...rename } = next;
  assert.equal(mergeRow(shown, rename, null).content, 'new');
});
