-- Rules of migration 036: only the DM who made them reads enemies and fights.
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
\set other '00000000-0000-4000-8000-00000000000d'
\set s '00000000-0000-4000-8000-0000000000aa'
\set s2 '00000000-0000-4000-8000-0000000000bb'
\set thug '00000000-0000-4000-8000-0000000000e1'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'other');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'other','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA'),(:'s2',:'other','Else');
insert into session_members(session_id,player_id) values(:'s',:'ada');
create function pg_temp.enemy(dm uuid,s uuid,sheet jsonb default '{}') returns void language sql as $$
  insert into dm_enemies(dm_id,session_id,edition_id,sheet) values(dm,s,'mage-ascension-2e',sheet) $$;
create function pg_temp.seen() returns text language sql as $$
  select (select count(*) from dm_enemies)||' '||(select count(*) from dm_combats) $$;

set local role authenticated;
select pg_temp.me(:'dm');
insert into dm_enemies(id,dm_id,edition_id,sheet) values(:'thug',:'dm','mage-ascension-2e','{"identity":{"name":"Thug"}}');
select pg_temp.enemy(:'dm',:'s');
insert into dm_combats(id,dm_id,round,turn,initiative) values(:'s',:'dm',2,:'thug','{"x":4}');
insert into dm_enemies(id,dm_id,session_id,edition_id,sheet,fight,removed) values(:'thug',:'dm',null,'mage-ascension-2e','{"changed":true}','{}',false)
  on conflict(id) do update set dm_id=excluded.dm_id,session_id=excluded.session_id,edition_id=excluded.edition_id,sheet=excluded.sheet,fight=excluded.fight,removed=excluded.removed;
select pg_temp.is('a second save changes the same enemy',(select sheet->>'changed' from dm_enemies where id=:'thug'),'true');
select pg_temp.is('the DM reads the library and the fight',pg_temp.seen(),'2 1');
select pg_temp.fails(format('select pg_temp.enemy(%L,%L)',:'dm',:'s2'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.enemy(%L,null)',:'other'),'%row-level security%');
select pg_temp.fails(format('insert into dm_combats(id,dm_id) values(%L,%L)',:'s2',:'dm'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.enemy(%L,null,%L)',:'dm','[]'),'%check constraint%');
select pg_temp.fails('update dm_enemies set created_at=now()','%permission denied%');

select pg_temp.me(:'ada'); select pg_temp.is('a player reads nothing',pg_temp.seen(),'0 0');
select pg_temp.fails(format('select pg_temp.enemy(%L,%L)',:'ada',:'s'),'%row-level security%');
update dm_enemies set removed=true; delete from dm_enemies; delete from dm_combats;
select pg_temp.me(:'other'); select pg_temp.is('nor another DM',pg_temp.seen(),'0 0');
-- Taking over the id of another DM's enemy or fight fails.
select pg_temp.fails(format('insert into dm_enemies(id,dm_id,edition_id,sheet) values(%L,%L,''x'',''{}'') on conflict(id) do update set dm_id=excluded.dm_id',:'thug',:'other'),'%row-level security%');
select pg_temp.me(:'dm'); select pg_temp.is('and nothing was changed',(select count(*)::int from dm_enemies where not removed),2);

reset role;
select pg_temp.is('signed-out visitors read nothing',has_table_privilege('anon','public.dm_enemies','select') or has_table_privilege('anon','public.dm_combats','select'),false);
select pg_temp.is('both are live',(select count(*)::int from pg_publication_tables where pubname='supabase_realtime' and tablename in ('dm_enemies','dm_combats')),2);
delete from game_sessions where id=:'s'; select pg_temp.is('the library outlives a chronicle, the fight does not',pg_temp.seen(),'1 0');
delete from profiles where id=:'dm'; select pg_temp.is('and goes with the account',pg_temp.seen(),'0 0');
rollback;
\echo enemy rules hold
