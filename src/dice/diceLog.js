// Sends rolls to the DM's Dice Log. Keep this file identical in the player and DM apps. A roll that cannot be sent waits for as long as
// the app is open. `call` is supabase.rpc, and `account` the person signed in.
export function createDiceLog(call, account, { later = setTimeout, cancel = clearTimeout } = {}) {
  const waiting = new Map(); // chronicle + roll -> its newest version
  const listeners = new Set();
  let state = 'sent', busy = false, timer = null, pause = 0;
  const become = (next) => {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  };

  async function flush() {
    if (busy) return;
    busy = true;
    cancel(timer);
    let failed = false;
    while (waiting.size && !failed) {
      const [key, roll] = waiting.entries().next().value;
      // Someone else signed in. These rolls are not theirs.
      if (roll.account !== account()) { waiting.delete(key); continue; }
      let error;
      try { ({ error } = await call('log_roll', roll.args)); } catch (e) { error = e; }
      if (!error) {
        // A re-roll may have come while this was on its way.
        if (waiting.get(key) === roll) waiting.delete(key);
        pause = 0;
        become('sent');
      } else if (error.code === 'PGRST202' && 'p_action' in roll.args) { // Before database update 039, without the name.
        if (waiting.get(key) === roll) {
          const { p_action, ...args } = roll.args;
          waiting.set(key, { ...roll, args });
        }
      } else if (error.code === 'PGRST202') { // The database update is not in place yet.
        waiting.clear();
        become('missing');
      } else if (/^(P0001|2[23]...)$/.test(error.code || '')) {
        waiting.delete(key);
        become('refused');
      } else failed = true;
    }
    busy = false;
    if (failed) {
      become('waiting');
      pause = Math.min(60000, pause * 2 || 3000);
      timer = later(flush, pause);
    }
  }

  return {
    state: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    flush,
    // chronicles: [{ id, roll }], with an ID of the roll for each chronicle.
    // everyone: only from the DM, who chooses whether the players see the roll.
    // action: what the roll is for, when a sheet or a fight filled it in.
    send({ chronicles, difficulty, dice, paradox, everyone, action }) {
      const who = account();
      if (!who) return undefined;
      for (const { id, roll } of chronicles) {
        waiting.set(roll, { account: who, args: { p_id: roll, p_session: id, p_difficulty: difficulty, p_dice: dice, p_paradox: paradox,
          ...(everyone === undefined ? {} : { p_public: everyone }), ...(action ? { p_action: action } : {}) } });
      }
      return flush();
    },
  };
}
