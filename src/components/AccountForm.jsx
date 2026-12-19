import { useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase, ensureProfile, challengeAuth, emailSettings } from '../lib/supabase.js';
import { accountEmail, finishCode, register, sendCode, requireConfirmation } from '../lib/account.js';

function useStyles() {
  const G = useTheme();
  const base = { width: '100%', borderRadius: 3, padding: '10px 12px', boxSizing: 'border-box', fontSize: 15 };
  return {
    input: { ...base, color: G.text, background: G.surface, border: '1px solid ' + G.border, margin: '4px 0 10px' },
    action: { ...base, background: 'transparent', color: G.gold, border: '1px solid ' + G.gold, cursor: 'pointer', fontFamily: 'Cinzel,serif', fontSize: 12 },
    link: { ...base, background: 'transparent', color: G.gold, border: 0, cursor: 'pointer', fontSize: 14 },
    copy: { fontSize: 14, color: G.textDim, lineHeight: 1.45, margin: '8px 0', overflowWrap: 'anywhere' },
    error: { color: G.red, fontSize: 14, marginBottom: 10 },
  };
}

export default function AccountForm({ onSignedIn }) {
  const styles = useStyles();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [code, setCode] = useState('');
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const reset = mode === 'reset';
  const verifying = mode === 'confirm' || reset;
  const creating = mode === 'signup';
  const signingIn = mode === 'signin';
  const purpose = mode === 'confirm' ? 'signup' : 'recovery';
  const label = { signin: 'SIGN IN', signup: 'CREATE ACCOUNT', recover: 'SEND RESET CODE',
    confirm: 'CONFIRM EMAIL', reset: 'RESET PASSWORD' }[mode];

  function go(next, message = '') {
    setMode(next);
    setCode(''); setPassword(''); setRepeat(''); setHandle('');
    setError(''); setNotice(message);
  }

  async function run(task) {
    if (busy) return;
    setError(''); setNotice(''); setBusy(true);
    try { await task(); }
    catch (e) { setError(e.message || 'Please try again.'); }
    finally { setBusy(false); }
  }

  function request(kind) {
    return run(async () => {
      const address = await sendCode(challengeAuth(), email, kind);
      setEmail(address);
      go(kind === 'signup' ? 'confirm' : 'reset',
        'If this address is eligible, check your inbox and spam folder for a code.');
    });
  }

  function submit(event) {
    event.preventDefault();
    if (mode === 'recover') return request('recovery');
    return run(async () => {
      const address = accountEmail(email);
      setEmail(address);
      if (creating) {
        await register(challengeAuth(), emailSettings, { email: address, password, repeat, handle });
        go('confirm', 'Confirm your email before signing in. If you already have an account, use Forgot password.');
      } else if (verifying) {
        await finishCode(challengeAuth(), { purpose, email: address, code, password, repeat });
        go('signin', reset ? 'Password updated. Sign in with your new password.' : 'Email confirmed. Sign in to continue.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: address, password });
        if (error) throw error;
        await ensureProfile();
        await onSignedIn();
      }
    });
  }

  const link = (text, action) => <button type="button" style={styles.link} disabled={busy} onClick={action}>{text}</button>;
  return (
    <form onSubmit={submit} style={styles.copy}>
      {creating && <p style={styles.copy}>Use a real inbox you can access. This same address is used for sign-in and password recovery in both Mage apps.</p>}
      {mode === 'recover' && <p style={styles.copy}>Enter the email on your existing Mage account. You can enter the reset code on this device.</p>}
      {verifying ? <p style={styles.copy}>Email sent to <strong>{email}</strong> if eligible. {reset ? 'Use the reset code to choose a new password.' : 'Enter the confirmation code or follow the confirmation link, then sign in.'}</p> :
        <label>Email<input style={styles.input} type="email" name="email" value={email} disabled={busy} required
          autoCapitalize="none" autoComplete="email" onChange={e => setEmail(e.target.value)} /></label>}
      {verifying && <label>Email code<input style={styles.input} inputMode="numeric" autoComplete="one-time-code" required
        disabled={busy} value={code} onChange={e => setCode(e.target.value)} /></label>}
      {(signingIn || creating || reset) && <label>{signingIn ? 'Password' : 'New password (8+ characters)'}
        <input style={styles.input} type="password" required value={password} disabled={busy}
          autoComplete={signingIn ? 'current-password' : 'new-password'} onChange={e => setPassword(e.target.value)} /></label>}
      {(creating || reset) && <label>Confirm password<input type="password" autoComplete="new-password"
        style={styles.input} required disabled={busy} value={repeat} onChange={e => setRepeat(e.target.value)} /></label>}
      {creating && <label>Display handle (optional)<input style={styles.input} maxLength={60}
        value={handle} disabled={busy} onChange={e => setHandle(e.target.value)} /></label>}
      {notice && <p role="status" style={styles.copy}>{notice}</p>}
      {error && <p role="alert" style={styles.error}>{error}</p>}
      <button type="submit" style={styles.action} disabled={busy}>{busy ? 'Please wait…' : label}</button>
      {signingIn && link('Forgot password?', () => go('recover'))}
      {signingIn && link('Create account', () => go('signup'))}
      {signingIn && link('Resend confirmation email', () => request('signup'))}
      {verifying && link('Resend code', () => request(purpose))}
      {verifying && link('Use a different email', () => go(reset ? 'recover' : 'signin'))}
      {!signingIn && link('Back to sign in', () => go('signin'))}
    </form>
  );
}

// Keep the existing Auth user ID and all foreign keys. Supabase controls
// verification of the current and replacement addresses.
export function RecoveryAddress({ user }) {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function change(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const next = accountEmail(email);
      if (next === user.email?.toLowerCase()) throw new Error('Enter a different email address.');
      await requireConfirmation(emailSettings);
      const { data, error } = await supabase.auth.getUser();
      if (error || data?.user?.id !== user.id) throw new Error('Please sign in again.');
      const result = await supabase.auth.updateUser({ email: next });
      if (result.error) throw result.error;
      setEmail('');
      setMessage('Check both inboxes for confirmation links. After confirming the change, sign in with the new email.');
    } catch (err) { setMessage(err.message); }
    finally { setBusy(false); }
  }
  return <details style={styles.copy}>
    <summary style={{ cursor: 'pointer' }}>Change sign-in and recovery email</summary>
    <p style={styles.copy}>Recovery currently uses {user.email}. Changing it affects both apps. Keep access to both inboxes until you confirm the change.</p>
    <form onSubmit={change}>
      <label>New email<input type="email" style={styles.input} autoComplete="email" disabled={busy} required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <button style={styles.action} disabled={busy}>Send confirmation</button>
    </form>
    {message && <p role="status" style={styles.copy}>{message}</p>}
  </details>;
}
