// The DM's own notes, one text for the chronicle and one for each character. Typed text is
// kept on this device until it is online. If another device saved in between, both stay.
// `fresh` is for a note just made on this device, which can be written before there is a connection.
import { lootMissing } from './loot.js';

export const noteKey = (userId, sessionId, subject = '') => `mage_dm_note:${userId}:${sessionId}:${subject}`;
const SPLIT = '\n\n— Also written on another device —\n\n';

export function createNote(client, { userId, sessionId, subject }, notify, { storage = localStorage, pause = 800, retry = 5000, fresh = false } = {}) {
  const key = noteKey(userId, sessionId, subject);
  let base = null; // the row this text started from: { content, revision }, revision 0 if there is none yet
  let text = '', error = null, saving = null, stopped = false, timer;
  const dirty = () => !!base && text !== base.content;
  const report = () => { if (!stopped) notify(); };
  const draft = () => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
  const keep = () => {
    try { if (dirty()) storage.setItem(key, JSON.stringify({ text, revision: base.revision })); else storage.removeItem(key); }
    catch { /* No room on this device. Saving online still goes on. */ }
  };
  const table = () => client.from('dm_notes');
  const read = async () => {
    const { data, error: failed } = await table().select('content,revision').eq('session_id', sessionId).eq('subject', subject).maybeSingle();
    if (failed) throw failed;
    return data || { content: '', revision: 0 };
  };
  // Another device saved. Its text comes first, then what was typed here, unless one holds the other.
  const meet = (row, mine) => {
    base = row;
    text = mine.includes(row.content) ? mine : row.content.includes(mine) ? row.content : row.content + SPLIT + mine;
  };

  async function load() {
    clearTimeout(timer);
    try {
      let row = await read();
      // A save that finished while this was being read is newer.
      if (base && row.revision < base.revision) row = base;
      const mine = base ? (dirty() ? { text, revision: base.revision } : null) : draft();
      if (!mine) { base = row; text = row.content; }
      else if (mine.revision === row.revision) { base = row; text = mine.text; }
      else meet(row, mine.text);
      error = null;
      keep();
      if (dirty()) timer = setTimeout(save, pause);
    } catch (e) {
      error = e;
      if (!stopped) timer = setTimeout(load, lootMissing(e) ? retry * 60 : retry);
    }
    report();
  }

  async function save() {
    clearTimeout(timer);
    if (saving || !dirty()) return saving;
    const sent = text, { revision } = base;
    saving = (async () => {
      const { data, error: failed } = revision
        ? await table().update({ content: sent, revision: revision + 1 }).eq('session_id', sessionId).eq('subject', subject).eq('revision', revision).select('revision')
        : await table().insert({ session_id: sessionId, subject, content: sent }).select('revision');
      if (failed && failed.code !== '23505') throw failed;
      if (data?.length) base = { content: sent, revision: data[0].revision };
      else {
        const row = await read();
        // Nothing to compare with if the chronicle is gone, or the answer to an earlier save was lost.
        if (row.content === sent) base = row; else meet(row, text);
      }
    })().then(() => { error = null; }, (e) => { error = e; });
    report();
    await saving;
    saving = null;
    keep();
    if (dirty() && (!stopped || !error)) timer = setTimeout(save, error ? retry : pause);
    report();
    return undefined;
  }

  if (fresh) { base = { content: '', revision: 0 }; text = draft()?.text ?? ''; }
  void load();
  return {
    text: () => text,
    state: () => ({ ready: !!base, error, saved: !dirty(), saving: !!saving }),
    edit(next) { text = next; keep(); clearTimeout(timer); timer = setTimeout(save, pause); report(); },
    // Another device may have written while this app was in the background.
    refresh() { if (base && !dirty() && !saving) void load(); },
    flush: save,
    stop() { stopped = true; void save(); },
  };
}
