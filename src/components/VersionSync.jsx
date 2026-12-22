import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { nativeApk } from '../lib/appUpdates.js';
import { createVersionSync } from '../lib/versionSync.js';

// Wraps the whole app, so nothing syncs while it is locked.
// `backup` saves the characters outside the app; the DM app has none to save.
// Keep this file identical in the player and DM apps.
export default function VersionSync({ children, backup, keep, apk = nativeApk }) {
  const t = useTheme();
  const sync = useRef(null);
  const [state, setState] = useState(() => createVersionSync({ apk, storage: localStorage }).state());
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const s = sync.current = createVersionSync({ apk, storage: localStorage, onState: setState });
    const wake = () => { if (!document.hidden) s.wake(); };
    s.check();
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    const timer = setInterval(() => s.tick(), 60000);
    return () => {
      s.stop();
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      clearInterval(timer);
    };
  }, [apk]);

  // Open screens save on this event or within half a second of the last change.
  // Reloading then stops every background sync, and the app starts locked.
  useEffect(() => {
    if (!state.live) return undefined;
    document.activeElement?.blur();
    window.dispatchEvent(new Event('mage-save'));
    const timer = setTimeout(() => window.location.reload(), 1500);
    return () => clearTimeout(timer);
  }, [state.live]);

  const run = async (text, done, action) => {
    setBusy(true);
    setMessage(text);
    try { setMessage(await action() || done); }
    catch (e) { setMessage(e.message || 'That did not work. Try again.'); }
    finally { setBusy(false); }
  };
  const update = () => run('Downloading and checking…', 'Tap Install when Android asks. If you closed it, tap Update now again.',
    async () => { await keep?.().catch(() => {}); await apk.install({ previous: false }); });

  const button = { color: t.gold, background: t.card, border: `1px solid ${t.border}`, borderRadius: 7,
    minHeight: 44, padding: '8px 14px', fontSize: 15, cursor: 'pointer' };
  const main = { ...button, color: t.bg, background: t.gold, fontWeight: 600 };
  const locked = state.step === 'locked';
  return <>
    {(state.step === 'open' || state.step === 'soon' || state.live) && children}
    {state.step === 'soon' && !hidden && <aside role="alert" style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9000,
      background: t.surface, color: t.text, borderBottom: `1px solid ${t.gold}`, padding: '10px 16px',
      paddingTop: 'calc(10px + env(safe-area-inset-top))', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      <span style={{ flex: '1 1 200px', font: '14px/1.45 system-ui' }}>
        <strong style={{ color: t.gold }}>Version sync required.</strong> Save your work. Mage locks at{' '}
        {new Date(state.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</span>
      <button style={main} onClick={() => sync.current.lock()}>Sync now</button>
      <button style={button} onClick={() => setHidden(true)}>Hide</button>
    </aside>}
    {(locked || state.step === 'starting') && <main style={{ position: 'fixed', inset: 0, zIndex: 10001, overflowY: 'auto',
      background: t.bg, color: t.text, padding: 24, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
      {!locked ? <p role="status">Checking your version…</p> : state.live ? <p role="status">Saving your work…</p> :
        <div style={{ maxWidth: 420, font: '16px/1.5 system-ui' }}>
          <h1 style={{ font: '22px Cinzel,serif', color: t.gold, marginBottom: 12 }}>Version sync required</h1>
          <p style={{ marginBottom: 12 }}>Everyone is moving to Mage {state.name}, so players and DMs match.
            Update to carry on.</p>
          <p style={{ marginBottom: 20 }}>Everything on this phone is kept. Do not uninstall the app.</p>
          <div style={{ display: 'grid', gap: 10 }}>
            <button style={main} disabled={busy} onClick={update}>Update now</button>
            {backup && <button style={button} disabled={busy}
              onClick={() => run('Preparing backup…', 'Backup finished.', backup)}>Back up my characters</button>}
          </div>
          <p role="status" style={{ marginTop: 16, minHeight: 24 }}>{message}</p>
        </div>}
    </main>}
  </>;
}
