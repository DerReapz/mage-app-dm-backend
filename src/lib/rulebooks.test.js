import test from 'node:test';
import assert from 'node:assert/strict';
import { bookEditions, bookError, createRulebooks, PIECE } from './rulebooks.js';

// A stand-in for Supabase that keeps rows and files in memory.
function fake({ lose = () => false } = {}) {
  const rows = [], files = new Map(), log = [];
  let id = 0;
  const query = (run) => {
    const q = { eq: (k, v) => { q.where = [k, v]; return q; }, select: () => q, single: () => q, order: () => q,
      then: (done, fail) => Promise.resolve().then(() => ({ data: run(q.where), error: null })).then(done, fail) };
    return q;
  };
  return { rows, files, log,
    rpc: async (name, { p_id } = {}) => {
      if (name === 'publish_rulebook') {
        const row = rows.find((r) => r.id === p_id);
        if ([...files.keys()].filter((k) => k.includes(p_id)).length !== row.parts) return { error: new Error('The upload is not complete') };
        row.ready = true; log.push('ready ' + p_id);
      }
      return { data: true, error: null };
    },
    from: () => ({
      select: () => query(() => rows),
      insert: (row) => query(() => { const made = { ...row, id: 'b' + ++id, dm_id: 'dm', ready: false }; rows.push(made); return made; }),
      delete: () => query(([, v]) => { rows.splice(rows.findIndex((r) => r.id === v), 1); log.push('gone ' + v); }),
    }),
    storage: { from: () => ({
      upload: async (path, body) => {
        if (files.has(path)) return { error: { statusCode: '409' } };
        const how = lose(path);
        if (how !== 'before') files.set(path, body);
        return { error: how ? new Error('Failed to fetch') : null };
      },
      remove: async (paths) => { paths.forEach((p) => files.delete(p)); return { error: null }; },
    }) },
  };
}
const pdf = (size) => new File(['%PDF-1.4', new Uint8Array(size - 8)], ' Book.pdf ');
const quick = { pause: async () => {} };

test('a book arrives in pieces and replaces the earlier one only when it is complete', async () => {
  const db = fake(), books = createRulebooks(db, quick), steps = [];
  await books.upload('mummy-the-resurrection', pdf(100), []);
  const file = pdf(2 * PIECE + 5);
  await books.upload('mummy-the-resurrection', file, [...db.rows], (part) => steps.push(part));
  assert.deepEqual(db.log, ['ready b1', 'ready b2', 'gone b1']);
  assert.deepEqual([...db.files.keys()], ['dm/b2/0', 'dm/b2/1', 'dm/b2/2']);
  assert.deepEqual(Buffer.from(await new Blob([...db.files.values()]).arrayBuffer()), Buffer.from(await file.arrayBuffer()));
  assert.equal(db.rows[0].name, 'Book.pdf');
  assert.equal(steps.length, 3);
});
test('a lost connection is tried again, also when only the answer was lost', async () => {
  let n = 0;
  const db = fake({ lose: () => [, 'before', 'after'][++n] });
  await createRulebooks(db, quick).upload('x', pdf(PIECE + 1), []);
  assert.equal(db.files.size, 2);
  assert.equal(db.rows[0].ready, true);
});
test('a failed upload leaves the earlier book alone', async () => {
  let broken = false;
  const db = fake({ lose: () => broken && 'before' }), books = createRulebooks(db, quick);
  await books.upload('x', pdf(100), []);
  broken = true;
  await assert.rejects(books.upload('x', pdf(200), [...db.rows]), /Failed to fetch/);
  assert.deepEqual(db.rows.map((r) => [r.id, r.ready]), [['b1', true]]);
  assert.deepEqual([...db.files.keys()], ['dm/b1/0']);
});
test('only a PDF is uploaded', async () => {
  const db = fake();
  await assert.rejects(createRulebooks(db).upload('x', new File(['PK'], 'a.zip'), []), /not a PDF/);
  assert.equal(db.rows.length, 0);
});
test('every edition is listed once, with a name', () => {
  assert.equal(new Set(bookEditions.map((e) => e.id)).size, bookEditions.length);
  assert.ok(bookEditions.every((e) => e.label) && bookEditions.length >= 6);
  assert.match(bookError({ code: 'PGRST205' }), /031/);
});
