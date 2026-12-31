import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiceLog } from './diceLog.js';

const roll = (id, dice = [[10, 4]]) => ({ chronicles: [{ id: 'c', roll: id }], difficulty: 6, dice, paradox: [[]] });
function setup(answers = []) {
  const calls = [], timers = [], who = { uid: 'ada' };
  const log = createDiceLog(async (name, args) => {
    calls.push([name, args.p_id, args.p_dice, args]);
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return { error: answer ?? null };
  }, () => who.uid, { later: (run, ms) => timers.push([run, ms]), cancel() {} });
  return { log, calls, timers, who, answers };
}

test('sends each roll, to every chronicle the character is in', async () => {
  const { log, calls } = setup();
  await log.send({ ...roll('r1'), chronicles: [{ id: 'c', roll: 'r1' }, { id: 'd', roll: 'r2' }] });
  assert.deepEqual(calls.map((c) => c[1]), ['r1', 'r2']);
  assert.equal(log.state(), 'sent');
  await log.send({ ...roll('r3'), chronicles: [] });
  assert.equal(calls.length, 2);
});

test('keeps what could not be sent, in its newest version and in order', async () => {
  const { log, calls, timers } = setup([new Error('offline'), new Error('offline'), { message: 'Failed to fetch' }]);
  await log.send(roll('r1'));
  assert.equal(log.state(), 'waiting');
  await log.send(roll('r1', [[10, 4], [7]]));
  await log.send(roll('r2'));
  assert.deepEqual(timers.map((t) => t[1]), [3000, 6000, 12000]);
  await timers.at(-1)[0]();
  assert.deepEqual(calls.slice(3).map((c) => c.slice(1, 3)), [['r1', [[10, 4], [7]]], ['r2', [[10, 4]]]]);
  assert.equal(log.state(), 'sent');
});

test('a re-roll made while the roll is on its way is sent after it', async () => {
  const { log, calls } = setup();
  const first = log.send(roll('r1'));
  log.send(roll('r1', [[10, 4], [7]]));
  await first;
  assert.deepEqual(calls.map((c) => c[2]), [[[10, 4]], [[10, 4], [7]]]);
});

test('gives up on what the database refuses, and says so', async () => {
  const { log, calls, timers } = setup([{ code: 'P0001', message: 'You are not in this chronicle' }]);
  await log.send(roll('r1'));
  assert.equal(log.state(), 'refused');
  await log.send(roll('r2'));
  assert.deepEqual([log.state(), calls.length, timers.length], ['sent', 2, 0]);
  const old = setup([{ code: 'PGRST202' }]);
  await old.log.send(roll('r1'));
  assert.deepEqual([old.log.state(), old.timers.length], ['missing', 0]);
});

test('never sends a roll as someone else', async () => {
  const { log, calls, timers, who } = setup([new Error('offline')]);
  await log.send(roll('r1'));
  who.uid = 'bo';
  await timers[0][0]();
  assert.equal(calls.length, 1);
  who.uid = null;
  await log.send(roll('r2'));
  assert.equal(calls.length, 1);
});

test('only the DM says who sees a roll, so players can use an older database', async () => {
  const { log, calls } = setup();
  await log.send(roll('r1'));
  await log.send({ ...roll('r2'), everyone: false });
  await log.send({ ...roll('r3'), everyone: true });
  assert.deepEqual(calls.map((c) => ['p_public' in c[3], c[3].p_public]), [[false, undefined], [true, false], [true, true]]);
});

test('sends what the roll is for, and does without where the database cannot keep it', async () => {
  const { log, calls } = setup();
  await log.send({ ...roll('r1'), action: 'Swing from the chandelier' });
  await log.send({ ...roll('r2'), action: undefined });
  assert.deepEqual(calls.map((c) => ['p_action' in c[3], c[3].p_action]), [[true, 'Swing from the chandelier'], [false, undefined]]);
  const old = setup([{ code: 'PGRST202' }, null, { code: 'PGRST202' }, { code: 'PGRST202' }]);
  await old.log.send({ ...roll('r1'), action: 'Dodge' });
  assert.deepEqual([old.log.state(), old.calls.map((c) => c[3].p_action), old.calls[1][2]], ['sent', ['Dodge', undefined], [[10, 4]]]);
  await old.log.send({ ...roll('r2'), action: 'Dodge' });
  assert.deepEqual([old.log.state(), old.calls.length], ['missing', 4]);
});
