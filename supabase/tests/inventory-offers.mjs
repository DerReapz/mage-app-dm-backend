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
 create schema storage; create table storage.buckets(id text primary key,name text,public boolean);create table storage.objects(bucket_id text);
 create publication supabase_realtime;`)
 await exec(readFileSync(new URL('../schema.sql', import.meta.url),'utf8'))
 await exec("grant usage on schema auth,public to authenticated; grant select,update,insert,delete on all tables in schema public to authenticated;")
 return pg
}


import assert from 'node:assert/strict';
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
  await q('update '+table+" set edition_id='mage-ascension-2e' where player_id=$1",b);
}
const send=(slot=0,raw='5 × Potion',count=3)=>one("select offer_inventory('mage',$1,'gearCarried',$2,$3,$4)",peer,slot,raw,count);
const reply=(id,action)=>one('select resolve_inventory($1,$2)',id,action);
const sheet=()=>one('select sheet from player_characters');
await login(c);await assert.rejects(send());await login(a);await assert.rejects(send(0,'5 × Potion',6));
let id=await send();assert.deepEqual(await sheet(),base);await assert.rejects(send());await assert.rejects(reply(id,'accept'));
await login(c);assert.equal((await q('select * from inventory_offers')).length,0);await assert.rejects(reply(id,'accept'));
await login(b);assert.deepEqual(await sheet(),base);assert.equal(await reply(id,'decline'),'declined');assert.equal(await reply(id,'accept'),'declined');assert.deepEqual(await sheet(),base);
await login(a);id=await send();assert.equal(await reply(id,'cancel'),'cancelled');
id=await send();await login(b);for(let i=0;i<2;i++)assert.equal(await reply(id,'accept'),'accepted');
assert.deepEqual((await sheet()).equipmentOwned,['4 × Potion']);await assert.rejects(q('update player_characters set sheet=$1',base));
await login(a);assert.equal((await sheet()).gearCarried[0],'2 × Potion');
id=await send(1,'Key',1);await login(b);assert.equal(await reply(id,'accept'),'accepted');
assert.deepEqual((await sheet()).equipmentOwned,['4 × Potion','Key']);await login(a);assert.deepEqual((await sheet()).gearCarried,['2 × Potion','']);
id=await send(0,'2 × Potion',2);await q("update player_characters set sheet=jsonb_set(sheet,'{gearCarried,0}',to_jsonb('Changed'::text))");
await login(b);assert.equal(await reply(id,'accept'),'stale');assert.deepEqual((await sheet()).equipmentOwned,['4 × Potion','Key']);
await login(dm);assert.equal((await q('select * from inventory_offers')).length,5);
assert.equal((await q("select * from characters where sheet->>'notes'='shared'")).length,2);
console.log('PASS transfer permissions, pending, decline, cancel, partial, replay, stale backup, whole, stale item, history and private notes');
} catch(e){console.log(e.message,e.where,e.position);process.exitCode=1}finally{await db.close()}
