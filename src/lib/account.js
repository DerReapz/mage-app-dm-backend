// An inbox is proved by Supabase, never by a client-side syntax check.
// Keep the same address (including +tags) through the whole challenge.
export function accountEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Enter a valid email address you can access.');
  }
  return email;
}

export async function requireConfirmation(settings) {
  const state = await settings();
  if (state?.external?.email !== true || state.mailer_autoconfirm !== false) {
    throw new Error('Email verification is unavailable. Ask the organiser to enable Confirm email in Supabase. Existing accounts can still sign in.');
  }
}

function checkPassword(password, repeat) {
  if (password.length < 8) throw new Error('Use at least 8 characters for your password.');
  if (password !== repeat) throw new Error('The passwords do not match.');
}

export async function register(auth, settings, { email, password, repeat, handle }) {
  email = accountEmail(email);
  checkPassword(password, repeat);
  await requireConfirmation(settings);
  const { data, error } = await auth.signUp({
    email, password, options: { data: { handle: handle.trim().slice(0, 60) } },
  });
  if (error) throw error;
  if (data?.session) {
    await auth.signOut({ scope: 'local' });
    throw new Error('Unexpected automatic sign-in. Ask the organiser to check email verification.');
  }
  return email;
}

export async function sendCode(auth, address, purpose) {
  const email = accountEmail(address);
  const { error } = purpose === 'signup'
    ? await auth.resend({ type: 'signup', email })
    : await auth.resetPasswordForEmail(email);
  // Do not disclose the existence of a registered account.
  if (error && error.code !== 'user_not_found') {
    throw new Error(error.status === 429 ? 'Please wait before requesting another email.'
      : 'Email could not be sent. Check your connection or contact the organiser.');
  }
  return email;
}

// Use a separate, non-persisted Auth client. A recovery token must never
// start a vault pull, join a campaign or replace the normal app session.
export async function finishCode(auth, { purpose, email, code, password, repeat }) {
  if (!['signup', 'recovery'].includes(purpose)) throw new Error('Unknown email request.');
  email = accountEmail(email);
  if (purpose === 'recovery') checkPassword(password, repeat);
  const token = code.trim();
  if (!/^\d{6,10}$/.test(token)) throw new Error('Enter the numeric code from the email.');
  const { data, error } = await auth.verifyOtp({ type: purpose, email, token });
  if (error || !data?.session) throw new Error('Invalid or expired code. Request a new email and try again.');
  try {
    const user = data.session.user;
    if (!user?.id || !user.email_confirmed_at || user.email?.toLowerCase() !== email) {
      throw new Error('This code could not verify the requested email address.');
    }
    if (purpose === 'recovery') {
      const result = await auth.updateUser({ password });
      if (result.error) throw result.error;
      if (result.data?.user?.id !== user.id) throw new Error('Password change could not be confirmed.');
    }
  } finally {
    await auth.signOut({ scope: 'local' }).catch(() => {});
  }
}
