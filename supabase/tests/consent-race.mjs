// Six people talk while they accept, refuse, leave the table, leave the chronicle and come
// back, all at the same moment, and their phones never stop listening, as in older apps.
// Everything is logged in the order in which the database took it. Played back, the log must
// show that nothing went to the speech service that was said before everyone had agreed or
// after someone withdrew, and that a line on its way when someone withdrew is not written down.
// Disposable database with migrations up to 023 only. Needs the "pg" package:
//   DB=postgres://postgres@127.0.0.1/test node supabase/tests/consent-race.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { default: pg } = await import(createRequire(process.cwd() + '/').resolve('pg'));
const pool = new pg.Pool({ connectionString: process.env.DB, max: 40 });
const q = async (sql, ...args) => (await pool.query(sql, args)).rows;
assert.equal((await q('select count(*)::int n from profiles'))[0].n, 0, 'Requires an empty database');
// What one person does, in one transaction
const as = async (uid, what) => { const c = await pool.connect(), run = async (sql, ...args) => (await c.query(sql, args)).rows[0];
  try { await run('begin'); await run("select set_config('request.jwt.claim.sub',$1,true)", uid); const r = await what(run); await run('commit'); return r; }
  catch (e) { await run('rollback'); throw e; } finally { c.release(); } };
const ids = Array.from({ length: 6 }, () => randomUUID()).sort(), [dm, ...players] = ids, session = randomUUID();
const any = (list) => list[Math.floor(Math.random() * list.length)], pause = (ms) => new Promise((done) => setTimeout(done, ms));
// Called while this transaction holds the recording, so `n` is the order that counts.
const note = (run, kind, who, what) => run('insert into race_log(kind,who,what,f) values($1,$2,$3,speech_frame(clock_timestamp()))', kind, who, what);
try {
  await q('create table race_log(n serial primary key,kind text,who uuid,what text,f bigint)');
  for (const u of ids) { await q('insert into auth.users(id) values($1)', u); await q("insert into profiles(id,handle) values($1,'QA')", u); }
  await q("insert into game_sessions(id,dm_id,name) values($1,$2,'QA')", session, dm);
  await q('insert into recording_dms values($1)', dm);
  for (const u of players) await q('insert into session_members(session_id,player_id) values($1,$2)', session, u);

  const started = await Promise.all([1, 2, 3].map(() => as(dm, (run) => run('select ask_to_record($1) id', session))));
  assert.equal(new Set(started.map((r) => r.id)).size, 1, 'one recording');
  const { id } = started[0], lock = (run) => run('select from transcripts where id=$1 for update', id);
  const waiting = async () => (await q('select agreed is null w from transcript_progress where transcript_id=$1', id))[0].w;
  const passes = new Map(), join = async (u) => passes.set(u, await as(u, async (run) => {
    const { p } = await run('select join_transcript($1) p', id); if (u !== dm) await note(run, 'answer', u, 'yes'); return p; }));
  const answer = (u, what) => as(u, async (run) => { await run('select answer_recording($1,$2)', id, what); await note(run, 'answer', u, what); });
  await join(dm); assert.equal(await waiting(), true);
  await Promise.all(players.map((u, i) => i % 2 ? join(u) : answer(u, 'yes')));
  assert.equal(await waiting(), false, 'the last of five answers at the same moment starts it');
  await Promise.all(players.map((u) => answer(u, 'no'))); await Promise.all(players.map(join));
  assert.equal(await waiting(), false, 'and so it does again');

  // Everything so far happened half a minute earlier.
  const later = () => q(`with t as (update transcripts set started_at=started_at-interval '30 seconds' where id=$1),
    p as (update transcript_progress set decided=decided-120,agreed=agreed-120 where transcript_id=$1),
    m as (update transcript_members set upto=upto-120,since=since-120 where transcript_id=$1),
    s as (update transcript_spans set from_f=from_f-120,to_f=to_f-120 where transcript_id=$1), l as (delete from transcript_levels where transcript_id=$1)
    update race_log set f=f-120`, id);
  const here = new Set(players);
  const change = async () => {
    const u = any(players), roll = Math.random();
    if (!here.has(u)) { here.add(u); await as(u, async (run) => { await lock(run); await run('insert into session_members(session_id,player_id,joined_at) values($1,$2,clock_timestamp())', session, u); await run('select settle_recording($1)', id); await note(run, 'came', u); }); }
    else if (roll < 0.5) await join(u);
    else if (roll < 0.6) await answer(u, 'yes');
    else if (roll < 0.75) await answer(u, 'no');
    else if (roll < 0.85) await answer(u, 'away');
    else if (roll < 0.9) { here.delete(u); await as(u, async (run) => { await lock(run); await run('delete from session_members where player_id=$1', u); await run('select settle_recording($1)', id); await note(run, 'left', u); }); }
    else await as(dm, async (run) => { await run('select mark_absent($1,$2,true)', id, u); await note(run, 'absent', u); });
  };
  // They may just have left the chronicle, answered themselves, or opened Mage on another phone.
  const fair = (e) => assert.match(e.message, /not available|answered themselves|not in this chronicle|pass/);
  // Three people spoke since the last time.
  const report = async (u, now, talk) => {
    const part = talk.map(([who, at]) => ({ f: now - at, v: Array(16).fill(u === who ? -30 : -48), p: Array(16).fill(20) }));
    return (await q("select speech_tick($1,'on',$2,-65,$3) r", passes.get(u), now, JSON.stringify(part)))[0].r.spans;
  };
  const send = async (u, { id: span }) => {
    const pass = passes.get(u), go = await as(u, async (run) => { const { a } = await run('select speech_accept($1,$2) a', pass, span);
      if (a.state === 'go') await run("insert into race_log(kind,what,f) select 'sent',id,from_f from transcript_spans where id=$1", span);
      return a.state === 'go'; });
    if (!go) return;
    await pause(Math.random() * 25); // the speech service writes
    await as(u, async (run) => { await lock(run); await run("select speech_save($1,$2,'line')", pass, span); await note(run, 'saved', u, span); });
  };
  for (let round = 0; round < 150; round++) {
    await later();
    const now = Number((await q('select speech_frame(clock_timestamp()) now'))[0].now), talk = [[any(ids), 100], [any(ids), 70], [any(ids), 40]];
    // Usually everyone who withdrew accepts again, or Mage would wait all the time.
    const doing = [...(round % 2 ? [...here].map(join) : []), ...Array(round % 3 ? 1 : 2).fill(0).map(() => pause(Math.random() * 40).then(change)),
      ...[...passes.keys()].map(async (u) => { await report(u, now, talk); await Promise.all((await report(u, now, talk)).map((s) => send(u, s))); })];
    await Promise.all(doing.map((p) => p.catch(fair)));
  }
  await as(dm, (run) => run('select end_transcript($1)', id));

  // Play it back. `since` is when the last one agreed, or null while Mage waits.
  const answers = new Map(), chronicle = new Set(players), sent = new Map(), written = [];
  let since = null, times = 0, late = 0;
  for (const { kind, who, what, f } of await q('select kind,who,what,f::float from race_log order by n')) {
    if (kind === 'sent') { assert.ok(since !== null && f > since, `sent while someone had not agreed: ${f}, agreed ${since}`); sent.set(what, times); continue; }
    if (kind === 'saved') { if (sent.get(what) === times) written.push(what); else late++; continue; }
    if (kind === 'answer') answers.set(who, what); else if (kind === 'absent') answers.set(who, 'absent');
    else { chronicle[kind === 'left' ? 'delete' : 'add'](who); answers.delete(who); }
    const all = [...chronicle].every((u) => ['yes', 'away', 'absent'].includes(answers.get(u)));
    if (all && since === null) since = f; else if (!all && since !== null) { since = null; times++; }
  }
  const lines = (await q('select span_id from transcript_lines')).map((l) => l.span_id);
  assert.deepEqual(lines.sort(), written.sort(), 'exactly the lines that nobody stopped are written down');
  assert.ok(lines.length > 30 && times > 20 && late > 0, `${lines.length} lines, ${times} times withdrawn, ${late} on their way`);
  console.log('Passed:', lines.length, 'lines written down with everyone\'s yes, someone withdrew', times, 'times,', late, 'lines on their way were dropped');
  await q('drop table race_log'); await q('delete from auth.users where id=any($1)', ids); await pool.end();
} catch (e) { console.error(e); process.exit(1); }
