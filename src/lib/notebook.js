// All notes of one person: the tree of folders and titles, and the notes in it. Changes are kept
// on this device at once and go to the account when there is a connection. Every five minutes
// both sides are brought together again.
// Keep this file identical in the player and DM apps.
import { asking, createNote } from './note.js';
import { lootMissing } from './loot.js';

export const EVERY = 5 * 60 * 1000;
const FIELDS = ['subject', 'kind', 'title', 'parent', 'position', 'removed'];
const PART = 20; // texts at a time, because each can be long

// `of` says whose notes these are and where they are kept: `own`, the columns that say so in the
// tables `notes` and `tree`, and on this device `book` for the tree and `draft` in front of
// each note's subject for unsent text.
// `copies` keeps every text on this device, to be read without a connection, and who else can
// read it (see playerNotes.js). Without it, notes are private and are read when they are opened.
export function createNotebook(client, of, notify, { storage = localStorage, every = EVERY, pause = 800, retry = 15000, note: noteOptions, copies = null, mine = () => true } = {}) {
  const kept = (() => { try { return JSON.parse(storage.getItem(of.book)); } catch { return null; } })() || {};
  const rows = kept.rows || {}; // by subject
  const pending = kept.pending || {}; // not online yet: subject -> 'new' if made on this device, or 'changed'
  const place = kept.place || { open: [], current: '' }; // only for this device
  const notes = new Map(), versions = {}, ask = asking(mine);
  let newer = new Set(); // notes saved or shared here since the list was asked for, so its answer about them is old
  let written = [], error = null, missing = false, syncedAt = null, busy = null, once = false, stopped = false, shown = null, timer;
  const report = () => { if (!stopped) notify(); };
  const keep = () => { try { storage.setItem(of.book, JSON.stringify({ rows, pending, place })); } catch { /* No room. Saving online still goes on. */ } };
  const later = (ms) => { clearTimeout(timer); if (!stopped) timer = setTimeout(sync, ms); };
  const soon = () => { if (!busy) later(pause); };

  function copy(subject, values) {
    newer.add(subject);
    copies.save([{ content: copies.complete ? '' : null, revision: 0, ...copies.rows.get(subject), ...values, subject }]);
  }
  // What this device knows to be online, for writing without having to wait.
  function known(subject) {
    const row = copies?.rows.get(subject);
    if (row) return row.content === null ? undefined : { content: row.content, revision: row.revision };
    return pending[subject] === 'new' || copies?.complete ? { content: '', revision: 0 } : undefined;
  }
  function note(subject) {
    if (!notes.has(subject)) notes.set(subject, createNote(client, { own: of.own, table: of.notes, subject, key: of.draft + subject }, report, {
      storage, ...noteOptions, mine, known: known(subject), start: () => !!copies && !copies.rows.has(subject),
      seen: copies ? ({ content, revision }, made) => {
        // Who can read a note that another device has made is in the next list.
        const first = !copies.rows.has(subject);
        copy(subject, { content, revision, ...first && { shared_with: made ? null : undefined } });
        if (first && !made) soon();
      } : undefined,
    }));
    return notes.get(subject);
  }

  async function push() {
    const sent = Object.keys(pending).map((subject) => [subject, versions[subject]]);
    if (!sent.length) return;
    await ask(client.from(of.tree).upsert(sent.map(([subject]) => ({ ...of.own, ...rows[subject] })), { onConflict: [...Object.keys(of.own), 'subject'].join(',') }));
    // What changed again meanwhile goes with the next round.
    for (const [subject, version] of sent) { if (versions[subject] === version) delete pending[subject]; else pending[subject] = 'changed'; }
  }

  // The server sends at most 1,000 rows at a time.
  async function all(table, columns) {
    const found = [];
    for (;;) {
      let query = client.from(table).select(`id,${columns}`).match(of.own).order('id').limit(1000);
      if (found.length) query = query.gt('id', found.at(-1).id);
      const data = await ask(query);
      found.push(...data);
      if (data.length < 1000) return found;
    }
  }

  async function pull() {
    const found = await all(of.tree, FIELDS.join(','));
    for (const subject of Object.keys(rows)) if (!(subject in pending)) delete rows[subject];
    for (const row of found) if (!(row.subject in pending)) rows[row.subject] = Object.fromEntries(FIELDS.map((f) => [f, row[f]]));
  }

  // Which notes have been written, and with copies who can read them and the texts that changed.
  async function list() {
    newer = new Set();
    const online = await all(of.notes, copies ? 'subject,revision,shared_with' : 'subject');
    written = online.map((r) => r.subject);
    if (!copies) return;
    const here = copies.rows, there = new Set(written), current = (r) => !newer.has(r.subject);
    copies.drop([...here.keys()].filter((subject) => !there.has(subject) && !newer.has(subject)));
    copies.save(online.filter((r) => current(r) && here.get(r.subject)?.shared_with !== r.shared_with)
      .map(({ subject, shared_with }) => ({ content: null, revision: 0, ...here.get(subject), subject, shared_with })));
    copies.finish();
    const behind = online.filter((r) => current(r) && here.get(r.subject)?.revision !== r.revision).map((r) => r.id);
    while (behind.length) {
      const texts = await ask(client.from(of.notes).select('subject,content,revision').match(of.own).in('id', behind.splice(0, PART)));
      copies.save(texts.filter(current).map((r) => ({ ...here.get(r.subject), ...r })));
    }
  }

  function sync() {
    // What the running one has asked for may have changed since, so another one follows it.
    if (busy) { once = true; return busy; }
    clearTimeout(timer);
    busy = (async () => {
      let failed = null;
      try { await push(); await pull(); missing = false; } catch (e) { missing = lootMissing(e); if (!missing) failed = e; }
      if (!failed) try { await list(); } catch (e) { if (!lootMissing(e)) failed = e; }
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
      const open = Object.keys(pending).length || copies && [...copies.rows.values()].some((r) => r.shared_with === undefined);
      later(once ? pause : error ? (lootMissing(error) ? every : retry) : open && !missing ? pause : every);
      once = false;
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
    soon();
    report();
  }

  // Text that was typed without a connection and not sent before the app was closed.
  for (const k of Array.from({ length: storage.length }, (_, i) => storage.key(i))) if (k?.startsWith(of.draft)) note(k.slice(of.draft.length));
  void sync();

  return {
    rows: () => Object.values(rows),
    // Every subject with a text, as far as this device knows.
    written: () => [...new Set([...written, ...(copies?.rows.keys() || []), ...[...notes.keys()].filter((subject) => !notes.get(subject).state().saved)])],
    change: (changes) => change(changes),
    create: (row) => change({ [row.subject]: row }, 'new'),
    sync,
    // The note on the screen. Others are let go once they are saved.
    show(subject) { shown = subject; return note(subject); },
    current: (subject) => (subject === shown ? notes.get(subject) : undefined),
    hide() { if (shown !== null) void notes.get(shown)?.flush(); shown = null; },
    // The chronicle whose DM can read a note, null for nobody, undefined while that is not known.
    shared(subject) {
      const row = copies?.rows.get(subject);
      return row ? row.shared_with : copies?.complete || pending[subject] === 'new' ? null : undefined;
    },
    // Only the server decides who can read a note, so a change shows once it has confirmed it.
    async share(subject, session) {
      try { await ask(client.rpc('share_note', { p_subject: subject, p_session: session })); }
      catch (e) {
        // Without an answer it may have been changed all the same.
        if (!e.code) { copy(subject, { shared_with: undefined }); soon(); report(); }
        throw e;
      }
      copy(subject, { shared_with: session });
      report();
    },
    place: () => place,
    setPlace(values) { Object.assign(place, values); keep(); report(); },
    state: () => ({ error, missing, syncing: !!busy, syncedAt, waiting: Object.keys(pending).length > 0 || [...notes.values()].some((n) => !n.state().saved) }),
    stop() { stopped = true; clearTimeout(timer); if (!busy && !missing && Object.keys(pending).length) void push().then(keep, () => {}); for (const n of notes.values()) n.stop(); },
  };
}
