-- Rules of migration 038: who writes about the people on the charts, and what players read.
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
  (:'ca',:'s',:'ada','Aria','aria','mage-ascension-2e',1,'{"identity":{"name":"Aria"},"page4":{"cabal":{"members":[
    {"id":"m1","name":"Marcus","x":1,"y":1},{"id":"m2","name":"Traitor","x":2,"y":2}],"links":[],
    "notes":[{"name":"Marcus","bio":"Runs the docks","log":[{"id":"e1","at":"2026-12-01T10:00:00.000Z","text":"Paid me"},{"id":"e2","at":"2026-12-02T10:00:00.000Z","text":"Lied"}]},
      {"name":"Traitor","bio":"Sells us out","log":"broken"},{"name":"Aria","bio":"","log":[]},7]}}}'),
  (:'cb',:'s',:'bo','Bran','bran','mage-ascension-2e',1,'{"identity":{"name":"Bran"},"page4":{"cabal":{"members":[{"id":"n1","name":" marcus","x":1,"y":1}],"links":[],"notes":"broken"}}}');
create function pg_temp.texts() returns text language sql as $$
  select string_agg((x->>'by')||':'||(x->>'text'),'|' order by x->>'text') from jsonb_array_elements(people_notes('00000000-0000-4000-8000-0000000000aa')) x $$;
create function pg_temp.write(p text,k text,c text,on_ boolean) returns void language sql as $$
  insert into dm_people_notes(session_id,person,kind,content,shown) values('00000000-0000-4000-8000-0000000000aa',p,k,c,on_) $$;

set local role authenticated;
select pg_temp.me(:'dm');
select pg_temp.write('Marcus','bio','Secretly a vampire',false),pg_temp.write('MARCUS','event','Seen at the opera',true),
  pg_temp.write('Traitor','event','Left the city',true),pg_temp.write('Marcus','event','  ',true);
select pg_temp.fails('select pg_temp.write(''  '',''bio'',''x'',true)','%violates check%');
select pg_temp.fails('update dm_people_notes set kind=''bio''','permission denied%');

-- ── What the DM writes ──
select pg_temp.me(:'other'); select pg_temp.is('another DM reads nothing',(select count(*)::int from dm_people_notes),0);
select pg_temp.fails('select pg_temp.write(''Marcus'',''bio'',''x'',true)','%row-level security%');
select pg_temp.fails('select pg_temp.texts()','You are not in this chronicle');
select pg_temp.me(:'bo'); select pg_temp.is('players do not read the table',(select count(*)::int from dm_people_notes),0);
select pg_temp.fails('select pg_temp.write(''Marcus'',''bio'',''x'',true)','%row-level security%');
delete from dm_people_notes; update dm_people_notes set shown=true;
select pg_temp.is('only shown words about people Bo knows',pg_temp.texts(),':Seen at the opera');
select pg_temp.me(:'ada'); select pg_temp.is('Ada has both on her chart',pg_temp.texts(),':Left the city|:Seen at the opera');

-- ── What players write ──
select pg_temp.fails(format('insert into map_shown values(%L,%L,%L,%L)',:'s',:'ca','aria','!event:e2'),'%row-level security%');
select pg_temp.me(:'dm'); insert into map_shown values(:'s',:'ca','aria','!event:e1'),(:'s',:'ca','aria','!bio:marcus'),(:'s',:'ca','aria','!bio:traitor');
select pg_temp.is('choices about words are not on the map',relationship_map(:'s'),'{"people":[],"links":[]}'::jsonb);
select pg_temp.me(:'bo'); select pg_temp.is('Bo reads what the DM shows',pg_temp.texts(),'Aria:Paid me|Aria:Runs the docks|:Seen at the opera');
select pg_temp.me(:'ada'); select pg_temp.is('nobody gets their own words back',pg_temp.texts(),':Left the city|:Seen at the opera');
select pg_temp.me(:'dm'); insert into map_shown values(:'s',:'ca','aria','m2');
select pg_temp.me(:'bo'); select pg_temp.is('someone on the map is known',pg_temp.texts(),':Left the city|Aria:Paid me|Aria:Runs the docks|:Seen at the opera|Aria:Sells us out');
select pg_temp.me(:'dm'); update characters set source_char_id=source_char_id where false; delete from map_shown;
select pg_temp.me(:'bo'); select pg_temp.is('hidden again',pg_temp.texts(),':Seen at the opera');
reset role;
select pg_temp.is('who may call it',(select string_agg(r,' ' order by r) from unnest(array['anon','authenticated']) r where has_function_privilege(r,'public.people_notes(uuid)','execute')),'authenticated');
delete from game_sessions where id=:'s'; select pg_temp.is('gone with the chronicle',(select count(*)::int from dm_people_notes),0);
rollback;
\echo people notes rules hold
