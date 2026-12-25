-- Rules of migrations 028 and 029: who gets the Google key, that openings and searches stop in
-- time, and who may draw on Google's map and bring everyone to a place.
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
\set eve '00000000-0000-4000-8000-00000000000e'
\set s '00000000-0000-4000-8000-0000000000aa'
\set key 'AIzaSyTest-Test_Test0123456789abcdefghi'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'eve');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'eve','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA');
insert into session_members(session_id,player_id) values(:'s',:'ada');

set local role authenticated; select pg_temp.me(:'ada');
select pg_temp.is('off without a key',google_map(:'s','open'),'{"ready":false}'::jsonb);
reset role;
select pg_temp.is('and nothing is counted',(select count(*)::int from google_use),0);
select pg_temp.fails('select set_google_key(''two words that are long enough to be one'')','%does not look like%');
select set_google_key('AIzaSyAnother-key_0123456789abcdefghijk'),set_google_key(' '||:'key'||' ');
set local role authenticated;
select pg_temp.is('asking does not give the key',google_map(:'s'),'{"ready":true}'::jsonb);
select pg_temp.is('a player gets it on opening',google_map(:'s','open')->>'key',:'key');
select pg_temp.is('and on searching',google_map(:'s','search')->>'key',:'key');
select pg_temp.me(:'dm'); select pg_temp.is('so does the DM',google_map(:'s','open')->>'key',:'key');
select pg_temp.fails(format('select google_map(%L,''other'')',:'s'),'Unknown use');
select pg_temp.fails('select * from google_key','%permission denied%');
select pg_temp.fails('update google_use set used=0','%permission denied%');
select pg_temp.fails('select set_google_key(null)','%permission denied%');
select pg_temp.me(:'eve'); select pg_temp.fails(format('select google_map(%L,''open'')',:'s'),'You are not in this chronicle');
reset role;
select pg_temp.is('two openings, one search',(select string_agg(kind||used,' ' order by kind) from google_use),'open2 search1');
update google_use set used=4499 where kind='open'; update google_use set used=9000 where kind='search';
set local role authenticated; select pg_temp.me(:'ada');
select pg_temp.is('the last opening',google_map(:'s','open')->>'key',:'key');
select pg_temp.is('then it stops',google_map(:'s','open'),'{"ready":true,"full":true}'::jsonb);
select pg_temp.is('searches too',google_map(:'s','search'),'{"ready":true,"full":true}'::jsonb);
reset role;
select pg_temp.is('and stays there',(select used from google_use where kind='open'),4500);
update google_use set month=month-interval '1 month';
set local role authenticated;
select pg_temp.is('a new month starts again',google_map(:'s','open')->>'key',:'key');
reset role;
select set_google_key(); set local role authenticated;
select pg_temp.is('and it can be switched off',google_map(:'s'),'{"ready":false}'::jsonb);

-- ── Drawing together (029) ──
create function pg_temp.draw(p uuid) returns void language sql as $$
  insert into google_strokes(session_id,created_by,thickness,zoom,points) values('00000000-0000-4000-8000-0000000000aa',p,4,15,'[[41.8,-87.6]]') $$;
create function pg_temp.ink() returns integer language sql as $$ select count(*)::int from google_strokes $$;
select pg_temp.me(:'eve'); select pg_temp.fails(format('select pg_temp.draw(%L)',:'eve'),'%row-level security%');
select pg_temp.me(:'ada'); select pg_temp.draw(:'ada');
select pg_temp.fails(format('select pg_temp.draw(%L)',:'dm'),'%row-level security%');
select pg_temp.fails('update google_strokes set thickness=9','%permission denied%');
select pg_temp.me(:'eve'); select pg_temp.is('strangers see nothing',pg_temp.ink(),0);
select pg_temp.me(:'dm'); select pg_temp.is('the DM sees it',pg_temp.ink(),1); select pg_temp.draw(:'dm');
select pg_temp.me(:'ada'); delete from google_strokes; select pg_temp.is('a player erases only their own',pg_temp.ink(),1);
select pg_temp.draw(:'ada'); select satellite_map(:'s');
reset role; delete from session_members where player_id=:'ada'; insert into session_members(session_id,player_id) values(:'s',:'eve');
set local role authenticated; select pg_temp.me(:'eve');
select pg_temp.is('drawings keep their color',(select string_agg((p->>'name')||(p->>'slot'),' ' order by (p->>'slot')::int) from jsonb_array_elements(satellite_map(:'s')->'people') p),'Dee0 Ada1 Eve2');
insert into battlemaps(session_id) values(:'s'); update battlemaps set google='{"lat":51.4,"lng":0.5,"zoom":15,"at":1}';
select pg_temp.fails('update battlemaps set google=''{"lat":141,"lng":0,"zoom":3}''','%battlemaps_google_check%');
select pg_temp.me(:'dm'); update battlemaps set background_locked=true;
select pg_temp.me(:'eve'); select pg_temp.fails('update battlemaps set google=null','%background is locked%');
select pg_temp.me(:'dm'); update battlemaps set google=null; delete from google_strokes; select pg_temp.is('the DM can erase everything',pg_temp.ink(),0);
rollback;
\echo 'google: ok'
