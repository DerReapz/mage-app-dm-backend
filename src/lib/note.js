// One note, which its owner writes on several devices. Typed text is kept on this device until
// it is online. If another device saved in between, both texts stay.
// Keep this file identical in the player and DM apps.
import { lootMissing } from './loot.js';

const SPLIT = '\n\n— Also written on another device —\n\n';
const NEW = { content: '', revision: 0 };
const both = (theirs, mine) => (mine.includes(theirs) ? mine : theirs.includes(mine) ? theirs : theirs + SPLIT + mine);

// Asks the server, unless another account is signed in by now: with its rights the notes would
// look as if they were gone.
export const asking = (mine) => async (query) => {
  const check = () => { if (!mine()) throw new Error('Another account is signed in.'); };
  check();
  const { data, error } = await query;
  check();
  if (error) throw error;
  return data;
};

// `own` are the columns in `table` that say whose note it is. Text that is not online yet is
// stored under `key`. A note can be written once it has been read, or at once if this device
// knows what is online: `known`, as { content, revision }, with revision 0 for nothing. With
// `start()` it can also be written when reading failed. `seen` is told every version that is
// online, and whether this device made the note.
export function createNote(client, { own, table, subject, key }, notify, { storage = localStorage, pause = 800, retry = 5000, known, start = () => false, mine = () => true, seen = () => {} } = {}) {
  let base = null; // the version online that the text goes on from. Its content is null if only the revision is known.
  let doubt; // text that was sent on top of it, without an answer yet
  let stored = null; // the unsent text on this device, as this note left it
  let text = '', error = null, loading = null, saving = null, stopped = false, timer;
  const dirty = () => !!base && text !== base.content;
  const typed = () => ({ text, revision: base.revision, sent: doubt });
  const report = () => { if (!stopped) notify(); };
  const draft = () => { try { stored = storage.getItem(key); return JSON.parse(stored); } catch { return null; } };
  const keep = () => {
    try {
      const found = storage.getItem(key);
      if (!dirty()) { if (found === stored) storage.removeItem(key); return; }
      // Once stopped, the note may have been opened again, and that one keeps the text.
      if (stopped) return;
      // Another tab has unsent text of this note too.
      if (found && found !== stored) text = both(JSON.parse(found).text, text);
      const now = JSON.stringify(typed());
      storage.setItem(key, now);
      stored = now;
    } catch { /* No room on this device. Saving online still goes on. */ }
  };
  const ask = asking(mine), rows = () => client.from(table);
  const read = async () => (await ask(rows().select('content,revision').match(own).eq('subject', subject).maybeSingle())) || NEW;
  // Not soon, if the database update is missing or the text is too long.
  const again = (next, failed) => { timer = setTimeout(next, lootMissing(failed) || failed.code === '23514' ? retry * 60 : retry); };

  // Goes on from `row` with what was written here on top of this version or an earlier one.
  function meet(row, written) {
    base = row;
    doubt = undefined;
    text = !written ? row.content : row.revision === written.revision || row.content === written.sent ? written.text : both(row.content, written.text);
  }
  // The same without having asked: the unsent text can be newer than what this device knows.
  function begin(row, unsent) {
    meet(row, unsent);
    if (!unsent) return;
    if (unsent.revision > row.revision) { base = { content: null, revision: unsent.revision }; text = unsent.text; }
    if (unsent.revision === base.revision) doubt = unsent.sent;
  }

  function load() {
    clearTimeout(timer);
    return loading ||= (async () => {
      const row = await read();
      // While the text is being saved, or when that has finished since, the answer to that is newer.
      if (stopped || saving) return;
      if (!base || row.revision >= base.revision) {
        meet(row, base ? dirty() && typed() : draft());
        if (row.revision) seen(row);
      }
      keep();
      if (dirty()) timer = setTimeout(save, pause);
    })().then(() => { error = null; }, (e) => {
      error = e;
      if (!base && start()) begin(NEW, draft());
      if (!stopped) again(load, e);
    }).then(() => { loading = null; report(); });
  }

  function save() {
    if (saving || !dirty()) return saving;
    clearTimeout(timer);
    const ahead = async () => { const row = await read(); meet(row, typed()); if (row.revision) seen(row); };
    saving = (async () => {
      // The last answer was lost. What was sent then may be online all the same.
      if (doubt !== undefined) await ahead();
      if (!dirty()) return;
      const sent = text, { revision } = base;
      doubt = sent;
      keep();
      const done = await ask(revision
        ? rows().update({ content: sent, revision: revision + 1 }).match(own).eq('subject', subject).eq('revision', revision).select('revision')
        : rows().insert({ ...own, subject, content: sent }).select('revision')).catch((e) => { if (e.code) doubt = undefined; if (e.code !== '23505') throw e; });
      // Without a row another device was first, or the note is gone.
      if (!done?.length) return void await ahead();
      base = { content: sent, revision: done[0].revision };
      doubt = undefined;
      seen(base, !revision);
    })().then(() => { error = null; }, (e) => { error = e; }).then(() => {
      saving = null;
      keep();
      if (dirty() && (!stopped || !error)) { if (error) again(save, error); else timer = setTimeout(save, pause); }
      report();
    });
    report();
    return saving;
  }

  if (known) begin(known, draft());
  void load();
  return {
    text: () => text,
    state: () => ({ ready: !!base, error, saved: !dirty(), saving: !!saving }),
    edit(next) { if (!base) return; text = next; keep(); clearTimeout(timer); timer = setTimeout(save, pause); report(); },
    // Another device may have written while this app was in the background.
    refresh() { if (base && !dirty() && !saving) void load(); },
    // Saves what is not online yet, or reads the note if that has failed.
    flush: () => (dirty() ? save() : error || !base ? load() : null),
    stop() { stopped = true; clearTimeout(timer); void save(); },
  };
}
