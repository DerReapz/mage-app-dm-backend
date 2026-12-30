// What is written about the people on the charts of a chronicle: the DM's own words, in
// dm_people_notes (migration 038), and the players', on their sheets. The DM reads all of it
// and chooses what the players see.
import { useEffect, useMemo, useReducer } from 'react';
import { joinNotes, listNotes, nameKey } from '../cabal/notes.js';
import { readAll } from './cabalEditor.js';
import { lootMissing } from './loot.js';
import { supabase } from './supabase.js';

const itemOf = entry => (entry.kind === 'bio' ? '!bio:' + nameKey(entry.person) : '!event:' + entry.event);
const choiceKey = (character, source, item) => character + '/' + source + '/' + item;

// store: { load(), save(row), remove(id), choose(rows, on) }, resolving as Supabase does.
export function createPeopleNotes(store, notify, { poll = 15000, retry = 5000, makeId = () => crypto.randomUUID() } = {}) {
  let rows = new Map(), sheets = [], shown = new Set(), error = null, ready = false, stopped = false, timer, turn = 0;
  // What has not reached the server: rows by id (null for a deleted one), and choices.
  const waiting = new Map(), choices = new Map();
  let sending = false, again;
  const report = () => { if (!stopped) notify(); };

  async function load() {
    clearTimeout(timer);
    const mine = ++turn, result = await store.load();
    // An answer from before a change of ours would undo it on the screen.
    if (mine !== turn || stopped) return;
    if (result.error) error = result.error;
    else {
      if (!waiting.size && !choices.size) error = null;
      ready = true;
      rows = new Map(result.rows.map(r => [r.id, r]));
      for (const [id, row] of waiting) if (row) rows.set(id, row); else rows.delete(id);
      sheets = result.sheets;
      shown = new Set(result.shown.map(s => choiceKey(s.character_id, s.source_id, s.item)));
      for (const [key, { on }] of choices) if (on) shown.add(key); else shown.delete(key);
    }
    report();
    timer = setTimeout(load, poll);
  }
  async function send() {
    clearTimeout(again);
    if (sending) return;
    sending = true;
    let failed;
    while (!failed && (waiting.size || choices.size)) {
      turn++;
      if (waiting.size) {
        const [id, row] = waiting.entries().next().value;
        failed = (row ? await store.save(row) : await store.remove(id)).error;
        if (!failed && waiting.get(id) === row) waiting.delete(id);
      } else {
        const batch = [...choices], { on } = batch[0][1], same = batch.filter(([, c]) => c.on === on);
        failed = (await store.choose(same.map(([, c]) => c.row), on)).error;
        if (!failed) for (const [key, c] of same) if (choices.get(key) === c) choices.delete(key);
      }
    }
    sending = false;
    error = failed || null;
    if (failed) again = setTimeout(send, retry);
    turn++;
    if (!stopped) { clearTimeout(timer); timer = setTimeout(load, failed ? poll : 1000); }
    report();
  }
  const put = row => { rows.set(row.id, row); waiting.set(row.id, row); };
  const drop = id => { rows.delete(id); waiting.set(id, null); };
  const mine = name => [...rows.values()].filter(r => nameKey(r.person) === nameKey(name));
  const bioOf = list => list.filter(r => r.kind === 'bio').sort((a, b) => (a.id < b.id ? -1 : 1));
  // Two devices can each have started a biography. Both texts show, and the next change joins them.
  function own(name) {
    const list = mine(name), bios = bioOf(list);
    return { bio: bios.map(r => r.content).filter(Boolean).join('\n\n'), bioShown: bios.length > 0 && bios.every(r => r.shown),
      log: list.filter(r => r.kind === 'event').map(r => ({ id: r.id, at: r.created_at, text: r.content, shown: r.shown })) };
  }
  function others(name) {
    return sheets.flatMap(s => listNotes({ notes: s.notes }).filter(n => nameKey(n.name) === nameKey(name)).flatMap(n => {
      const entry = more => { const e = { by: s.name, person: n.name, character: s.id, source: s.source, ...more };
        return { ...e, shown: shown.has(choiceKey(s.id, s.source, itemOf(e))) }; };
      return [...(n.bio.trim() ? [entry({ id: s.id, kind: 'bio', text: n.bio, at: '' })] : []),
        ...n.log.map(e => entry({ id: s.id + '/' + e.id, event: e.id, kind: 'event', text: e.text, at: e.at }))];
    }));
  }
  function save(name, fn) {
    const before = own(name), after = fn(before), bios = bioOf(mine(name)), row = { person: name.trim(), shown: false };
    if (after.bio !== before.bio) {
      put({ ...row, id: makeId(), kind: 'bio', ...bios[0], content: after.bio });
      bios.slice(1).forEach(r => drop(r.id));
    }
    const old = new Map(before.log.map(e => [e.id, e]));
    for (const e of after.log) {
      if (!old.has(e.id)) put({ ...row, id: e.id, kind: 'event', content: e.text, created_at: e.at });
      else if (old.get(e.id).text !== e.text) put({ ...rows.get(e.id), content: e.text });
      old.delete(e.id);
    }
    old.forEach((_, id) => drop(id));
    report();
    void send();
  }
  function show(name, entries, on) {
    for (const e of entries) {
      if (e.own) for (const r of e.id === 'bio' ? bioOf(mine(name)) : [rows.get(e.id)]) { if (r) put({ ...r, shown: on }); }
      else {
        const item = itemOf(e), key = choiceKey(e.character, e.source, item);
        choices.set(key, { on, row: { character_id: e.character, source_id: e.source, item } });
        if (on) shown.add(key); else shown.delete(key);
      }
    }
    report();
    void send();
  }
  void load();
  return {
    state: () => ({ ready, error, missing: lootMissing(error) }),
    own, others, save, show,
    names: () => [...new Map([...[...rows.values()].filter(r => r.content.trim()).map(r => r.person), ...sheets.flatMap(s => listNotes({ notes: s.notes }).map(n => n.name))]
      .map(n => [nameKey(n), n])).values()].sort((a, b) => a.localeCompare(b)),
    // After someone got another name. The biography joins the one that is there.
    move(from, to) {
      const there = own(to), bio = joinNotes(there, own(from)).bio, target = bioOf(mine(to)), moving = mine(from);
      for (const r of moving) if (r.kind === 'event' || !target.length) put({ ...r, person: to });
      if (target.length) {
        // Words that players could not read stay hidden.
        if (bio !== there.bio) put({ ...target[0], content: bio, shown: target[0].shown && bioOf(moving).every(r => r.shown) });
        [...(bio !== there.bio ? target.slice(1) : []), ...bioOf(moving)].forEach(r => drop(r.id));
      }
      report();
      void send();
    },
    reload: load,
    stop() { stopped = true; clearTimeout(timer); void send(); },
  };
}

export const peopleStore = (client, session) => ({
  async load() {
    const [own, shown, sheets] = await Promise.all([
      readAll(() => client.from('dm_people_notes').select('id,person,kind,content,shown,created_at').eq('session_id', session).order('id')),
      readAll(() => client.from('map_shown').select('character_id,source_id,item').eq('session_id', session)
        .order('character_id').order('source_id').order('item')),
      readAll(() => client.from('characters').select('id,source_char_id,name,title:sheet->identity->>name,notes:sheet->page4->cabal->notes')
        .eq('session_id', session).order('id')),
    ]);
    const error = own.error || shown.error || sheets.error;
    return error ? { error } : { rows: own.data, shown: shown.data.filter(s => s.item.startsWith('!')),
      sheets: sheets.data.map(c => ({ id: c.id, source: c.source_char_id || '', name: c.title?.trim() || c.name, notes: c.notes })) };
  },
  async save({ id, person, kind, content, shown }) {
    const table = client.from('dm_people_notes');
    const { data, error } = await table.update({ person, content, shown }).eq('id', id).select('id');
    return error || data.length ? { error } : table.insert({ id, session_id: session, person, kind, content, shown });
  },
  remove: id => client.from('dm_people_notes').delete().eq('id', id),
  async choose(list, on) {
    if (on) return client.from('map_shown').upsert(list.map(c => ({ ...c, session_id: session })), { onConflict: 'character_id,source_id,item', ignoreDuplicates: true });
    for (const c of list) {
      const { error } = await client.from('map_shown').delete().eq('character_id', c.character_id).eq('source_id', c.source_id).eq('item', c.item);
      if (error) return { error };
    }
    return {};
  },
});

// For PersonNotes in src/cabal.
export function usePeopleNotes(sessionId) {
  const [version, redraw] = useReducer(n => n + 1, 0);
  const notes = useMemo(() => ({ current: null }), [sessionId]);
  useEffect(() => {
    const n = notes.current = createPeopleNotes(peopleStore(supabase, sessionId), redraw);
    const look = () => { if (!document.hidden) void n.reload(); };
    redraw();
    document.addEventListener('visibilitychange', look);
    return () => { document.removeEventListener('visibilitychange', look); n.stop(); notes.current = null; };
  }, [notes]);
  return useMemo(() => {
    const n = notes.current, { ready, error, missing } = n?.state() || {};
    return { id: sessionId, names: ready ? n.names() : [], move: (from, to) => n.move(from, to), about: name => ({
      own: ready ? n.own(name) : null, others: ready ? n.others(name) : [],
      save: fn => n.save(name, fn), show: (entries, on) => n.show(name, entries, on),
      error: missing ? 'Biographies and logs need database update 038.' : error ? 'Not saved or refreshed yet. Trying again.' : '',
      hint: ready ? 'Players see only what you tick, and only about people on their chart or on the map they see.' : missing ? '' : 'Opening…',
    }) };
  }, [version, notes]);
}
