// Simulates a table where every phone hears everyone, and measures how much speech
// migration 020 and the function's looking back credit to the right person.
// Disposable database with migrations up to 021 only. Needs Node 22.18 or later and
// the "pg" package. ONLY=music runs the cases with that word in their name:
//   DB=postgres://postgres@127.0.0.1/test node supabase/tests/speech-match.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { default: pg } = await import(createRequire(process.cwd() + '/').resolve('pg'));
globalThis.Deno = { env: { get: () => '' }, serve() {} };
const { review } = await import('../functions/transcribe/index.ts');
const pool = new pg.Pool({ connectionString: process.env.DB, max: 8 });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
assert.equal((await q("select count(*)::int n from profiles where handle<>'SIM'"))[0].n, 0, 'Requires an empty database');

function random(seed) { // mulberry32
  const next = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = (sd = 1) => sd * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, normal, between: (a, b) => a + (b - a) * next() };
}

// Levels in dB. Someone talking normally 30 cm from an average phone is -30.
// `teach` is how many people do not read their lines, or true for nobody.
function table({ seed, people, extra = 0, reach = [0.25, 0.6], echo = 1.6, minutes = 6, teach = true, overlap = 0.08, noise = -62, moved = false, dice = 0.03, music = 0, kept = false, plain = false, late = 0 }) {
  const r = random(seed), all = people + extra, frames = minutes * 240 + people * 42 + 40;
  const seat = Array.from({ length: all }, (_, i) => { const a = 2 * Math.PI * i / all + r.normal(0.1); return [1.1 * Math.cos(a), 0.7 * Math.sin(a)]; });
  const place = () => Array.from({ length: people }, (_, i) => { const d = r.between(...reach), a = Math.atan2(-seat[i][1], -seat[i][0]) + r.normal(0.6);
    return [seat[i][0] + d * Math.cos(a), seat[i][1] + d * Math.sin(a)]; });
  let phone = place(); const later = moved ? place() : phone;
  const gain = Array.from({ length: people }, () => r.normal(4)), voice = Array.from({ length: all }, () => r.normal(3.5));
  const floor = Array.from({ length: people }, () => noise + r.normal(2)), skew = Array.from({ length: people }, () => r.normal(0.3));
  const talk = []; let at = 8;
  if (teach !== false) for (let i = teach === true ? 0 : teach; i < people; i++) { // three short lines
    for (let k = 0; k < 3; k++, at += 11) talk.push({ who: i, from: at, to: at + 10, own: true });
    at += 9;
  }
  while (at < frames - 20) {
    const who = r.next() < 0.4 ? 0 : Math.floor(r.next() * all), last = talk.at(-1);
    if (last && last.who === who && r.next() < 0.5) continue;
    const length = Math.round(4 + 44 * r.next() ** 2);
    talk.push({ who, from: at, to: Math.min(at + length, frames - 5) });
    at += r.next() < overlap ? Math.round(length * r.between(0.3, 0.8)) : length + Math.round(r.between(0, 6));
  }
  const power = Array.from({ length: people }, (_, x) => Array.from({ length: frames }, () => 10 ** (floor[x] / 10)));
  const loudest = power.map((row) => row.map(() => [0, -1])); // whose voice is loudest there
  const add = (from, to, source, loud, turn, who = -1) => { for (let f = from; f <= to; f++) {
    const beat = loud + r.normal(4);
    phone = f > frames / 2 ? later : phone;
    for (let x = 0; x < people; x++) {
      const d = Math.max(0.15, Math.hypot(source[0] - phone[x][0], source[1] - phone[x][1]));
      const p = 10 ** ((-30 + gain[x] + beat + turn[x] + r.normal(1.2) + 10 * Math.log10(0.09 / (d * d) + 0.09 / (echo * echo))) / 10);
      power[x][f] += p; if (p > loudest[x][f][0]) loudest[x][f] = [p, who];
    } } };
  for (const t of talk) add(t.from, t.to, seat[t.who], voice[t.who] + r.normal(3), Array.from({ length: people }, () => r.normal(2)), t.who);
  for (let f = 0; f < frames; f++) if (r.next() < dice) add(f, f, [r.normal(0.6), r.normal(0.4)], r.normal(4), Array(people).fill(0));
  if (music) for (let f = 0, beat = 0, mr = random(seed + 777); f < frames; f++) { // alike on every phone, in dB above the noise
    beat = 0.7 * beat + mr.normal(2.5);
    for (let x = 0; x < people; x++) power[x][f] += 10 ** ((floor[x] + music + beat + mr.normal(1.2)) / 10);
  }
  const level = power.map((row, x) => row.map((_, f) => { // clocks disagree slightly
    const s = Math.max(-1, Math.min(1, skew[x])), o = f + Math.sign(s);
    return 10 * Math.log10(row[f] * (1 - Math.abs(s)) + (row[o] ?? row[f]) * Math.abs(s)); }));
  // Pitch in semitones: some voices are deep and some high, and it moves while talking.
  const pr = random(seed + 9999), base = Array.from({ length: all }, () => (pr.next() < 0.6 ? 12 : 21) + pr.normal(2.5)), tone = Array(frames).fill(null);
  for (const t of talk) { const turn = pr.normal(1.8); for (let f = t.from; f <= t.to; f++) if (pr.next() > 0.35)
    tone[f] = base[t.who] + turn + pr.normal(2) + (pr.next() < 0.05 ? (pr.next() < 0.5 ? -12 : 12) : 0); }
  // The 12 numbers that describe a sound. As in recorded meetings, one person strays by
  // 0.9 from moment to moment, and two people differ by 0.7 in each.
  const sr = random(seed + 5555), twelve = (sd) => Array.from({ length: 12 }, () => sr.normal(sd)), plus = (...l) => l[0].map((_, d) => l.reduce((a, b) => a + b[d], 0));
  const timbre = Array.from({ length: all }, () => twelve(0.48)), there = timbre.map((v) => Array.from({ length: people }, () => plus(v, twelve(0.12)))), word = Array.from({ length: frames }, () => twelve(0.85));
  const sound = loudest.map((row, x) => row.map(([, who], f) => plus(who < 0 ? twelve(1) : there[who][x], word[f], twelve(0.35)).map((v) => String.fromCharCode(Math.max(40, Math.min(120, 80 + Math.round(6 * v))))).join('')));
  const room = twelve(0.2); // the voices they have kept come from another room
  const known = kept ? timbre.slice(0, people).map((v, i) => ({ sound: plus(v, room, twelve(0.15)), pitch: base[i] + sr.normal(1) })) : [];
  return { talk, tone, level, floor, frames, people, all, sound, known, plain, late };
}

async function play(room) {
  const ids = Array.from({ length: room.people }, () => randomUUID()).sort(), session = randomUUID(), passes = [];
  for (const u of ids) { await q('insert into auth.users(id) values($1)', [u]); await q("insert into profiles(id,handle) values($1,'SIM')", [u]); }
  await q("insert into game_sessions(id,dm_id,name) values($1,$2,'SIM')", [session, ids[0]]); await q('insert into recording_dms values($1)', [ids[0]]);
  for (const u of ids.slice(1)) await q('insert into session_members(session_id,player_id) values($1,$2)', [session, u]);
  const c = await pool.connect(), as = async (u, sql, args) => { await c.query("select set_config('request.jwt.claim.sub',$1,false)", [u]); return (await c.query(sql, args)).rows[0]; };
  for (const [i, { sound, pitch }] of room.known.entries()) await q('insert into kept_voices values($1,$2,$3)', [ids[i], sound, pitch]);
  const { id } = await as(ids[0], 'select start_transcript($1) id', [session]), late = room.late && room.people - 1; // the last one is late
  for (const u of ids) passes.push(u === ids[late] && late ? null : (await as(u, 'select join_transcript($1) p', [id])).p);
  await q("update transcripts set started_at=started_at-interval '55 minutes' where id=$1", [id]);
  const start = Number((await q('update transcript_progress set decided=speech_frame((select started_at from transcripts where id=$1)) where transcript_id=$1 returning decided', [id]))[0].decided) + 4;
  await q('update transcript_members set upto=$2,since=$2 where transcript_id=$1', [id, start - 5]);
  let slowest = 0;
  for (let a = 0; a < room.frames; a += 12) for (let x = 0; x < room.people; x++) {
    if (!passes[x]) {
      if (a < room.late) continue;
      passes[x] = (await as(ids[x], 'select join_transcript($1) p', [id])).p;
      await q('update transcript_members set upto=$3,since=$3 where transcript_id=$1 and player_id=$2', [id, ids[x], start + a - 1]);
    }
    const groups = []; let group = null; // half a second before and after speech is reported too
    for (let f = a; f < Math.min(a + 12, room.frames); f++) {
      let loud = false; for (let k = f - 2; k <= f + 2; k++) loud ||= room.level[x][k] > room.floor[x] + 7;
      const own = room.talk.some((t) => t.own && t.who === x && f >= t.from - 2 && f <= t.to + 2);
      if (!loud) { group = null; continue; }
      if (!group || !!group.own !== own) groups.push(group = { f: start + f, v: [], p: [], ...(!room.plain && { s: '' }), ...(own && { own }) });
      group.v.push(Math.round(room.level[x][f] * 10) / 10);
      group.p.push(room.tone[f]);
      if (!room.plain) group.s += room.sound[x][f];
    }
    const t = performance.now(), { r } = (await c.query("select speech_tick($1,'on',$2,$3,$4) r", [passes[x], start + a + 11, room.floor[x], JSON.stringify(groups)])).rows[0];
    slowest = Math.max(slowest, performance.now() - t);
    for (const s of r.spans) { // as the function does
      const [{ a }] = await q('select speech_accept($1,$2) a', [passes[x], s.id]);
      if (a.look) {
        const [{ h }] = await q('select speech_heard($1) h', [id]), found = h.phones && review(h);
        if (found) await q('select speech_learned($1,$2,$3,$4,$5)', [id, h.upto, JSON.stringify(found.voices), JSON.stringify(found.sure), JSON.stringify(found.names)]);
      }
      if (a.state === 'go') await q("select speech_save($1,$2,'text')", [passes[x], s.id]);
    }
  }
  c.release();
  const spans = await q('select speaker,phone,from_f,to_f from transcript_spans where transcript_id=$1', [id]);
  // Score every frame in which exactly one person speaks.
  const count = { right: 0, wrong: 0, unknown: 0, missing: 0, stranger: 0, strangerNamed: 0, twice: 0, both: 0, bothHeard: 0, spans: spans.length, silent: 0 };
  // Lines that would come from silence.
  for (const s of spans) if (!room.talk.some((t) => start + t.from <= s.to_f && start + t.to >= s.from_f)) count.silent++;
  for (let f = 0; f < room.frames; f++) {
    const now = room.talk.filter((t) => f >= t.from && f <= t.to), on = spans.filter((s) => start + f >= s.from_f && start + f <= s.to_f);
    if (now.some((t) => t.own) || !now.length) continue;
    if (now.length > 1) { count.both++; if (now.every((t) => on.some((s) => s.speaker === ids[t.who]))) count.bothHeard++; continue; }
    const me = ids[now[0].who];
    if (!me) { count.stranger++; if (on.some((s) => s.speaker)) count.strangerNamed++; continue; }
    if (on.some((s) => s.speaker === me)) { count.right++; if (on.some((s) => s.speaker !== me)) count.twice++; }
    else if (on.some((s) => s.speaker)) count.wrong++; else count[on.length ? 'unknown' : 'missing']++;
  }
  await q('delete from auth.users where id=any($1)', [ids]);
  return { ...count, slowest };
}

const cases = {
  '3 people': { people: 3 }, '4 people': { people: 4 }, '6 people': { people: 6 },
  'phones far from owners': { people: 5, reach: [0.6, 0.9] }, 'echoing room': { people: 5, echo: 0.9 },
  'loud background': { people: 5, noise: -50 }, 'very loud background': { people: 5, noise: -46 },
  'phones moved halfway': { people: 5, moved: true }, 'talking over each other': { people: 5, overlap: 0.35 },
  'one person without a phone': { people: 4, extra: 1 }, '2 phones': { people: 2 }, 'background music': { people: 5, music: 8 },
  'voices kept from before': { people: 5, teach: false, kept: true }, 'voices kept, echoing room': { people: 5, teach: false, kept: true, echo: 0.9 },
  'one person does not read': { people: 5, teach: 1 }, 'nobody reads': { people: 5, teach: false },
  'one phone comes late': { people: 5, teach: false, kept: true, late: 480 },
  'version 2.4.0': { people: 5, plain: true }, 'version 2.4.0, nobody reads': { people: 5, plain: true, teach: false },
};
// A little below what it scored when written: percent of speech with the right name.
const least = { '3 people': 98, '4 people': 98, '6 people': 98, 'phones far from owners': 96, 'echoing room': 97, 'loud background': 96, 'very loud background': 90,
  'phones moved halfway': 97, 'talking over each other': 97, 'one person without a phone': 98, '2 phones': 98, 'background music': 97, 'voices kept from before': 95,
  'voices kept, echoing room': 94, 'one person does not read': 86, 'nobody reads': 85, 'one phone comes late': 85, 'version 2.4.0': 90, 'version 2.4.0, nobody reads': 75 };
// Percent of lines in which nobody spoke. The noises here are as loud as people and sound
// much like them. In recorded meetings with everyday noises it was 1 line in 75.
const most = ({ music, kept }) => music ? 15 : kept ? 11 : 6;
const runs = Number(process.env.RUNS || 6), jobs = [], sums = {};
for (const [name, options] of Object.entries(cases)) if (name.includes(process.env.ONLY || '')) for (let seed = 1; seed <= runs; seed++) jobs.push([name, { seed, ...options }]);
await Promise.all([1, 2, 3, 4].map(async () => {
  for (let job; (job = jobs.shift());) for (const [k, v] of Object.entries(await play(table(job[1])))) {
    const sum = sums[job[0]] ||= {};
    sum[k] = k === 'slowest' ? Math.max(sum[k] || 0, v) : (sum[k] || 0) + v;
  }
}));
let failed = false;
for (const [name, options] of Object.entries(cases)) {
  const sum = sums[name];
  if (!sum) continue;
  const heard = sum.right + sum.wrong + sum.unknown + sum.missing, pc = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '-';
  console.log(name.padEnd(28), 'right', pc(sum.right, heard), 'wrong', pc(sum.wrong, heard), 'unknown', pc(sum.unknown, heard), 'missing', pc(sum.missing, heard),
    'also credited to another', pc(sum.twice, heard), '| overlap: both kept', pc(sum.bothHeard, sum.both), '| no phone, but named', pc(sum.strangerNamed, sum.stranger), '| lines from silence', pc(sum.silent, sum.spans), '| slowest', sum.slowest.toFixed(0) + 'ms');
  if (100 * sum.right / heard < least[name] || 100 * sum.silent / sum.spans > most(options)) { failed = true; console.log('  ^ worse than before'); }
}
await pool.end();
if (failed) throw Error('Speaker matching got worse');
