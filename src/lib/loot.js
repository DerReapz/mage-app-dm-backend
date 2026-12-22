// Rules and live updates for the shared loot window. The database enforces the
// same rules in migration 018. Keep this file identical in the player and DM apps.
const COLOURS = ['#e0b341', '#5bb0e6', '#e0787d', '#6cc58b', '#b58be8', '#e8925a', '#5cc9c0', '#d98bc1'];

// Players arrive in no promised order, so sort before choosing colours.
export function colourOf(players, id) {
  const place = players.map(p => p.id).sort().indexOf(id);
  return COLOURS[Math.max(place, 0) % COLOURS.length];
}

const player = (offer, id) => offer.players.find(p => p.id === id);

// Who gets the item when `me` taps it: me, nobody (null), or undefined when
// the tap does nothing because someone here holds it.
export function tapTarget(offer, item, me) {
  if (!item.holder) return me;
  if (item.holder === me || !player(offer, item.holder)?.active) return null;
  return undefined;
}

export const answerable = offer => offer.status === 'open' && offer.items.every(i => i.holder);

export const awaiting = offer => offer.players.filter(p => p.answer === false || (p.active && p.answer !== true));

export function rewardLabel(r) {
  if (r.kind === 'xp') return r.quantity + ' XP';
  return r.quantity > 1 ? r.quantity + ' × ' + r.item : r.item;
}

// Talisman columns, as named on the 2nd Edition sheet.
export const TALISMAN = ['Level', 'Arete', 'Quintessence', 'Appearance'];
export function rewardFields(r) {
  if (r.kind !== 'talisman') return '';
  return TALISMAN.filter(k => r.details?.[k]?.trim())
    .map(k => k === 'Appearance' ? k + ': ' + r.details[k] : k + ' ' + r.details[k]).join(' · ');
}

export const lootMissing = error => ['42P01', '42703', 'PGRST202', 'PGRST205'].includes(error?.code);
export function lootError(error) {
  if (lootMissing(error)) return 'The reward library needs database update 018.';
  return error.code ? error.message : 'No connection. Check it and try again.';
}

// Calls `load` when an offer changes, when the app returns to the screen, and
// on a timer in case the live connection drops. `load` resolves to the wait in
// milliseconds before the next check.
export function watchLoot(client, name, filter, load) {
  let timer, stopped = false, running = false, again = false;
  async function run() {
    if (stopped || document.hidden) return;
    if (running) { again = true; return; }
    running = true;
    clearTimeout(timer);
    let wait = 15000;
    try { wait = await load(); } catch { /* try again on the timer */ }
    running = false;
    if (stopped) return;
    if (again) { again = false; run(); } else timer = setTimeout(run, wait);
  }
  // Two copies of a screen may briefly coexist, and a channel name can only be used once.
  const channel = client.channel(name + '-' + crypto.randomUUID())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'loot_offers', ...filter }, run)
    .subscribe(status => { if (status === 'SUBSCRIBED') run(); });
  run();
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', run);
  return {
    refresh: run,
    stop() {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
      client.removeChannel(channel);
    },
  };
}
