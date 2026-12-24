import test from 'node:test';
import assert from 'node:assert/strict';
import { groupLines, keepLines, mergeLines, problemText, recordingView, transcriptTitle } from './recordingView.js';

const off = { state: 'off' };
const entry = (people = [], more) => ({ id: 't', dm: false, people, problem: '', ...more });
const me = (more) => ({ id: 'me', state: 'on', live: true, ready: false, ...more });
const view = (list, phone = off, later = [], native = true) => recordingView({ uid: 'me', list, phone, later }, native);

test('asks once, and only where recording is possible', () => {
  assert.equal(view([]).kind, 'none');
  assert.equal(view([entry()]).kind, 'ask');
  assert.equal(view([entry()], off, ['t']).kind, 'none');
  assert.equal(view([entry()], off, [], false).kind, 'none');
  assert.equal(view([entry([me({ state: 'left', live: false })])]).kind, 'none', 'someone who left is not asked again');
});

test('notices when this phone dropped out', () => {
  assert.equal(view([entry([me({ live: false })])]).kind, 'missed');
  assert.equal(view([entry([me()])]).kind, 'none', 'the same account may record on another phone');
  assert.equal(view([entry([me()])], { state: 'sending', lost: 't', transcript: 't' }).kind, 'missed');
  assert.equal(view([entry([me({ state: 'left', live: false })])], { state: 'off', lost: 't' }).kind, 'missed', 'still said once everything is sent');
  assert.equal(view([entry([me({ state: 'left', live: false })])], { state: 'off', lost: 'older' }).kind, 'none');
  assert.equal(view([entry([me({ live: false })])], off, ['t']).kind, 'none', 'can be dismissed');
});

test('shows the most urgent notice', () => {
  const on = { state: 'on', transcript: 't', online: true };
  assert.deepEqual(view([entry([me({ ready: true })])], on), { kind: 'on', entry: entry([me({ ready: true })]), notice: '', taught: true, unsure: false });
  assert.match(view([entry([me()], { problem: 'balance' })], { ...on, silent: true, online: false }).notice, /No sound/);
  assert.match(view([entry([me()], { problem: 'balance' })], { ...on, online: false }).notice, /stays on this phone/);
  assert.match(view([entry([me()], { problem: 'balance' })], on).notice, /out of credit/);
  assert.match(view([entry([me()])], { ...on, problem: 'function' }).notice, /transcribe/);
  assert.equal(view([entry([me()])], { ...on, state: 'paused', silent: true }).notice, '');
  assert.equal(problemText('toString'), '');
});

test('knows a voice from before, unless it cannot tell which one it is', () => {
  const on = { state: 'on', transcript: 't', online: true }, voice = (more) => { const { taught, unsure } = view([entry([me(more)])], on); return [taught, unsure]; };
  assert.deepEqual(voice({ ready: true, unsure: false }), [true, false]);
  assert.deepEqual(voice({ ready: false, unsure: true }), [false, true]);
  assert.deepEqual(voice({ ready: false }), [false, false], 'before update 020');
});

test('says when the last lines are still being sent', () => {
  assert.equal(view([], { state: 'sending', waiting: 2, transcript: 't' }).kind, 'sending');
  assert.equal(view([], { state: 'sending', waiting: 0, transcript: 't' }).kind, 'none');
});

const line = (id, at, name, speaker = name) => ({ id, at: `2026-12-23T20:${at}:00+00:00`, name, speaker, text: id });
test('late lines land in their place', () => {
  let lines = [];
  for (const l of [line('b', '02', 'A'), line('c', '03', 'A'), line('a', '01', 'B')]) lines = mergeLines(lines, l);
  assert.deepEqual(lines.map((l) => l.id), ['a', 'b', 'c']);
  lines = mergeLines(lines, { ...line('b', '02', 'A'), text: 'new' });
  assert.equal(lines[1].text, 'new');
  assert.equal(mergeLines(lines, { id: 'elsewhere', gone: true }), lines);
  assert.deepEqual(mergeLines(lines, { id: 'b', gone: true }).map((l) => l.id), ['a', 'c']);
  // Times that are written differently, and two lines from the same moment.
  const at = (id, time) => ({ ...line(id, '05', 'A'), at: `2026-12-23T20:05:${time}` });
  let quick = [];
  for (const l of [at('g', '01.5+00:00'), at('e', '01+00:00'), at('f', '01.25Z'), at('d', '01.000+00:00')]) quick = mergeLines(quick, l);
  assert.deepEqual(quick.map((l) => l.id), ['d', 'e', 'f', 'g']);
  // Reading everything again replaces only what changed.
  const again = keepLines(lines, [{ ...lines[0] }, { ...lines[1], name: 'C' }, line('d', '04', 'A')]);
  assert.equal(again[0], lines[0]);
  assert.deepEqual(again.map((l) => l.id + l.name), ['aB', 'bC', 'dA']);
});

test('one person speaking on is one group', () => {
  const groups = groupLines([line('a', '01', 'A'), line('b', '02', 'A'), line('c', '03', 'B'), line('d', '04', 'A'), line('e', '30', 'A')]);
  assert.deepEqual(groups.map((g) => g.lines.length), [2, 1, 1, 1]);
});

test('a recording without a name shows its date', () => {
  assert.equal(transcriptTitle({ title: 'First night', started_at: '2026-12-23T20:00:00Z' }), 'First night');
  assert.match(transcriptTitle({ title: '', started_at: '2026-12-23T20:00:00Z' }), /2026/);
});
