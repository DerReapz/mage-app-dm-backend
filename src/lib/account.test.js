import test from 'node:test';
import assert from 'node:assert/strict';
import { accountEmail, register, sendCode, finishCode } from './account.js';

const email = 'ada+mage@example.test';
const user = { id: 'original-account', email, email_confirmed_at: '2026-01-01' };
const input = { email: ' ADA+Mage@example.test ', code: '01234567', purpose: 'recovery',
  password: 'test input', repeat: 'test input', handle: ' Ada ' };
const settings = async () => ({ external: { email: true }, mailer_autoconfirm: false });

test('login and recovery keep the full normalized address and reject malformed inputs', () => {
  assert.equal(accountEmail(input.email), email);
  for (const invalid of ['', 'a', 'a@', 'a@b', '@sample.org', 'x y@example.org', 'x@y@z.org']) {
    assert.throws(() => accountEmail(invalid), /valid email/);
  }
});

test('signup requires server confirmation and never accepts an instant session', async () => {
  let calls = 0, loggedOut = false;
  const auth = { signUp: async args => {
    calls++;
    assert.equal(args.email, email);
    assert.deepEqual(args.options.data, { handle: 'Ada' });
    return { data: { session: calls === 1 ? null : {} } };
  }, signOut: async () => { loggedOut = true; } };
  for (const value of [true, undefined]) {
    await assert.rejects(register(auth, async () => ({ external: { email: true }, mailer_autoconfirm: value }), input), /Confirm email/);
  }
  assert.equal(calls, 0);
  assert.equal(await register(auth, settings, input), email);
  await assert.rejects(register(auth, settings, input), /automatic/);
  assert.ok(loggedOut);
});

test('forgot password requests recovery only, even for an unknown account', async () => {
  const auth = { resetPasswordForEmail: async to => {
    assert.equal(to, email);
    return { error: { code: 'user_not_found' } };
  } };
  assert.equal(await sendCode(auth, input.email, 'recovery'), email);
  await assert.rejects(sendCode({ resetPasswordForEmail: async () => ({ error: { status: 429 } }) }, email, 'recovery'), /wait/);
});

test('recovery rejects mismatched passwords before consuming a code', async () => {
  await assert.rejects(finishCode({}, { ...input, repeat: 'different' }), /match/);
  await assert.rejects(finishCode({}, { ...input, code: 'abc' }), /numeric/);
});

test('expired, wrong-account and unverified challenges cannot update passwords', async () => {
  for (const result of [{ error: { code: 'otp_expired' } }, ...[{ ...user, email: 'other@example.test' },
    { ...user, email_confirmed_at: null }].map(u => ({ data: { session: { user: u } } }))]) {
    let changed = false;
    const auth = { verifyOtp: async () => result, updateUser: async () => { changed = true; }, signOut: async () => {} };
    await assert.rejects(finishCode(auth, input), /expired|verify/);
    assert.equal(changed, false);
  }
});

test('recovery changes only the password on the verified account and releases its temporary session', async () => {
  const calls = [];
  const auth = {
    verifyOtp: async args => { calls.push(args); return { data: { session: { user } } }; },
    updateUser: async args => { calls.push(args); return { data: { user } }; },
    signOut: async args => { calls.push(args); },
  };
  await finishCode(auth, input);
  assert.deepEqual(calls, [{ type: 'recovery', email, token: input.code }, { password: input.password }, { scope: 'local' }]);
  calls.length = 0;
  await finishCode(auth, { ...input, purpose: 'signup' });
  assert.deepEqual(calls, [{ type: 'signup', email, token: input.code }, { scope: 'local' }]);
  auth.updateUser = async () => ({ error: new Error('rejected password') });
  calls.length = 0;
  await assert.rejects(finishCode(auth, input), /rejected/);
  assert.deepEqual(calls.at(-1), { scope: 'local' });
});
