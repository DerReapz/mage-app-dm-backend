// For the tests of the notes. Keep this file identical in the player and DM apps.
import assert from 'node:assert/strict';

export const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
export const disk = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
// Copies of the notes as the player app keeps them (see playerNotes.js), but only in memory.
export const store = (rows = [], complete = false) => ({
  rows: new Map(rows.map((r) => [r.subject, r])), complete,
  save(list) { for (const r of list) this.rows.set(r.subject, r); }, drop(list) { for (const s of list) this.rows.delete(s); }, finish() { this.complete = true; },
});
// A server that keeps its tables in memory. `own`, `tree` and `notes` are what the notebook is given.
export function server({ own = { owner: 'me' }, tree = 'tree', notes = 'notes' } = {}) {
  const db = { tree: [], notes: [], offline: false, missing: false, asked: 0, reads: 0, fetched: [], hold: null };
  const answer = (work) => ({ then: (done, failed) => Promise.resolve().then(() => (++db.asked && db.offline ? { data: null, error: new Error('Failed to fetch') } : work())).then(done, failed) });
  db.from = (name) => {
    const table = { [tree]: 'tree', [notes]: 'notes' }[name];
    assert.ok(table, `no table ${name}`);
    let job = 'read', values, one = false, columns = ''; const tests = [];
    const q = {
      select: (c) => { columns = c; return q; }, order: () => q, limit: () => q, maybeSingle: () => { one = true; return q; },
      match: (whose) => { assert.deepEqual(whose, own); return q; }, in: (k, list) => { tests.push((r) => list.includes(r[k])); return q; },
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; }, gt: (k, v) => { tests.push((r) => r[k] > v); return q; },
      insert: (v) => { job = 'insert'; values = v; return q; }, update: (v) => { job = 'update'; values = v; return q; }, upsert: (v, how) => { assert.equal(how.onConflict, [...Object.keys(own), 'subject'].join(',')); job = 'upsert'; values = v; return q; },
      then: (done, failed) => answer(() => {
        if (db.missing === true || db.missing === table) return { data: null, error: { code: 'PGRST205' } };
        const rows = db[table], hits = rows.filter((r) => tests.every((t) => t(r)));
        if (job === 'read') {
          if (table === 'tree') db.reads++;
          else if (!one && columns.includes('content')) db.fetched.push(...hits.map((r) => r.subject));
          const reply = { data: one ? structuredClone(hits[0]) || null : structuredClone(hits), error: null };
          // The answer to the next question for these columns arrives late.
          if (table === 'tree' || one || !db.hold || !columns.includes(db.hold.columns)) return reply;
          const { until } = db.hold; db.hold = null;
          return until.then(() => reply);
        }
        if (job === 'insert') {
          if (rows.some((r) => r.subject === values.subject)) return { data: null, error: { code: '23505' } };
          const row = { id: rows.length + 1, revision: 1, shared_with: null, ...values }; rows.push(row); return { data: [row], error: null };
        }
        if (job === 'update') { hits.forEach((r) => Object.assign(r, values)); return { data: hits, error: null }; }
        for (const v of structuredClone(values)) { const old = rows.find((r) => r.subject === v.subject); if (old) Object.assign(old, v); else rows.push({ id: rows.length + 1, ...v }); }
        return { data: null, error: null };
      }).then(done, failed),
    };
    return q;
  };
  db.rpc = (name, { p_subject: subject, p_session: session }) => answer(() => {
    assert.equal(name, 'share_note');
    if (session === 'elsewhere') return { data: null, error: Object.assign(new Error('You are not in this chronicle.'), { code: 'P0001' }) };
    let row = db.notes.find((r) => r.subject === subject);
    if (!row) db.notes.push(row = { id: db.notes.length + 1, subject, content: '', revision: 1 });
    row.shared_with = session;
    return { data: null, error: null };
  });
  return db;
}
