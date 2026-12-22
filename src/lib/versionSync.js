// After a mass rollback every phone must install the same version. An open app
// gets a few minutes to finish; an app being opened stops at once. A phone that
// is offline keeps working until it can check again.
// Keep this file identical in the player and DM apps.
export const GRACE = 5 * 60 * 1000;
const EVERY = 10 * 60 * 1000;
const KEY = 'mage_sync_required';

export function createVersionSync({ apk, storage, onState, now = Date.now, wait = setTimeout, stopWaiting = clearTimeout }) {
  let state = { step: 'open' };
  let last = 0, running = false, timer = null, stopped = false;
  const set = (next) => { if (!stopped) onState(state = next); };
  const known = () => { try { return storage.getItem(KEY) === '1'; } catch { return false; } };
  const remember = (on) => { try { on ? storage.setItem(KEY, '1') : storage.removeItem(KEY); } catch { /* checked again next time */ } };

  async function check() {
    if (!apk || running || stopped) return;
    running = true;
    last = now();
    try {
      const { required, name } = await apk.check() || {};
      remember(!!required);
      if (!required) { stopWaiting(timer); set({ step: 'open' }); }
      else if (state.step === 'starting') set({ step: 'locked', name });
      else if (state.step === 'open') {
        set({ step: 'soon', name, at: now() + GRACE });
        timer = wait(lock, GRACE);
      }
    } catch { if (state.step === 'starting') set({ step: 'open' }); }
    finally { running = false; }
  }
  function lock() {
    stopWaiting(timer);
    if (state.step === 'soon') set({ step: 'locked', name: state.name, live: true });
  }
  // Hold the app closed while checking only if it was already told to update.
  if (apk && known()) state = { step: 'starting' };
  return {
    state: () => state,
    check, lock,
    // Timers pause while the phone sleeps, so also compare the clock.
    wake() {
      if (state.step === 'soon' && now() >= state.at) lock();
      else if (now() - last >= 60000) check();
    },
    tick() { if (now() - last >= EVERY) check(); },
    stop() { stopped = true; stopWaiting(timer); },
  };
}
