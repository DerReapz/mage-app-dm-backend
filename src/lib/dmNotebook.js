// All of the DM's notes on one chronicle: the tree of folders and titles, and the notes in it.
// Changes are kept on this device at once and go to the DM's account when there is a
// connection. Every five minutes both sides are brought together again.
import { createNote, noteKey } from './dmNotes.js';
import { lootMissing } from './loot.js';

export const EVERY = 5 * 60 * 1000;
const FIELDS = ['subject', 'kind', 'title', 'parent', 'position', 'removed'];

export function createNotebook(client, { userId, sessionId }, notify, { storage = localStorage, every = EVERY, pause = 800, retry = 15000, note: noteOptions } = {}) {
  const key = `mage_dm_notebook:${userId}:${sessionId}`;
  const kept = (() => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } })() || {};
  const rows = kept.rows || {}; // by subject
  const pending = kept.pending || {}; // not online yet: subject -> 'new' if made on this device, or 'changed'
  const place = kept.place || { open: [], current: '' }; // only for this device
  const notes = new Map(), versions = {};
  let written = [], error = null, missing = false, syncedAt = null, busy = null, stopped = false, shown = null, timer;
  const report = () => { if (!stopped) notify(); };
  const keep = () => { try { storage.setItem(key, JSON.stringify({ rows, pending, place })); } catch { /* No room. Saving online still goes on. */ } };
  const later = (ms) => { clearTimeout(timer); if (!stopped) timer = setTimeout(sync, ms); };

  function note(subject) {
    if (!notes.has(subject)) notes.set(subject, createNote(client, { userId, sessionId, subject }, report, { storage, ...noteOptions, fresh: pending[subject] === 'new' }));
    return notes.get(subject);
  }

  async function push() {
    const sent = Object.keys(pending).map((subject) => [subject, versions[subject]]);
    if (!sent.length) return;
    const { error: failed } = await client.from('dm_note_tree')
      .upsert(sent.map(([subject]) => ({ session_id: sessionId, ...rows[subject] })), { onConflict: 'session_id,subject' });
    if (failed) throw failed;
    // What changed again meanwhile goes with the next round.
    for (const [subject, version] of sent) { if (versions[subject] === version) delete pending[subject]; else pending[subject] = 'changed'; }
  }

  // The server sends at most 1,000 rows at a time.
  async function all(table, columns) {
    const found = [];
    for (;;) {
      let query = client.from(table).select(`id,${columns}`).eq('session_id', sessionId).order('id').limit(1000);
      if (found.length) query = query.gt('id', found.at(-1).id);
      const { data, error: failed } = await query;
      if (failed) throw failed;
      found.push(...data);
      if (data.length < 1000) return found;
    }
  }

  async function pull() {
    const found = await all('dm_note_tree', FIELDS.join(','));
    for (const subject of Object.keys(rows)) if (!(subject in pending)) delete rows[subject];
    for (const row of found) if (!(row.subject in pending)) rows[row.subject] = Object.fromEntries(FIELDS.map((f) => [f, row[f]]));
  }

  function sync() {
    if (busy) return busy;
    clearTimeout(timer);
    busy = (async () => {
      let failed = null;
      try { await push(); await pull(); missing = false; } catch (e) { missing = lootMissing(e); if (!missing) failed = e; }
      try { written = (await all('dm_notes', 'subject')).map((r) => r.subject); } catch (e) { if (!lootMissing(e)) failed ||= e; }
      for (const [subject, n] of notes) {
        await n.flush();
        if (n.state().error) failed ||= n.state().error;
        else if (subject === shown) n.refresh();
        else if (n.state().ready && n.state().saved) { n.stop(); notes.delete(subject); }
      }
      error = failed;
      if (!failed) syncedAt = new Date();
      keep();
    })().finally(() => {
      busy = null;
      report();
      later(error ? (lootMissing(error) ? every : retry) : Object.keys(pending).length && !missing ? pause : every);
    });
    report();
    return busy;
  }

  function change(changes, how = 'changed') {
    for (const [subject, values] of Object.entries(changes)) {
      pending[subject] ||= how;
      rows[subject] = { title: '', parent: null, position: 0, removed: false, ...rows[subject], ...values, subject };
      versions[subject] = (versions[subject] || 0) + 1;
    }
    keep();
    if (!busy) later(pause);
    report();
  }

  // Text that was typed without a connection and not sent before the app was closed.
  const drafts = noteKey(userId, sessionId);
  for (const k of Array.from({ length: storage.length }, (_, i) => storage.key(i))) if (k?.startsWith(drafts)) note(k.slice(drafts.length));
  void sync();

  return {
    rows: () => Object.values(rows),
    written: () => written,
    change: (changes) => change(changes),
    create: (row) => change({ [row.subject]: row }, 'new'),
    sync,
    // The note on the screen. Others are let go once they are saved.
    show(subject) { shown = subject; return note(subject); },
    current: (subject) => (subject === shown ? notes.get(subject) : undefined),
    hide() { if (shown !== null) void notes.get(shown)?.flush(); shown = null; },
    place: () => place,
    setPlace(values) { Object.assign(place, values); keep(); report(); },
    state: () => ({ error, missing, syncing: !!busy, syncedAt, waiting: Object.keys(pending).length > 0 || [...notes.values()].some((n) => !n.state().saved) }),
    stop() { stopped = true; clearTimeout(timer); if (!busy && !missing && Object.keys(pending).length) void push().then(keep, () => {}); for (const n of notes.values()) n.stop(); },
  };
}
