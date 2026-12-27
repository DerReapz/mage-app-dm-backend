-- Rules of migration 033: only the chronicle's DM reads and sorts its notes.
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
create function pg_temp.put(s uuid,subject text,kind text,title text,parent text) returns void language sql as $$
  insert into dm_note_tree(session_id,subject,kind,title,parent,position,removed) values(s,subject,kind,title,parent,1,false)
  on conflict(session_id,subject) do update set session_id=excluded.session_id,subject=excluded.subject,kind=excluded.kind,
    title=excluded.title,parent=excluded.parent,position=excluded.position,removed=excluded.removed $$;
create function pg_temp.seen() returns integer language sql as $$ select count(*)::int from dm_note_tree $$;

set local role authenticated;
select pg_temp.me(:'dm');
select pg_temp.put(:'s','f1','folder','Session 0',null),pg_temp.put(:'s','f2','folder','Session 1',null),pg_temp.put(:'s','','note','',null);
select pg_temp.put(:'s','f2','folder','Session 1','f1');
select pg_temp.is('a folder goes into a folder',(select parent from dm_note_tree where subject='f2'),'f1');
select pg_temp.is('without a second row',pg_temp.seen(),3);
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,%L)',:'s','f1','folder','Loop','f1'),'%check constraint%');
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,null)',:'s','x','page','Wrong'),'%check constraint%');
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,null)',:'s2','x','note','Spy'),'%row-level security%');
select pg_temp.fails(format('update dm_note_tree set session_id=%L',:'s2'),'%row-level security%');
select pg_temp.fails('delete from dm_note_tree','%permission denied%');
select pg_temp.me(:'ada'); select pg_temp.is('players see no titles',pg_temp.seen(),0);
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,null)',:'s','x','note','Mine'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,null)',:'s','f1','folder','Hacked'),'%row-level security%');
update dm_note_tree set title='Hacked';
select pg_temp.me(:'other'); select pg_temp.is('nor another DM',pg_temp.seen(),0);
reset role;
select pg_temp.is('nothing was changed',(select count(*)::int from dm_note_tree where title='Hacked'),0);
select pg_temp.is('signed-out visitors read nothing',has_table_privilege('anon','public.dm_note_tree','select'),false);
delete from game_sessions where id=:'s'; select pg_temp.is('titles go with the chronicle',pg_temp.seen(),0);
rollback;
\echo note folder rules hold
