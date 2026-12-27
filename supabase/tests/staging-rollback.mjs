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
// Local recovery exercise. No external connection or live rollback commands.
const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
const preflight = read('./staging-preflight.sql');
async function upgrade(db) {
  for (const migration of ['015_vault_revisions','016_session_revisions'])
    await db.exec(read('../migrations/'+migration+'.sql'));
  const {rows} = await db.query(preflight);
  assert.equal(rows.length,12);
  assert.deepEqual(rows.filter(x => !x.passed), []);
}
const snapshot = async db => (await db.query(
  'select player_id,char_id,name,sheet,edition_id,schema_version,client_updated_at from player_characters'
)).rows;
let db=await init();
try {
  for (const migration of ['012_character_editions','013_inventory_offers','014_second_edition_inventory'])
    await db.exec(read('../migrations/'+migration+'.sql'));
  const uid=crypto.randomUUID();
  await db.query('insert into auth.users values ($1)',[uid]);
  await db.query("insert into profiles(id,handle) values ($1,'Rehearsal')",[uid]);
  await db.query("insert into player_characters(player_id,char_id,name,sheet,edition_id,schema_version,client_updated_at) values ($1,'qa','Test',$2,'mage-ascension-2e',1,now())",[uid,{notes:'Before',gearCarried:['2 × Wand']}]);
  const before=await snapshot(db);
  assert.equal(before.length,1);
  const backup=await db.dumpDataDir();
  await upgrade(db);
  assert.deepEqual(await snapshot(db),before);
  await db.exec("update player_characters set sheet='{}'::jsonb");
  assert.notDeepEqual(await snapshot(db),before);
  await db.close();
  db=new PGlite({loadDataDir:backup,extensions:{pgcrypto}});
  assert.deepEqual(await snapshot(db),before);
  assert.equal((await db.query("select to_regprocedure('public.save_vault_character(jsonb,uuid)') is null as restored")).rows[0].restored,true);
  await upgrade(db);
  assert.deepEqual(await snapshot(db),before);
  console.log('PASS local snapshot restoration, upgrade replay and 12 staging checks');
} finally { await db.close(); }
