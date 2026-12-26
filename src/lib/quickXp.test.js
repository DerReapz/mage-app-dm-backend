import test from 'node:test';
import assert from 'node:assert/strict';
import { deliver, unconfirmed, xpAward, xpBalance } from './quickXp.js';

const session = { id: 's', dm_id: 'dm' };
const disk = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const award = () => xpAward(session, [{ id: 'c1', source_char_id: 'aria' }, { id: 'c2', source_char_id: 'bran' }], 3, '  ');

test('a group award names every character and always has a reason', () => {
  const { p_targets, p_quantity, p_note } = award().args;
  assert.deepEqual([p_targets, p_quantity, p_note], [{ c1: 'aria', c2: 'bran' }, 3, 'Session award']);
});

test('an award with a lost answer can be repeated as the same request', async () => {
  const storage = disk(), sent = [], first = award();
  let reply = () => { throw new Error('Failed to fetch'); };
  const client = { rpc: async (name, args) => { sent.push(args.p_request); return reply(); } };
  assert.equal((await deliver(client, session, first, storage)).retry, true);
  assert.deepEqual(unconfirmed(session, storage), first);
  reply = () => ({ data: 2, error: null });
  assert.deepEqual(await deliver(client, session, unconfirmed(session, storage), storage), { error: null, retry: false });
  assert.equal(sent[0], sent[1]);
  assert.equal(unconfirmed(session, storage), null);
});

test('an award the database refuses is not kept', async () => {
  const storage = disk();
  const { error, retry } = await deliver({ rpc: async () => ({ error: { code: 'P0001', message: 'Sync first' } }) }, session, award(), storage);
  assert.deepEqual([error.message, retry, unconfirmed(session, storage)], ['Sync first', false, null]);
});

test('the balance is the sum of the history', () => {
  assert.equal(xpBalance({ xpLog: [{ change: 5 }, { change: -2 }] }), 3);
  assert.equal(xpBalance({}), 0);
});
