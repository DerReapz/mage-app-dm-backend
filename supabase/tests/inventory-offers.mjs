// In-memory only. Run with @electric-sql/pglite 0.6.3 installed.
import {PGlite} from '@electric-sql/pglite'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {readFileSync} from 'node:fs'
async function init(){
 const pg=new PGlite({extensions:{pgcrypto}});
 const exec=async(sql)=>{try{return await pg.exec(sql)}catch(e){console.error('DB ERROR',e.message,String(e.position),sql.slice(e.position-50,Number(e.position)+150));process.exit(1)}}
 await exec(`create schema auth;create role authenticated nologin;create role anon nologin;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
 create schema storage; create table storage.buckets(id text primary key,name text,public boolean);create table storage.objects(bucket_id text,name text);
 create publication supabase_realtime;`)
 await exec(readFileSync(new URL('../schema.sql', import.meta.url),'utf8'))
 await exec("grant usage on schema auth,public to authenticated; grant select,update,insert,delete on all tables in schema public to authenticated;")
 return pg
}


import assert from 'node:assert/strict';
// Run once per edition pairing. Each invocation uses a fresh database.
const pairing = process.argv[2] ?? 'legacy-to-2e';
const secondEditionRoles = new Map([
  ['legacy-to-2e', ['recipient']],
  ['2e-to-legacy', ['sender']],
  ['2e-to-2e', ['sender', 'recipient']],
]);
if (!secondEditionRoles.has(pairing)) throw new Error('Unknown inventory test pairing');
const roles = secondEditionRoles.get(pairing);
console.log('Inventory test', pairing);
const db=await init();
try {
const q=async(sql,...args)=>(await db.query(sql,args)).rows;
const one=async(...args)=>Object.values((await q(...args))[0])[0];
const login=async id=>{await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",id);await db.exec('set role authenticated')};
for(const f of ['012_character_editions','013_inventory_offers','013_inventory_offers','014_second_edition_inventory','014_second_edition_inventory'])await db.exec(readFileSync(new URL('../migrations/'+f+'.sql', import.meta.url),'utf8'));
const [dm,a,b,c]=Array.from({length:4},()=>crypto.randomUUID());
for(const id of [dm,a,b,c]){await q('insert into auth.users values ($1)',id);await q("insert into profiles(id,handle) values ($1,'QA')",id)}
const s=await one("insert into game_sessions(dm_id,name) values ($1,'Test') returning id",dm);
const base={gearCarried:['5 × Potion','Key'],equipmentOwned:['Potion'],notes:'private'};
let peer;
for(const id of [a,b]){
 await q('insert into session_members(session_id,player_id) values ($1,$2)',s,id);
 await q("insert into player_characters(player_id,char_id,name,sheet,client_updated_at,edition_id,schema_version) values ($1,'mage','Test',$2,now(),'mage-ascension-unconfirmed',1)",id,base);
 peer=await one("insert into characters(session_id,player_id,name,sheet,source_char_id,edition_id,schema_version) values ($1,$2,'Test',$3,'mage','mage-ascension-unconfirmed',1) returning id",s,id,{...base,notes:'shared'});
}
for (const table of ['characters','player_characters']) {
  for (const role of roles) {
    await q('update '+table+" set edition_id='mage-ascension-2e' where player_id=$1",role === 'sender' ? a : b);
  }
}
// Upgrade populated rows twice, then use the same roles as deployed clients.
const migration = readFileSync(new URL('../migrations/015_vault_revisions.sql', import.meta.url),'utf8');
await db.exec(migration);
await login(a);
const revision = () => one("select vault_revision from player_characters where char_id='mage'");
const first = await revision();
await db.exec('reset role');
await db.exec(migration);
const sessionMigration = readFileSync(new URL('../migrations/016_session_revisions.sql', import.meta.url),'utf8');
await db.exec(sessionMigration);
await db.exec(sessionMigration);
await login(a);
assert.ok(first);
assert.equal(await revision(), first);
const save = (row, expected) => one('select save_vault_character($1,$2)',row,expected);
const remove = expected => one("select delete_vault_character($1,'draft',$2)",a,expected);
const draft = {player_id:a,char_id:'draft',name:'Test',sheet:base,client_updated_at:'2026-01-01T16:00Z'};
const start = await save(draft,null);
assert.equal(await save(draft,start),start);
const changed = {...draft,sheet:{...base,notes:'Device B'}};
const latest = await save(changed,start);
assert.notEqual(latest,start);
await assert.rejects(save({...draft,client_updated_at:'2099-01-01'},start),/Vault conflict/);
await assert.rejects(save(draft,null),/Vault conflict/);
await assert.rejects(remove(start),/Vault conflict/);
await assert.rejects(q('update player_characters set sheet=$1',base),/permission denied/);
await assert.rejects(q('delete from player_characters'),/permission denied/);
await login(b);
await assert.rejects(save(draft,latest),/Wrong vault owner/);
await assert.rejects(remove(latest),/Vault conflict/);
await login(a);
assert.deepEqual(await one("select sheet from player_characters where char_id='draft'"),changed.sheet);
assert.equal(await remove(latest),true);
await assert.rejects(save(draft,latest),/Vault conflict/);
console.log('PASS vault upgrade, insert, no-op, stale saves, legacy writes, owner and delete checks');
// The original player upserts only these four columns on connect.
const passive = (session = s) => q(`insert into characters(session_id, player_id, name, sheet)
  values ($1, $2, 'Legacy Ada', $3)
  on conflict(session_id, player_id) do update set name=excluded.name, sheet=excluded.sheet`,session,b,base);
await db.exec('reset role');
const other = await one("insert into game_sessions(dm_id,name) values ($1,'Legacy only') returning id",dm);
await q('insert into session_members(session_id,player_id) values ($1,$2)',other,b);
await login(b);
await passive(other);
const original = await one('select session_revision from characters where session_id=$1',other);
await passive(other);
const [untagged] = await q('select * from characters where session_id=$1',other);
assert.notEqual(untagged.session_revision,original);
assert.equal(untagged.edition_id,null);
assert.deepEqual(untagged.sheet,base);
await q("update characters set source_char_id='old',edition_id='mage-ascension-unconfirmed',schema_version=1,expected_session_revision=$1 where session_id=$2",untagged.session_revision,other);
await assert.rejects(passive(other), /Shared character changed/);
await q('delete from characters where session_id=$1',other);
console.log('PASS legacy-only insert, repeat upsert, guarded upgrade and leave');
const shared = async () => (await q('select * from characters where session_id=$1 and player_id=$2',s,b))[0];
const second = await shared();
assert.equal(second.edition_id,roles.includes('recipient') ? 'mage-ascension-2e' : 'mage-ascension-unconfirmed');
await assert.rejects(passive(), /Shared character changed/);
await assert.rejects(q('update characters set source_char_id=null,expected_session_revision=session_revision'), /requires a source/);
await assert.rejects(q('update characters set source_char_id=null,edition_id=null,schema_version=null'), /Shared character changed/);
assert.deepEqual(await shared(),second);
const switchTo = (row,expected) => q(`update characters set name=$1,sheet=$2,source_char_id=$3,
  edition_id=$4,schema_version=$5,expected_session_revision=$6 where session_id=$7 and player_id=$8
  and session_revision=$6 returning *`,row.name,row.sheet,row.source_char_id,row.edition_id,row.schema_version,expected,s,b);
const alternate = { ...second, name:'Other Mage', sheet:base, source_char_id:'other',
  edition_id:roles.includes('recipient') ? 'mage-ascension-unconfirmed' : 'mage-ascension-2e' };
const [old] = await switchTo(alternate,second.session_revision);
assert.equal(old.expected_session_revision,null);
assert.notEqual(old.session_revision,second.session_revision);
assert.equal((await switchTo(second,second.session_revision)).length,0);
const [restored] = await switchTo(second,old.session_revision);
for (const key of ['name','sheet','source_char_id','edition_id','schema_version']) assert.deepEqual(restored[key],second[key]);
await login(a);
assert.equal((await switchTo(alternate,restored.session_revision)).length,0);
console.log('PASS legacy overwrite blocked, metadata, stale switch and owner checks');

const send=(slot=0,raw='5 × Potion',count=3)=>one("select offer_inventory('mage',$1,'gearCarried',$2,$3,$4)",peer,slot,raw,count);
const reply=(id,action)=>one('select resolve_inventory($1,$2)',id,action);
const sheet=()=>one('select sheet from player_characters');
await login(c);await assert.rejects(send());await login(a);await assert.rejects(send(0,'5 × Potion',6));
let id=await send();assert.deepEqual(await sheet(),base);await assert.rejects(send());await assert.rejects(reply(id,'accept'));
await login(c);assert.equal((await q('select * from inventory_offers')).length,0);await assert.rejects(reply(id,'accept'));
await login(b);assert.deepEqual(await sheet(),base);assert.equal(await reply(id,'decline'),'declined');assert.equal(await reply(id,'accept'),'declined');assert.deepEqual(await sheet(),base);
await login(a);id=await send();assert.equal(await reply(id,'cancel'),'cancelled');
// A sender goes offline with an outstanding offer and a queued backup.
// The recipient accepts twice before that sender reconnects.
id = await send();
const [offline] = await q("select * from player_characters where char_id='mage'");
const [beforeShare] = await q("select * from characters where session_id=$1 and player_id=$2",s,a);
await login(b);
for (let i=0; i<2; i++) assert.equal(await reply(id,'accept'),'accepted');
const transferred = await shared();
assert.notEqual(transferred.session_revision,restored.session_revision);
await login(b);
await assert.rejects(passive(), /Shared character changed/);
assert.equal((await switchTo(alternate,restored.session_revision)).length,0);
assert.deepEqual(await shared(),transferred);
assert.deepEqual((await sheet()).equipmentOwned,['4 × Potion']);await assert.rejects(q('update player_characters set sheet=$1',base));
await login(a);assert.equal((await sheet()).gearCarried[0],'2 × Potion');
assert.notEqual(await revision(),first);
const settled = await sheet();
await assert.rejects(save(offline,offline.vault_revision),/Vault conflict/);
await assert.rejects(q("update characters set sheet=$1, expected_session_revision=$2 where id=$3",
  beforeShare.sheet,beforeShare.session_revision,beforeShare.id),/Shared character changed/);
assert.deepEqual(await sheet(),settled);
assert.deepEqual(await one("select sheet->'gearCarried' from characters where id=$1",beforeShare.id),settled.gearCarried);
assert.equal(offline.edition_id,roles.includes('sender') ? 'mage-ascension-2e' : 'mage-ascension-unconfirmed');
assert.equal(settled.inventoryRevision,id);
assert.equal(transferred.sheet.inventoryRevision,id);
await login(b);
assert.equal(await reply(id,'accept'),'accepted');
assert.deepEqual((await sheet()).equipmentOwned,['4 × Potion']);
await login(a);
assert.deepEqual(await sheet(),settled);
console.log('PASS offline sender, stale vault and session saves, matching transfer IDs and reconnect replay');
await assert.rejects(q("select save_vault_character(jsonb_set(to_jsonb(v),'{sheet}',$1),vault_revision) from player_characters v",base),/Vault conflict/);
id=await send(1,'Key',1);await login(b);assert.equal(await reply(id,'accept'),'accepted');
assert.deepEqual((await sheet()).equipmentOwned,['4 × Potion','Key']);await login(a);assert.deepEqual((await sheet()).gearCarried,['2 × Potion','']);
id=await send(0,'2 × Potion',2);await q("select save_vault_character(jsonb_set(to_jsonb(v),'{sheet,gearCarried,0}',to_jsonb('Changed'::text)),vault_revision) from player_characters v");
await login(b);assert.equal(await reply(id,'accept'),'stale');assert.deepEqual((await sheet()).equipmentOwned,['4 × Potion','Key']);
await login(dm);assert.equal((await q('select * from inventory_offers')).length,5);
assert.equal((await q("select * from characters where sheet->>'notes'='shared'")).length,2);
console.log('PASS transfer permissions, pending, decline, cancel, partial, replay, stale backup, whole, stale item, history and private notes');
} catch(e){console.log(e.message,e.where,e.position);process.exitCode=1}finally{await db.close()}
