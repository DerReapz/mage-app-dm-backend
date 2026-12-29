-- Rules of migration 037: the players of a chronicle read the turn order, and only its DM writes it.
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
insert into auth.users(id) values(:'dm'),(:'ada'),(:'other');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'other','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA'),(:'s2',:'other','Else');
insert into session_members(session_id,player_id) values(:'s',:'ada');
create function pg_temp.seen() returns int language sql as $$ select count(*)::int from fight_turns $$;

set local role authenticated;
select pg_temp.me(:'dm');
insert into fight_turns(id,dm_id,round,turn,line) values(:'s',:'dm',1,'x','[{"id":"x","name":"Thug"}]');
insert into fight_turns(id,dm_id,round,turn,line,removed) values(:'s',:'dm',2,'x','[{"id":"x","name":"Thug"}]',false)
  on conflict(id) do update set dm_id=excluded.dm_id,round=excluded.round,turn=excluded.turn,line=excluded.line,removed=excluded.removed;
select pg_temp.is('the DM writes the turn order',(select round from fight_turns),2);
select pg_temp.fails(format('insert into fight_turns(id,dm_id) values(%L,%L)',:'s2',:'dm'),'%row-level security%');
select pg_temp.fails('update fight_turns set line=''{}''','%check constraint%');

select pg_temp.me(:'ada'); select pg_temp.is('a player reads it',pg_temp.seen(),1);
update fight_turns set round=9; delete from fight_turns;
select pg_temp.is('and cannot change it',(select round from fight_turns),2);
select pg_temp.fails(format('insert into fight_turns(id,dm_id) values(%L,%L) on conflict(id) do update set dm_id=excluded.dm_id',:'s',:'ada'),'%row-level security%');
select pg_temp.is('nor read enemies',(select count(*)::int from dm_enemies),0);
select pg_temp.me(:'other'); select pg_temp.is('somebody else reads nothing',pg_temp.seen(),0);

reset role;
delete from session_members where player_id=:'ada';
set local role authenticated;
select pg_temp.me(:'ada'); select pg_temp.is('nor does a player who left',pg_temp.seen(),0);
reset role;
select pg_temp.is('signed-out visitors read nothing',has_table_privilege('anon','public.fight_turns','select'),false);
select pg_temp.is('it is live',(select count(*)::int from pg_publication_tables where pubname='supabase_realtime' and tablename='fight_turns'),1);
delete from game_sessions where id=:'s'; select pg_temp.is('it goes with the chronicle',pg_temp.seen(),0);
rollback;
\echo fight turn rules hold
