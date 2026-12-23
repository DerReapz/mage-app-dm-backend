// Six phones report, send and leave at the same moment: no deadlocks, and every
// stretch of speech becomes exactly one line.
// Disposable database with migrations up to 019 only. Needs the "pg" package:
//   DB=postgres://postgres@127.0.0.1/test node supabase/tests/transcripts-race.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { default: pg } = await import(createRequire(process.cwd() + '/').resolve('pg'));
const pool = new pg.Pool({ connectionString: process.env.DB, max: 24 });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
assert.equal((await q('select count(*)::int n from profiles'))[0].n, 0, 'Requires an empty database');
const as = async (uid, sql, args) => { const c = await pool.connect();
  try { await c.query('begin'); await c.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]); const r = await c.query(sql, args); await c.query('commit'); return r.rows[0]; }
  catch (e) { await c.query('rollback'); throw e; } finally { c.release(); } };
const ids = Array.from({ length: 6 }, () => randomUUID()), session = randomUUID();
try {
  for (const u of ids) { await q('insert into auth.users(id) values($1)', [u]); await q("insert into profiles(id,handle) values($1,'QA')", [u]); }
  await q("insert into game_sessions(id,dm_id,name) values($1,$2,'QA')", [session, ids[0]]);
  for (const u of ids.slice(1)) await q('insert into session_members(session_id,player_id) values($1,$2)', [session, u]);
  const started = await Promise.all([1, 2, 3].map(() => as(ids[0], 'select start_transcript($1) id', [session])));
  assert.equal(new Set(started.map((r) => r.id)).size, 1, 'one recording');
  const { id } = started[0], passes = (await Promise.all(ids.map((u) => as(u, 'select join_transcript($1) p', [id])))).map((r) => r.p);
  await q("update transcripts set started_at=started_at-interval '20 minutes' where id=$1", [id]);
  const start = Number((await q('update transcript_progress set decided=speech_frame((select started_at from transcripts where id=$1)) where transcript_id=$1 returning decided', [id]))[0].decided) + 4;
  await q('update transcript_members set upto=$1', [start]);
  // Phones set their clocks by the answer, however long it waited for another phone.
  const other = await pool.connect();
  await other.query('begin'); await other.query('select from transcripts where id=$1 for update', [id]);
  const asked = Date.now(), answer = q("select speech_tick($1,'on',$2,-65,'[]') r", [passes[0], start]);
  await new Promise((done) => setTimeout(done, 500)); await other.query('commit'); other.release();
  const off = (await answer)[0].r.now - (asked + Date.now()) / 2;
  assert.ok(Math.abs(off) < 50, `the server's time is ${off} ms off`);
  const sent = new Map();
  for (let turn = 0; turn < 60; turn++) {
    const who = turn < 6 ? turn : Math.floor(Math.random() * 6), at = start + turn * 30;
    await Promise.all(passes.map(async (pass, x) => {
      const part = [{ f: at, v: Array(16).fill(x === who ? -30 : -45 - Math.abs(x - who)), own: turn < 6 && x === who }];
      // Reports are repeated, as they are after a lost answer.
      const [{ r }] = (await Promise.all([1, 2].map(() => q("select speech_tick($1,'on',$2,-65,$3) r", [pass, at + 29, JSON.stringify(part)])))).at(0);
      await Promise.all(r.spans.flatMap((s) => [1, 2].map(async () => {
        const [{ a }] = await q('select speech_accept($1,$2) a', [pass, s.id]);
        if (a.state !== 'go') return;
        sent.set(s.id, (sent.get(s.id) || 0) + 1);
        await q('select speech_save($1,$2,$3)', [pass, s.id, 'line ' + s.from]);
      })));
    }));
  }
  await Promise.all([as(ids[0], 'select end_transcript($1)', [id]), ...passes.map((p) => q("select speech_tick($1,'left',$2,-65,'[]')", [p, start + 60 * 30]))]);
  const [{ lines, spans }] = await q("select (select count(*)::int from transcript_lines) lines,(select count(*)::int from transcript_spans where state='done') spans");
  assert.ok(lines > 45, 'lines ' + lines); assert.equal(lines, spans); assert.equal(lines, sent.size);
  assert.ok([...sent.values()].every((n) => n === 1), 'nothing was paid for twice');
  const [{ wrong }] = await q('select count(*)::int wrong from transcript_lines l join transcript_spans s on s.id=l.span_id where l.speaker is distinct from s.phone'); assert.equal(wrong, 0);
  console.log('Passed:', lines, 'lines from 6 phones, none lost, repeated or deadlocked');
} finally { await q('delete from auth.users where id=any($1)', [ids]); await pool.end(); }
