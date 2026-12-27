// Rows that belong to the DM's account, such as enemies. Every change is kept on this device at
// once and goes to the account within a second, so a fight goes on without a connection. If two
// devices change the same row, the last change counts.
import { lootMissing } from '../lib/loot.js';

const EVERY = 5 * 60 * 1000, PART = 10; // rows at a time, because a sheet with a sketch is long
const MONTH = 30 * 24 * 60 * 60 * 1000;

// `own` are the columns that say whose rows these are, `fields` the others, and `key` stands in
// front of a row's id on this device.
export function createRecords(client, { table, own, fields, key }, notify, { storage = localStorage, pause = 800, retry = 15000, every = EVERY } = {}) {
  const rows = new Map(), times = new Map(); // by id: the row, and when it was last changed online
  const pending = new Set(), versions = new Map(); // not online yet, and a count of changes here
  let error = null, missing = false, full = false, synced = false, stopped = false, busy = null, once = false, timer;
  const report = () => { if (!stopped) notify(); };
  const pick = (row) => Object.fromEntries(['id', ...fields].map((f) => [f, row[f]]));
  const ask = async (query) => { const { data, error: failed } = await query; if (failed) throw failed; return data; };

  for (const k of Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k) => k?.startsWith(key))) {
    try {
      const { row, at, waiting } = JSON.parse(storage.getItem(k));
      rows.set(row.id, row);
      if (at) times.set(row.id, at);
      if (waiting) pending.add(row.id);
    } catch { /* Not readable. The one online counts. */ }
  }
  function keep(id) {
    if (stopped) return;
    try {
      storage.setItem(key + id, JSON.stringify({ row: rows.get(id), at: times.get(id), waiting: pending.has(id) }));
      full = false;
    } catch { full = true; }
  }
  function drop(id) { rows.delete(id); times.delete(id); storage.removeItem(key + id); }
  const later = (ms) => { clearTimeout(timer); if (!stopped) timer = setTimeout(sync, ms); };

  async function send(ids) {
    const sent = ids.map((id) => [id, versions.get(id)]);
    const saved = await ask(client.from(table).upsert(ids.map((id) => ({ ...own, ...pick(rows.get(id)) })), { onConflict: 'id' }).select('id,updated_at'));
    for (const { id, updated_at } of saved) times.set(id, updated_at);
    // What changed again meanwhile goes with the next round.
    for (const [id, version] of sent) { if (versions.get(id) === version) pending.delete(id); keep(id); }
  }
  async function push() {
    const waiting = [...pending];
    let refused = null;
    while (waiting.length) {
      const part = waiting.splice(0, PART);
      try { await send(part); } catch (e) {
        if (!e.code || lootMissing(e)) throw e; // no connection, or no table yet
        // One row that the server refuses does not hold up the others.
        for (const id of part) try { await send([id]); } catch (one) {
          if (!one.code) throw one;
          if (one.code === '23503') { pending.delete(id); drop(id); } // its chronicle was deleted
          else refused = one;
        }
      }
    }
    if (refused) throw refused;
  }

  // The server sends at most 1,000 rows at a time.
  async function list() {
    const found = [];
    for (;;) {
      let query = client.from(table).select('id,updated_at').match({ ...own, removed: false }).order('id').limit(1000);
      if (found.length) query = query.gt('id', found.at(-1).id);
      const data = await ask(query);
      found.push(...data);
      if (data.length < 1000) return found;
    }
  }
  async function pull() {
    const online = await list(), there = new Set(online.map((r) => r.id));
    for (const id of [...rows.keys()]) if (!there.has(id) && !pending.has(id)) drop(id);
    const behind = online.filter((r) => !pending.has(r.id) && times.get(r.id) !== r.updated_at).map((r) => r.id);
    while (behind.length) {
      const news = await ask(client.from(table).select(['id', 'updated_at', ...fields].join(',')).in('id', behind.splice(0, PART)));
      for (const row of news) {
        if (pending.has(row.id)) continue; // changed here while the answer was on its way
        rows.set(row.id, pick(row)); times.set(row.id, row.updated_at); keep(row.id);
      }
      report();
    }
  }

  function sync() {
    if (busy) { once = true; return busy; }
    clearTimeout(timer);
    busy = (async () => {
      try {
        let refused = null;
        try { await push(); } catch (e) { if (!e.code || lootMissing(e)) throw e; refused = e; }
        await pull();
        if (!synced) await ask(client.from(table).delete().match({ ...own, removed: true }).lt('updated_at', new Date(Date.now() - MONTH).toISOString()));
        synced = true; error = refused; missing = false;
      } catch (e) { missing = lootMissing(e); error = missing ? null : e; }
    })().finally(() => {
      busy = null;
      report();
      later(once ? pause : error ? retry : pending.size && !missing ? pause : every);
      once = false;
    });
    return busy;
  }
  void sync();

  return {
    all: () => [...rows.values()].filter((r) => !r.removed),
    get: (id) => rows.get(id),
    // Adds a row, or changes some of its fields.
    put(row) {
      rows.set(row.id, { removed: false, ...rows.get(row.id), ...row });
      pending.add(row.id);
      versions.set(row.id, (versions.get(row.id) || 0) + 1);
      keep(row.id);
      if (!busy) later(pause); // else the running one goes on with it
      report();
    },
    sync,
    state: () => ({ error, missing, full, synced, waiting: pending.size > 0 }),
    stop() {
      stopped = true; clearTimeout(timer);
      if (!busy && !missing && pending.size) void push().catch(() => {}); // else it is sent next time
    },
  };
}
