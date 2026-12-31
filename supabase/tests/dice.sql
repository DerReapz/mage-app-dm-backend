-- Rules of migrations 025, 026 and 039: who may log a roll, who reads it, what it was for, and that dice cannot change.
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
\set cy '00000000-0000-4000-8000-00000000000d'
\set eve '00000000-0000-4000-8000-00000000000e'
\set s '00000000-0000-4000-8000-0000000000aa'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'bo'),(:'cy'),(:'eve');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'bo','Bo'),(:'cy','Cy'),(:'eve','Eve');
\set t '00000000-0000-4000-8000-0000000000bb'
\set r1 '00000000-0000-4000-8000-000000000001'
\set r2 '00000000-0000-4000-8000-000000000002'
\set n1 '00000000-0000-4000-8000-000000000101'
\set n2 '00000000-0000-4000-8000-000000000102'
\set n3 '00000000-0000-4000-8000-000000000103'
\set n4 '00000000-0000-4000-8000-000000000104'
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA'),(:'t',:'cy','Other');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo'),(:'t',:'ada');
insert into characters(session_id,player_id,name,source_char_id,edition_id,schema_version,sheet) values(:'s',:'ada','Aria','aria','mage-ascension-2e',1,'{}');
create function pg_temp.roll(id text,difficulty integer,dice text,paradox text default '[[]]') returns void language sql as $$
  select log_roll(('00000000-0000-4000-8000-00000000000'||id)::uuid,'00000000-0000-4000-8000-0000000000aa',difficulty,dice::jsonb,paradox::jsonb) $$;
create function pg_temp.log() returns text language sql as $$
  select string_agg(concat_ws(' ',player_name,character_name,difficulty,dice,paradox),' | ' order by created_at) from dice_rolls $$;

set local role authenticated;
-- ── Rolling ──
select pg_temp.me(:'ada'); select pg_temp.roll('1',7,'[[10, 7, 1]]','[[10]]');
select pg_temp.is('players do not read the log',pg_temp.log(),null::text);
select pg_temp.me(:'bo'); select pg_temp.roll('2',6,'[[]]','[[3]]');
select pg_temp.me(:'dm'); select pg_temp.is('the DM sees who rolled what',pg_temp.log(),'Ada Aria 7 [[10, 7, 1]] [[10]] | Bo 6 [[]] [[3]]');
select pg_temp.me(:'cy'); select pg_temp.is('another DM sees nothing',pg_temp.log(),null::text);
select pg_temp.me(:'eve'); select pg_temp.is('nor do strangers',pg_temp.log(),null::text);
select pg_temp.fails('select pg_temp.roll(''3'',6,''[[5]]'')','You are not in this chronicle');
-- ── The same roll again ──
select pg_temp.me(:'ada'); select pg_temp.roll('1',7,'[[10, 7, 1],[10]]','[[10]]'); select pg_temp.roll('1',7,'[[10,7,1],[10],[4]]','[[10],[2]]');
select pg_temp.fails('select pg_temp.roll(''1'',6,''[[10,7,1],[10],[4]]'',''[[10],[2]]'')','%cannot be changed');
select pg_temp.fails('select pg_temp.roll(''1'',7,''[[10,9,1],[10],[4]]'',''[[10],[2]]'')','%cannot be changed');
select pg_temp.fails('select pg_temp.roll(''1'',7,''[[10,7,1]]'',''[[10],[2]]'')','%cannot be changed');
select pg_temp.fails('select pg_temp.roll(''2'',6,''[[]]'',''[[3]]'')','%cannot be changed');
select pg_temp.fails(format('select log_roll(%L,%L,7,''[[10,7,1],[10],[4]]'',''[[10],[2]]'')',:'r1',:'t'),'%cannot be changed');
-- ── Not a roll ──
select pg_temp.fails(format('select pg_temp.roll(''4'',6,%L)',bad),'That is not a roll') from unnest(array[
  '[]','[[]]','{}','null','[5]','[[11]]','[[0]]','[["10"]]','[[5.5]]','[[5],[5]]','[[10],[1,2]]','[[10],[]]','[[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]]']) bad;
select pg_temp.fails('select pg_temp.roll(''4'',6,''[[5,5,5,5,5,5,5,5,5,5,5]]'',''[[5,5,5,5,5,5,5,5,5,5]]'')','That is not a roll');
select pg_temp.fails('select pg_temp.roll(''4'',11,''[[5]]'')','%check constraint%');
select pg_temp.fails('select pg_temp.roll(''4'',null,''[[5]]'')','%not-null%');
select pg_temp.fails('select pg_temp.roll(''4'',6,null)','That is not a roll');
select pg_temp.fails('insert into dice_rolls(id) values(gen_random_uuid())','%permission denied%');
select pg_temp.fails('delete from dice_rolls','%permission denied%');
select pg_temp.me(:'dm'); select pg_temp.is('only what is allowed',pg_temp.log(),'Ada Aria 7 [[10, 7, 1], [10], [4]] [[10], [2]] | Bo 6 [[]] [[3]]');
select pg_temp.fails('update dice_rolls set difficulty=2','%permission denied%');
-- ── The DM rolls ──
create function pg_temp.dm_roll(id text,dice text,everyone boolean) returns void language sql as $$
  select log_roll(('00000000-0000-4000-8000-00000000000'||id)::uuid,'00000000-0000-4000-8000-0000000000aa',6,dice::jsonb,'[[]]',everyone) $$;
select pg_temp.dm_roll('5','[[10]]',true); select pg_temp.dm_roll('6','[[2]]',false); select pg_temp.roll('7',6,'[[3]]');
select pg_temp.dm_roll('5','[[10],[8]]',true);
select pg_temp.fails('select pg_temp.dm_roll(''6'',''[[2]]'',true)','%cannot be changed');
select pg_temp.is('the DM sees all of it',(select count(*)::int from dice_rolls),5);
select pg_temp.me(:'ada'); select pg_temp.is('players see only what is public',pg_temp.log(),'Dee 6 [[10], [8]] [[]]');
select pg_temp.fails('select pg_temp.dm_roll(''8'',''[[2]]'',true)','Only the DM can roll for everyone');
-- ── What a roll is for ──
select pg_temp.me(:'dm');
select log_roll(:'n1',:'s',6,'[[2]]','[[]]',true,'  Black Suit · Dodge ');
select log_roll(:'n1',:'s',6,'[[2]]','[[]]',true,'Something else');
select log_roll(:'n2',:'s',6,'[[2]]','[[]]',false,repeat('é',300)); select log_roll(:'n3',:'s',6,'[[2]]','[[]]',false,'  ');
select pg_temp.is('the first name stays',(select action from dice_rolls where id=:'n1'),'Black Suit · Dodge');
select pg_temp.is('long names are cut',(select char_length(action) from dice_rolls where id=:'n2'),200);
select pg_temp.is('no name is no name',(select count(*)::int from dice_rolls where action is null and id in (:'n3',:'r1')),2);
select pg_temp.me(:'ada'); select pg_temp.is('players read the name of a public roll only',(select string_agg(action,',') from dice_rolls),'Black Suit · Dodge');
select log_roll(p_id=>:'n4',p_session=>:'s',p_difficulty=>6,p_dice=>'[[2]]',p_paradox=>'[[]]',p_action=>'Swing');
select pg_temp.me(:'dm'); select pg_temp.is('the DM reads a player''s own action',(select action from dice_rolls where id=:'n4'),'Swing');
select pg_temp.me(:'eve'); select pg_temp.is('strangers still see nothing',pg_temp.log(),null::text);
select pg_temp.me(:'cy'); select pg_temp.is('nor does another DM',pg_temp.log(),null::text);
reset role; set local role anon; select pg_temp.fails('select pg_temp.roll(''4'',6,''[[5]]'')','permission denied%'); reset role;
-- ── Leaving, and the newest 1,000 ──
delete from session_members where player_id=:'ada'; delete from characters;
set local role authenticated; select pg_temp.me(:'ada'); select pg_temp.fails('select pg_temp.roll(''1'',6,''[[10,7,1],[10],[4]]'',''[[10],[2]]'')','You are not in this chronicle');
select pg_temp.me(:'dm'); select pg_temp.is('the log keeps the name',(select player_name||character_name from dice_rolls where id=:'r1'),'AdaAria');
select pg_temp.me(:'bo'); do $$ begin for i in 1..1000 loop perform log_roll(gen_random_uuid(),'00000000-0000-4000-8000-0000000000aa',6,'[[5]]','[[]]'); end loop; end $$;
reset role;
select pg_temp.is('the oldest go first',(select count(*)::int||' '||count(*) filter(where id in (:'r1',:'r2')) from dice_rolls),'1000 0');
delete from game_sessions where id=:'s'; select pg_temp.is('the log goes with the chronicle',(select count(*)::int from dice_rolls),0);
rollback;
\echo 'dice: ok'
