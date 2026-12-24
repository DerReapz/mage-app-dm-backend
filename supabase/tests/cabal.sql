-- Rules of migration 022: who may change a chart, and what players can read of the map.
-- Disposable, empty database only. Rolls everything back.
\set ON_ERROR_STOP on
begin;
do $$ begin if exists(select from public.profiles) then raise exception 'Requires an empty database'; end if; end $$;
create function pg_temp.me(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub',p::text,true) $$;
create function pg_temp.is(what text,got anyelement,want anyelement) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '%: expected %, got %',what,want,got; end if; end $$;
create function pg_temp.fails(q text,want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm not like want then raise exception 'Expected "%", got "%"',want,sqlerrm; end if; return; end;
  raise exception 'Should fail: %',q;
end $$;
\set dm '00000000-0000-4000-8000-00000000000a'
\set ada '00000000-0000-4000-8000-00000000000b'
\set bo '00000000-0000-4000-8000-00000000000c'
\set other '00000000-0000-4000-8000-00000000000d'
\set s '00000000-0000-4000-8000-0000000000aa'
\set s2 '00000000-0000-4000-8000-0000000000bb'
\set ca '00000000-0000-4000-8000-0000000000ca'
\set cb '00000000-0000-4000-8000-0000000000cb'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'bo'),(:'other');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'bo','Bo'),(:'other','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA'),(:'s2',:'other','Else');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo');
insert into characters(id,session_id,player_id,name,source_char_id,edition_id,schema_version,sheet) values
  (:'ca',:'s',:'ada','Aria','aria','mage-ascension-2e',1,'{"identity":{"name":"Aria"},"notes":"secret notes","page4":{"cabal":{"members":[
    {"id":"m1","name":"Marcus","x":1,"y":1},{"id":"m2","name":"Traitor","x":2,"y":2}],"links":[{"id":"l1","from":"m1","to":"m2","label":"Pays"}]}}}'),
  (:'cb',:'s',:'bo','Bran','bran','mage-ascension-2e',1,'{"identity":{"name":"Bran"},"page4":{"cabal":{"members":"broken"}}}');
create function pg_temp.edit(c uuid,s uuid,p uuid,source text) returns void language sql as $$
  insert into cabal_edits(session_id,character_id,player_id,source_id,patch) values(s,c,p,source,'{"members":{"m1":{"x":5}},"links":{}}') $$;
create function pg_temp.edits() returns integer language sql as $$ select count(*)::int from cabal_edits $$;
create function pg_temp.map() returns jsonb language sql as $$ select relationship_map('00000000-0000-4000-8000-0000000000aa') $$;
create function pg_temp.names() returns text language sql as $$ select string_agg(x->>'name',',' order by x->>'name') from jsonb_array_elements(pg_temp.map()->'people') x $$;
create function pg_temp.lines() returns integer language sql as $$ select jsonb_array_length(pg_temp.map()->'links') $$;

set local role authenticated;
-- ── The DM's changes ──
select pg_temp.me(:'dm'); select pg_temp.edit(:'ca',:'s',:'ada','aria');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L,%L)',:'ca',:'s',:'bo','aria'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L,%L)',:'ca',:'s',:'ada','another'),'%row-level security%');
select pg_temp.me(:'other');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L,%L)',:'ca',:'s',:'ada','aria'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L,%L)',:'ca',:'s2',:'ada','aria'),'%row-level security%');
select pg_temp.is('another DM reads no changes',pg_temp.edits(),0);
select pg_temp.me(:'bo'); select pg_temp.is('another player reads no changes',pg_temp.edits(),0);
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L,%L)',:'cb',:'s',:'bo','bran'),'%row-level security%');
delete from cabal_edits;
select pg_temp.me(:'dm'); select pg_temp.is('another player cannot remove changes',pg_temp.edits(),1);
delete from cabal_edits; select pg_temp.is('nor can the DM',pg_temp.edits(),1);
select pg_temp.fails('update cabal_edits set patch=''{}''','%permission denied%');
select pg_temp.me(:'ada'); select pg_temp.is('the player reads the change',pg_temp.edits(),1);
delete from cabal_edits; select pg_temp.is('and removes it',pg_temp.edits(),0);

-- ── What players see ──
select pg_temp.is('everything starts hidden',pg_temp.map(),'{"people":[],"links":[]}'::jsonb);
select pg_temp.fails(format('insert into map_shown values(%L,%L,%L,%L)',:'s',:'ca','aria','m2'),'%row-level security%');
select pg_temp.me(:'dm'); insert into map_shown values(:'s',:'ca','aria','m1'),(:'s',:'ca','aria','l1'),(:'s',:'cb','bran',''),(:'s',:'cb','bran','x');
select pg_temp.me(:'bo');
select pg_temp.is('only what was chosen',pg_temp.names(),'Bran,Marcus');
select pg_temp.is('no line to someone hidden',pg_temp.lines(),0);
select pg_temp.is('players cannot read the choices',(select count(*)::int from map_shown),0);
select pg_temp.is('nothing else leaks',pg_temp.map()::text ~ 'Traitor|Pays|secret|m1|aria|0000ca',false);
select pg_temp.me(:'dm'); insert into map_shown values(:'s',:'ca','aria','m2'),(:'s',:'ca','aria','>m1');
select pg_temp.me(:'bo'); select pg_temp.is('the line appears with both people',pg_temp.lines(),1);
select pg_temp.me(:'dm'); insert into map_shown values(:'s',:'ca','aria','');
select pg_temp.me(:'bo'); select pg_temp.is('so does the line to the character',pg_temp.lines(),2);
select pg_temp.me(:'other'); select pg_temp.fails('select pg_temp.map()','You are not in this chronicle');
select pg_temp.fails(format('insert into map_shown values(%L,%L,%L,%L)',:'s2',:'ca','aria','m2'),'%row-level security%');
reset role;
select pg_temp.is('signed-out visitors cannot ask',has_function_privilege('anon','public.relationship_map(uuid)','execute'),false);
-- Another character of the same player starts hidden.
update characters set source_char_id='alt' where id=:'ca';
select pg_temp.me(:'bo'); select pg_temp.is('a new character is hidden',pg_temp.names(),'Bran');
delete from characters where id=:'ca'; select pg_temp.is('choices go with the character',(select count(*)::int from map_shown),2);
rollback;
\echo cabal rules hold
