import test from 'node:test';
import assert from 'node:assert/strict';
import { answerText, groupLines, inRecording, keepLines, mergeLines, problemText, recordingView, transcriptTitle } from './recordingView.js';

const off = { state: 'off' };
const entry = (people = [], more) => ({ id: 't', dm: false, people, problem: '', ...more });
const me = (more) => ({ id: 'me', state: 'on', live: true, ready: false, ...more });
const view = (list, phone = off, later = [], native = true, asking = '') => recordingView({ uid: 'me', list, phone, later, asking }, native);
// A recording that waits until everyone has accepted.
const asks = (answer, more, people = []) => entry(people, { asks: true, waiting: true, answer, asked: null, ...more });

test('asks once, and only where recording is possible', () => {
  assert.equal(view([]).kind, 'none');
  assert.equal(view([entry()]).kind, 'ask');
  assert.equal(view([entry()], off, ['t']).kind, 'none');
  assert.equal(view([entry()], off, [], false).kind, 'none');
  assert.equal(view([entry([me({ state: 'left', live: false })])]).kind, 'none', 'someone who left is not asked again');
});

test('asks every player, also in a browser', () => {
  for (const native of [true, false]) {
    assert.equal(view([asks(null)], off, [], native).kind, 'ask');
    assert.equal(view([asks(null)], off, ['t'], native).kind, 'unanswered', 'Mage still waits after the question was closed');
    assert.equal(view([asks('no')], off, ['t'], native).kind, 'declined');
    assert.equal(view([asks('away')], off, [], native).kind, 'none');
  }
  assert.equal(view([asks('no', {}, [me({ state: 'left', live: false })])]).kind, 'declined', 'withdrew later on');
  assert.equal(view([asks(null, { waiting: false })]).kind, 'ask', 'the DM said that they are not here, but they are');
  assert.equal(view([asks('yes')], off, [], false).kind, 'none', 'nothing more to do in a browser');
});

test('the question comes back to change an answer', () => {
  for (const answer of [null, 'yes', 'no', 'away']) assert.equal(view([asks(answer)], off, ['t'], true, 't').kind, 'ask');
  assert.equal(view([asks('yes', {}, [me()])], { state: 'on', transcript: 't', online: true }, [], true, 't').kind, 'ask', 'also while this phone listens');
  assert.equal(view([asks('no')], off, [], true, 'over').kind, 'declined');
});

test('someone who accepted without the microphone can still join', () => {
  const { kind, notice } = view([asks('yes')]);
  assert.equal(kind, 'missed');
  assert.match(notice, /You accepted/);
  assert.equal(view([asks('yes')], off, ['t']).kind, 'none', 'can be dismissed');
  assert.equal(view([asks('yes', {}, [me({ state: 'left', live: false })])]).kind, 'none', 'stopped only this phone');
  assert.match(view([asks('yes', {}, [me({ live: false })])]).notice, /stopped listening/);
});

test('says that Mage waits, and only the DM learns for whom', () => {
  const phone = { state: 'waiting', transcript: 't', online: true };
  const player = view([asks('yes', {}, [me()])], phone);
  assert.deepEqual([player.kind, player.starting], ['waiting', false]);
  assert.match(player.notice, /until everyone has accepted/);
  assert.match(view([asks('yes', {}, [me()])], { ...phone, online: false }).notice, /No connection.*microphone stays off/);
  // Everyone has accepted, but this phone has not heard so yet.
  const soon = view([asks('yes', { waiting: false }, [me()])], phone);
  assert.deepEqual([soon.kind, soon.starting, soon.notice], ['waiting', true, '']);
  assert.equal(view([], phone).kind, 'waiting');

  const asked = [['Pat', 'yes'], ['Alex', null], ['Bram', 'no'], ['Webb', 'absent'], ['Kim', null], ['Lee', 'away']].map(([name, answer]) => ({ id: name, name, answer }));
  const dm = (more, people = [me()]) => asks(null, { dm: true, asked, ...more }, people);
  assert.equal(view([dm()], phone).notice, 'Declined: Bram. No answer yet: Alex, Kim.');
  const paused = view([dm()], { ...phone, state: 'paused' });
  assert.deepEqual([paused.kind, paused.notice], ['paused', 'Declined: Bram. No answer yet: Alex, Kim.'], 'also while the phone of the DM is paused');
  assert.equal(view([dm({ asked: asked.slice(0, 2) })], phone).notice, 'No answer yet: Alex.');
  assert.equal(view([dm({}, [me({ state: 'left', live: false })])]).kind, 'waiting', 'without this phone in it');
  assert.equal(view([dm({}, [])], off, [], false).notice, 'Declined: Bram. No answer yet: Alex, Kim.', 'in a browser');
  assert.equal(view([dm({}, [])]).kind, 'ask', 'another phone of the DM may join');
  assert.equal(view([dm({}, [])], off, ['t']).kind, 'waiting');
  assert.equal(view([dm({ waiting: false }, [])], off, ['t']).kind, 'none');
});

test('one recording does not hide what another one asks', () => {
  const other = (t) => ({ ...t, id: 'other' });
  const shown = (...args) => { const { kind, entry: e } = view(...args); return [e.id, kind]; };
  assert.deepEqual(shown([other(asks('away')), asks(null)]), ['t', 'ask']);
  assert.deepEqual(shown([other(asks(null)), asks(null)], off, ['other']), ['t', 'ask']);
  assert.deepEqual(shown([other(asks('no')), asks(null)], off, ['t']), ['t', 'unanswered']);
  assert.deepEqual(shown([asks(null), other(entry([], { dm: true }))]), ['other', 'ask'], 'their own chronicle first');
  assert.deepEqual(shown([other(entry([], { dm: true })), asks('yes', {}, [me()])], { state: 'on', transcript: 't', online: true }), ['t', 'on']);
  assert.equal(view([other(entry([], { dm: true }))], { state: 'on', transcript: 't', online: true }).entry, null, 'never ends another recording than the one shown');
});

test('knows whether this phone is in a recording', () => {
  for (const state of ['on', 'paused', 'waiting']) assert.equal(inRecording({ state, transcript: 't' }, 't'), true);
  assert.equal(inRecording({ state: 'on', transcript: 'other' }, 't'), false);
  for (const state of ['off', 'sending']) assert.equal(inRecording({ state, transcript: 't' }, 't'), false);
  assert.deepEqual(['yes', 'no', 'away', 'absent', null].map(answerText), ['Accepted', 'Declined', 'Not at the table', 'Not here', 'No answer yet']);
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
