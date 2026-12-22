// Everyone taps at once: no deadlocks, and every item ends up in exactly one place.
// Disposable database with migrations up to 018 only. Needs the "pg" package:
//   DB=postgres://postgres@127.0.0.1/test node supabase/tests/loot-race.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { default: pg } = await import(createRequire(process.cwd() + '/').resolve('pg'));
const pool = new pg.Pool({ connectionString: process.env.DB, max: 24 });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
assert.equal((await q('select count(*)::int n from profiles'))[0].n, 0, 'Requires an empty database');
const errors = new Map();
async function as(uid, sql, args) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await c.query('set local role authenticated');
    const r = await c.query(sql, args);
    await c.query('commit');
    return r.rows;
  } catch (e) {
    await c.query('rollback');
    errors.set(e.code + ' ' + e.message, (errors.get(e.code + ' ' + e.message) || 0) + 1);
    // A deliberate refusal is P0001. Anything else, such as a deadlock, is a bug.
    if (e.code !== 'P0001') throw e;
  } finally { c.release(); }
}
const dm = randomUUID(), s = randomUUID(), players = Array.from({ length: 4 }, () => randomUUID());
const any = list => list[Math.floor(Math.random() * list.length)];
const targets = {};
try {
  for (const u of [dm, ...players]) {
    await q('insert into auth.users(id) values($1)', [u]);
    await q("insert into profiles(id,handle) values($1,'QA')", [u]);
  }
  await q("insert into game_sessions(id,dm_id,name) values($1,$2,'QA')", [s, dm]);
  for (const u of players) {
    const sheet = { equipmentOwned: [''], xpLog: [] };
    await q('insert into session_members(session_id,player_id) values($1,$2)', [s, u]);
    await q("insert into player_characters(player_id,char_id,name,sheet,client_updated_at,edition_id,schema_version) values($1,'m','QA',$2,now(),'mage-ascension-2e',1)", [u, sheet]);
    const [row] = await q("insert into characters(session_id,player_id,name,sheet,source_char_id,edition_id,schema_version) values($1,$2,'QA',$3,'m','mage-ascension-2e',1) returning id", [s, u, sheet]);
    targets[row.id] = 'm';
  }
  let delivered = 0, withdrawn = 0;
  for (let round = 0; round < 40; round++) {
    const names = ['A', 'B', 'C'].map(n => n + round);
    const ids = [];
    for (const n of names) ids.push((await as(dm, "insert into reward_library(session_id,kind,item) values($1,'item',$2) returning id", [s, n]))[0].id);
    const request = randomUUID();
    const opened = await Promise.all([1, 2].map(() => as(dm, 'select open_loot($1,$2,$3,$4) id', [s, request, ids, targets])));
    assert.equal(opened[0][0].id, opened[1][0].id, 'A repeated request opens one offer');
    const offer = opened[0][0].id;
    await Promise.all(players.map(p => as(p, 'select touch_presence()')));
    const items = (await q('select id from loot_items where offer_id=$1', [offer])).map(i => i.id);
    const view = async p => (await as(p, 'select my_loot() v'))[0].v.find(o => o.id === offer);
    await Promise.all(players.flatMap(p => items.map(i => as(p, 'select claim_loot($1,$2)', [i, p]))));
    // Half the rounds settle; the rest race a withdrawal as well.
    for (let turn = 0; turn < 6; turn++) {
      const seen = await view(any(players));
      if (seen.status !== 'open') break;
      await Promise.all([
        ...players.map(p => as(p, 'select answer_loot($1,$2,$3)', [offer, seen.allocation, turn > 2 || Math.random() > 0.3])),
        ...players.map(p => view(p)),
        ...(turn < 3 ? [as(any(players), 'select claim_loot($1,null)', [any(items)]), as(any(players), 'select claim_loot($1,$2)', [any(items), any(players)])] : []),
        as(dm, "select send_rewards($1,$2,$3,'xp',1,'','race')", [s, randomUUID(), targets]),
        as(dm, 'select dm_loot($1)', [s]),
        ...(round % 2 && turn > 1 ? [as(dm, 'select withdraw_loot($1)', [offer])] : []),
      ]);
      for (const p of players) for (const i of (await view(p)).items.filter(i => !i.holder)) await as(p, 'select claim_loot($1,$2)', [i.id, p]);
    }
    await as(dm, 'select withdraw_loot($1)', [offer]);
    const [{ status }] = await q('select status from loot_offers where id=$1', [offer]);
    status === 'delivered' ? delivered++ : withdrawn++;
    const kept = (await q('select item from reward_library')).map(r => r.item);
    const vaults = (await q("select jsonb_array_elements_text(sheet->'equipmentOwned') v from player_characters")).map(r => r.v);
    const shared = (await q("select jsonb_array_elements_text(sheet->'equipmentOwned') v from characters")).map(r => r.v);
    for (const n of names) for (const where of [vaults, shared]) {
      assert.equal([...kept, ...where].filter(v => v === n).length, 1, n + ' is in one place');
      assert.equal(kept.includes(n), status === 'withdrawn');
    }
    await q('delete from reward_library');
  }
  assert.ok(delivered > 5 && withdrawn > 0, 'Both endings were tried');
  console.log('PASS', { delivered, withdrawn }, Object.fromEntries(errors));
} finally {
  await q('delete from auth.users');
  await pool.end();
}
