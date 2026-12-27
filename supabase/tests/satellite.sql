-- Rules of migration 024: who may draw, erase and move the satellite view, and everyone's color.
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
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo');
create function pg_temp.colors() returns text language sql as $$
  select string_agg((p->>'name')||(p->>'slot'),' ' order by (p->>'slot')::int) from jsonb_array_elements(satellite_map('00000000-0000-4000-8000-0000000000aa')->'people') p $$;
create function pg_temp.draw(p uuid) returns void language sql as $$
  insert into satellite_strokes(session_id,created_by,thickness,zoom,points) values('00000000-0000-4000-8000-0000000000aa',p,4,15,'[[41.8,-87.6],[41.9,-87.7]]') $$;
create function pg_temp.ink() returns integer language sql as $$ select count(*)::int from satellite_strokes $$;

select pg_temp.fails('select set_map_key(''two words that are long enough'')','%does not look like%');
select set_map_key(' AAPTxy8BH1VEsoebNVZXo8HurJ '),set_map_key('AAPTxy8BH1VEsoebNVZXo8HurK_.-2');
set local role authenticated;
-- ── The key and the colors ──
select pg_temp.me(:'ada'); select pg_temp.is('everyone has another color',pg_temp.colors(),'Dee0 Ada1 Bo2');
select pg_temp.is('members get the key',satellite_map(:'s')->>'key','AAPTxy8BH1VEsoebNVZXo8HurK_.-2');
select pg_temp.fails('select * from map_key','%permission denied%');
select pg_temp.fails('select * from satellite_colors','%permission denied%');
select pg_temp.fails('select set_map_key(null)','%permission denied%');
select pg_temp.me(:'eve'); select pg_temp.fails(format('select satellite_map(%L)',:'s'),'You are not in this chronicle');
-- ── Ink ──
select pg_temp.fails(format('select pg_temp.draw(%L)',:'eve'),'%row-level security%');
select pg_temp.me(:'ada'); select pg_temp.draw(:'ada');
select pg_temp.fails(format('select pg_temp.draw(%L)',:'bo'),'%row-level security%');
select pg_temp.fails('update satellite_strokes set thickness=9','%permission denied%');
select pg_temp.me(:'eve'); select pg_temp.is('strangers see no ink',pg_temp.ink(),0);
select pg_temp.me(:'bo'); select pg_temp.is('the others see it',pg_temp.ink(),1);
delete from satellite_strokes; select pg_temp.is('and cannot erase it',pg_temp.ink(),1);
select pg_temp.me(:'dm'); delete from satellite_strokes; select pg_temp.is('the DM can',pg_temp.ink(),0);
select pg_temp.draw(:'ada'); select pg_temp.me(:'ada');
select pg_temp.is('and can put it back in their name',(select created_by from satellite_strokes),:'ada'::uuid);
-- ── Leaving and joining ──
reset role;
delete from session_members where player_id in (:'ada',:'bo'); insert into session_members(session_id,player_id) values(:'s',:'cy');
set local role authenticated;
select pg_temp.me(:'cy'); select pg_temp.is('ink keeps its color, a free color is given again',pg_temp.colors(),'Dee0 Ada1 Cy2');
-- ── The view itself ──
insert into battlemaps(session_id) values(:'s'); update battlemaps set satellite='{"lat":41.8,"lng":-87.6,"zoom":15}';
select pg_temp.fails('update battlemaps set satellite=''{"lat":141,"lng":0,"zoom":3}''','%battlemaps_satellite_check%');
select pg_temp.fails('update battlemaps set satellite=''{"lat":1}''','%battlemaps_satellite_check%');
select pg_temp.fails('update battlemaps set satellite=''null''','%battlemaps_satellite_check%');
select pg_temp.me(:'dm'); update battlemaps set background_locked=true;
select pg_temp.me(:'cy'); select pg_temp.fails('update battlemaps set satellite=null','%background is locked%');
select pg_temp.me(:'dm'); update battlemaps set satellite=null;
select pg_temp.is('the DM can still change it',(select satellite from battlemaps),null::jsonb);
rollback;
\echo 'satellite: ok'
