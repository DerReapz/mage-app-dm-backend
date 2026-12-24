// Six phones report, send, rejoin and leave at the same moment, while people read
// their lines, the DM corrects names and the function looks back: no deadlocks, every
// stretch of speech becomes exactly one line, and the DM's word is final.
// Disposable database with migrations up to 021 only. Needs the "pg" package:
//   DB=postgres://postgres@127.0.0.1/test node supabase/tests/transcripts-race.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { default: pg } = await import(createRequire(process.cwd() + '/').resolve('pg'));
const pool = new pg.Pool({ connectionString: process.env.DB, max: 40 });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
assert.equal((await q('select count(*)::int n from profiles'))[0].n, 0, 'Requires an empty database');
const as = async (uid, sql, args) => { const c = await pool.connect();
  try { await c.query('begin'); await c.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]); const r = await c.query(sql, args); await c.query('commit'); return r.rows[0]; }
  catch (e) { await c.query('rollback'); throw e; } finally { c.release(); } };
const ids = Array.from({ length: 6 }, () => randomUUID()).sort(), session = randomUUID();
try {
  for (const u of ids) { await q('insert into auth.users(id) values($1)', [u]); await q("insert into profiles(id,handle) values($1,'QA')", [u]); }
  await q("insert into game_sessions(id,dm_id,name) values($1,$2,'QA')", [session, ids[0]]);
  await q('insert into recording_dms values($1)', [ids[0]]);
  for (const u of ids.slice(1)) await q('insert into session_members(session_id,player_id) values($1,$2)', [session, u]);
  const started = await Promise.all([1, 2, 3].map(() => as(ids[0], 'select start_transcript($1) id', [session])));
  assert.equal(new Set(started.map((r) => r.id)).size, 1, 'one recording');
  const { id } = started[0], join = async (u) => (await as(u, 'select join_transcript($1) p', [id])).p, passes = await Promise.all(ids.map(join));
  await q("update transcripts set started_at=started_at-interval '20 minutes' where id=$1", [id]);
  const start = Number((await q('update transcript_progress set decided=speech_frame((select started_at from transcripts where id=$1)) where transcript_id=$1 returning decided', [id]))[0].decided) + 4;
  await q('update transcript_members set upto=$1,since=0', [start]);
  // Phones set their clocks by the answer, however long it waited for another phone.
  const other = await pool.connect();
  await other.query('begin'); await other.query('select from transcripts where id=$1 for update', [id]);
  const asked = Date.now(), answer = q("select speech_tick($1,'on',$2,-65,'[]') r", [passes[0], start]);
  await new Promise((done) => setTimeout(done, 500)); await other.query('commit'); other.release();
  const off = (await answer)[0].r.now - (asked + Date.now()) / 2;
  assert.ok(Math.abs(off) < 50, `the server's time is ${off} ms off`);

  // What the function would find. It renames the last lines to the DM, wrongly.
  const look = async () => {
    const [{ h }] = await q('select speech_heard($1) h', [id]);
    const voices = ids.flatMap((speaker, p) => ids.map((phone, x) => ({ speaker, phone, level: x === p ? -30 : -45 - Math.abs(x - p), sound: Array(12).fill(p / 2), pitch: 20, frames: 50 })));
    await q('select speech_learned($1,$2,$3,$4,$5)', [id, h.upto, JSON.stringify(voices), JSON.stringify({ [ids[1]]: Math.random() < 0.5 }), JSON.stringify(h.lines.slice(-8).map(([span]) => ({ span, speaker: ids[0] })))]);
  };
  const sent = new Map(), corrected = new Set(), turns = 78;
  let looks = 0;
  for (let turn = 0; turn < turns; turn++) {
    const reading = turn < 18, who = reading ? turn % 6 : Math.floor(Math.random() * 6), at = start + turn * 30, extra = [];
    // Reads again, while the first reading is still being worked on
    if (turn >= 6 && turn < 12) extra.push(as(ids[who], 'select forget_voice($1)', [id]), as(ids[who], 'select forget_voice(null)'));
    if (turn >= 18) {
      extra.push(look(), look(), ...ids.map((u) => as(u, 'select my_transcripts()')));
      for (const { id: line, phone } of await q('select l.id,s.phone from transcript_lines l join transcript_spans s on s.id=l.span_id where not l.named order by l.at desc limit 4'))
        if (Math.random() < 0.5) { corrected.add(line); extra.push(as(ids[0], 'select assign_line($1,$2)', [line, phone])); }
    }
    const back = turn >= 24 && turn % 4 === 0 ? (who + 1) % 6 : -1; // this app was closed and opened again
    if (back >= 0) extra.push(join(ids[back]).then(async (p) => { passes[back] = p; // from now on, in the time of this test
      await q('update transcript_members set upto=$2,since=$2 where player_id=$1', [ids[back], at + 29]); }));
    await Promise.all([...extra, ...passes.map(async (pass, x) => {
      if (x === back) return;
      const part = [{ f: at, v: Array(16).fill(x === who ? -30 : -45 - Math.abs(x - who)), s: String.fromCharCode(80 + 3 * who).repeat(192), own: reading && x === who }];
      // Reports are repeated, as they are after a lost answer.
      const [{ r }] = (await Promise.all([1, 2].map(() => q("select speech_tick($1,'on',$2,-65,$3) r", [pass, at + 29, JSON.stringify(part)])))).at(0);
      await Promise.all(r.spans.flatMap((s) => [1, 2].map(async () => {
        const [{ a }] = await q('select speech_accept($1,$2) a', [pass, s.id]);
        if (a.look) looks++;
        if (a.state !== 'go') return;
        sent.set(s.id, (sent.get(s.id) || 0) + 1);
        await q('select speech_save($1,$2,$3)', [pass, s.id, 'line ' + s.from]);
      })));
    })]);
  }
  assert.equal((await q('select count(*)::int n from kept_voices'))[0].n, 6, 'six voices kept');

  // Two pairs that could wait for each other, made to meet: the function renames a line
  // while the DM does, and someone forgets their voice while the phones learn it.
  const meet = async (row, args, first, second) => {
    const c = await pool.connect(), moment = () => new Promise((done) => setTimeout(done, 80));
    await c.query('begin'); await c.query(row + ' for update', args); // both have to wait here
    const a = first(); await moment(); const b = second(); await moment();
    await c.query('commit'); c.release(); await Promise.all([a, b]);
  };
  const [line] = await q("update transcript_lines l set named=false,speaker=s.phone from transcript_spans s where s.id=l.span_id and l.id=(select id from transcript_lines order by at desc limit 1) returning l.id,s.id span,s.phone");
  await meet('select from transcript_progress where transcript_id=$1', [id],
    () => q("select speech_learned($1,$2,'[]','{}',$3)", [id, start + turns * 30, JSON.stringify([{ span: line.span, speaker: ids[0] }])]),
    () => as(ids[0], 'select assign_line($1,$2)', [line.id, line.phone]));
  corrected.add(line.id);
  const last = start + turns * 30, report = (x) => q("select speech_tick($1,'on',$2,-65,$3)", [passes[x], last + 29, JSON.stringify([{ f: last, v: Array(16).fill(x === 5 ? -30 : -45), s: 'P'.repeat(192), own: x === 5 }])]);
  for (let x = 0; x < 5; x++) await report(x);
  await meet('select from transcript_voices where transcript_id=$1 and speaker=$2', [id, ids[5]], () => report(5), () => as(ids[5], 'select forget_voice($1)', [id]));
  assert.equal((await q('select count(*)::int n from kept_voices where speaker=$1', [ids[5]]))[0].n, 0, 'forgotten');

  await Promise.all([as(ids[0], 'select end_transcript($1)', [id]), look(), ...passes.map((p) => q("select speech_tick($1,'left',$2,-65,'[]')", [p, last + 60]))]);
  const [{ lines, spans }] = await q("select (select count(*)::int from transcript_lines) lines,(select count(*)::int from transcript_spans where state='done') spans");
  assert.ok(lines > 45, 'lines ' + lines); assert.equal(lines, spans); assert.equal(lines, sent.size);
  assert.ok([...sent.values()].every((n) => n === 1), 'nothing was paid for twice');
  assert.ok(looks > 2 && looks <= turns, 'asked to look back ' + looks + ' times');
  const [{ wrong, final }] = await q('select count(*) filter (where s.phone is distinct from l.speaker and l.speaker<>$1)::int wrong,count(*) filter (where l.named and l.speaker=s.phone)::int final from transcript_lines l join transcript_spans s on s.id=l.span_id', [ids[0]]);
  assert.equal(wrong, 0); assert.ok(corrected.size > 20); assert.equal(final, corrected.size, 'what the DM corrected stays');
  console.log('Passed:', lines, 'lines from 6 phones, none lost, repeated or deadlocked,', corrected.size, 'corrected,', looks, 'looks back');
} finally { await q('delete from auth.users where id=any($1)', [ids]); await pool.end(); }
