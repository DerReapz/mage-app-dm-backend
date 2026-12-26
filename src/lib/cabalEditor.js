// The DM's changes to a player's Cabal chart, and to health and other tracks. They show at
// once, wait in cabal_edits or sheet_edits until the player's app takes them in, and come
// back as part of the shared sheet.
import { lootMissing } from './loot.js';
import { applyPatch, diffChart, isEmptyPatch, joinPatches } from '../cabal/cabal.js';
import { applyToValues, diffValues, isEmptyChange, joinChanges, readTracks } from '../tracks/tracks.js';

export const chartOf = sheet => applyPatch(sheet?.page4?.cabal, { members: {}, links: {} });
// How to read a sheet, and how to apply, compare and join changes to what was read.
const charts = { read: chartOf, apply: applyPatch, diff: diffChart, join: joinPatches, isEmpty: isEmptyPatch, none: { members: {}, links: {} } };
export const trackKind = edition => ({ read: sheet => readTracks(edition, sheet), apply: applyToValues, diff: diffValues,
  join: joinChanges, isEmpty: isEmptyChange, none: {} });

// store: { list(), add(patch) }, both resolving to { data, error } as Supabase does.
export function createCabalEditor(store, sheet, notify, { pause = 600, retry = 5000, poll = 15000, settle = 20000, kind = charts } = {}) {
  const { read, apply, diff, join, isEmpty, none } = kind;
  let shared = read(sheet), waiting = [], leaving = [], sending = null, unsent = none;
  let error = null, ready = false, stopped = false, tries = 0, sendTimer, pollTimer, turn = 0;
  const chart = () => [...leaving, ...waiting.map(e => e.patch), sending || none, unsent].reduce(apply, shared);
  const report = () => { if (!stopped) notify(); };
  const pending = () => !!sending || !isEmpty(unsent);

  // fresh: the shared sheet was read after these changes left the waiting list, so it holds them.
  async function load(fresh) {
    clearTimeout(pollTimer);
    const mine = ++turn;
    const { data, error: failed } = await store.list();
    if (mine !== turn || stopped) return;
    if (failed) { if (!ready) error = failed; }
    else {
      if (!ready) error = null;
      ready = true;
      const left = waiting.filter(e => !data.some(row => row.id === e.id)).map(e => e.patch);
      if (fresh) leaving = [];
      // Taken in by the player's app, whose sheet arrives in a moment.
      else if (left.length) {
        leaving = [...leaving, ...left];
        setTimeout(() => { leaving = leaving.filter(p => !left.includes(p)); report(); }, settle);
      }
      waiting = data;
    }
    report();
    if (waiting.length || !ready) pollTimer = setTimeout(load, poll);
  }

  async function send() {
    clearTimeout(sendTimer);
    if (sending || isEmpty(unsent)) return;
    sending = unsent;
    unsent = none;
    const patch = sending;
    let result;
    try { result = await store.add(patch); } catch (e) { result = { error: e }; }
    sending = null;
    if (result.error) {
      error = result.error;
      unsent = join(patch, unsent);
      // Leaving the chart gives a bad connection a few more minutes.
      if (!stopped || ++tries < 60) sendTimer = setTimeout(send, retry);
    } else {
      error = null;
      waiting = [...waiting, { id: result.data.id, patch }];
      clearTimeout(pollTimer);
      if (!stopped) pollTimer = setTimeout(load, poll);
      if (!isEmpty(unsent)) void send();
    }
    report();
  }

  void load();
  return {
    chart,
    state: () => ({ ready, error, pending: pending(), waiting: waiting.length > 0 }),
    // Returns false while changes cannot be kept.
    change(fn) {
      if (!ready) return false;
      const before = chart(), patch = diff(before, fn(before));
      if (isEmpty(patch)) return true;
      unsent = join(unsent, patch);
      clearTimeout(sendTimer);
      sendTimer = setTimeout(send, pause);
      report();
      return true;
    },
    // A newer copy of the player's sheet.
    receive(next) { shared = read(next); void load(true); report(); },
    flush: send,
    stop() { void send(); stopped = true; clearTimeout(pollTimer); },
  };
}

// Supabase returns at most a thousand rows at a time.
export async function readAll(query, size = 1000) {
  const rows = [];
  for (;;) {
    const { data, error } = await query().range(rows.length, rows.length + size - 1);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < size) return { data: rows, error: null };
  }
}

export const cabalStore = (client, character, table = 'cabal_edits') => ({
  list: () => readAll(() => client.from(table).select('id,patch')
    .eq('character_id', character.id).eq('source_id', character.source_char_id || '').order('id')),
  add: patch => client.from(table).insert({ session_id: character.session_id, character_id: character.id,
    player_id: character.player_id, source_id: character.source_char_id, patch }).select('id').single(),
});

export const cabalError = (error, missing = 'Changing charts needs database update 022. Until then you can only look.') => lootMissing(error) ? missing
  : error.code ? 'Not saved: ' + error.message : 'Not saved yet. No connection, trying again.';
