-- Rules of migration 032: who may change a character's tracks, and who reads the DM's notes.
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
insert into auth.users(id) values(:'dm'),(:'ada'),(:'bo'),(:'other');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'bo','Bo'),(:'other','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA'),(:'s2',:'other','Else');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo');
insert into characters(id,session_id,player_id,name,source_char_id,edition_id,schema_version,sheet) values
  (:'ca',:'s',:'ada','Aria','aria','mage-ascension-2e',1,'{"health":[0,0,0,0,0,0,0]}');
create function pg_temp.edit(s uuid,p uuid,source text) returns void language sql as $$
  insert into sheet_edits(session_id,character_id,player_id,source_id,patch)
  values(s,'00000000-0000-4000-8000-0000000000ca',p,source,'{"health":{"0":1}}') $$;
create function pg_temp.edits() returns integer language sql as $$ select count(*)::int from sheet_edits $$;
create function pg_temp.notes() returns integer language sql as $$ select count(*)::int from dm_notes $$;

set local role authenticated;
-- ── The DM's changes ──
select pg_temp.me(:'dm'); select pg_temp.edit(:'s',:'ada','aria');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L)',:'s',:'bo','aria'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L)',:'s',:'ada','another'),'%row-level security%');
select pg_temp.me(:'other');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L)',:'s',:'ada','aria'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L)',:'s2',:'ada','aria'),'%row-level security%');
select pg_temp.is('another DM reads no changes',pg_temp.edits(),0);
select pg_temp.me(:'bo'); select pg_temp.is('another player reads no changes',pg_temp.edits(),0);
delete from sheet_edits;
select pg_temp.me(:'ada'); select pg_temp.is('and cannot remove them',pg_temp.edits(),1);
select pg_temp.fails(format('select pg_temp.edit(%L,%L,%L)',:'s',:'ada','aria'),'%row-level security%');
select pg_temp.fails('update sheet_edits set patch=''{}''','%permission denied%');
delete from sheet_edits; select pg_temp.is('the player removes what is taken in',pg_temp.edits(),0);

-- ── The DM's notes ──
select pg_temp.me(:'dm');
insert into dm_notes(session_id,subject,content) values(:'s','','The traitor is Bo'),(:'s','aria','Owes the DM');
select pg_temp.fails(format('insert into dm_notes(session_id,subject,content) values(%L,%L,%L)',:'s','aria','Twice'),'%unique%');
update dm_notes set content='Changed',revision=2 where subject='aria' and revision=1;
select pg_temp.is('a change is kept',(select content||revision from dm_notes where subject='aria'),'Changed2');
select pg_temp.fails(format('update dm_notes set session_id=%L',:'s2'),'%permission denied%');
select pg_temp.fails(format('insert into dm_notes(session_id,subject,content) values(%L,%L,%L)',:'s2','','Spy'),'%row-level security%');
select pg_temp.me(:'ada'); select pg_temp.is('players read no notes',pg_temp.notes(),0);
select pg_temp.fails(format('insert into dm_notes(session_id,subject,content) values(%L,%L,%L)',:'s','bo','Mine'),'%row-level security%');
update dm_notes set content='Hacked';
select pg_temp.me(:'other'); select pg_temp.is('nor another DM',pg_temp.notes(),0);
reset role;
select pg_temp.is('nothing was changed',(select count(*)::int from dm_notes where content='Hacked'),0);
select pg_temp.is('signed-out visitors read nothing',has_table_privilege('anon','public.dm_notes','select') or has_table_privilege('anon','public.sheet_edits','select'),false);
delete from characters where id=:'ca'; select pg_temp.is('notes outlive a character',pg_temp.notes(),2);
delete from game_sessions where id=:'s'; select pg_temp.is('and go with the chronicle',pg_temp.notes(),0);
rollback;
\echo command centre rules hold
