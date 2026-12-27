-- Rules of migration 034: only the people in a chronicle reach its map pictures, and
-- joining takes the invite code. Disposable, empty database only. Rolls everything back.
\set ON_ERROR_STOP on
begin;
do $$ begin if exists(select from public.profiles) then raise exception 'Requires an empty database'; end if; end $$;
-- As in every Supabase project, for a database that only has stand-ins for its tables
alter table storage.objects enable row level security; grant select,insert,update,delete on storage.objects to anon,authenticated;
create function pg_temp.me(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub',coalesce(p::text,''),true) $$;
create function pg_temp.is(what text,got anyelement,want anyelement) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '%: expected %, got %',what,want,got; end if; end $$;
create function pg_temp.fails(q text,want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm not like want then raise exception 'Expected "%", got "%"',want,sqlerrm; end if; return; end;
  raise exception 'Should fail: %',q;
end $$;
-- ada plays in dm's chronicle s, bo has their own one, eve only has an account.
\set dm '00000000-0000-4000-8000-00000000000a'
\set ada '00000000-0000-4000-8000-00000000000b'
\set bo '00000000-0000-4000-8000-00000000000c'
\set eve '00000000-0000-4000-8000-00000000000e'
\set s '00000000-0000-4000-8000-0000000000aa'
\set other '00000000-0000-4000-8000-0000000000ab'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'bo'),(:'eve');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Alex'),(:'bo','Bo'),(:'eve','Eve');
insert into game_sessions(id,dm_id,name,invite_code) values(:'s',:'dm','QA','ABC234'),(:'other',:'bo','Other','XYZ789');
insert into session_members(session_id,player_id) values(:'s',:'ada');
insert into battlemaps(session_id,background_locked) values(:'s',false),(:'other',true);

-- What someone may do with a picture: Add, See, Replace, Delete. Leaves nothing changed.
create function pg_temp.may(who uuid,path text) returns text language plpgsql as $$
declare can text := ''; q text; n integer;
begin
  perform pg_temp.me(who); execute 'set local role '||case when who is null then 'anon' else 'authenticated' end;
  foreach q in array array['A insert into storage.objects(bucket_id,name) values(''battlemaps'',$1||''.new'')',
    'S select from storage.objects where bucket_id=''battlemaps'' and name=$1','R update storage.objects set name=name||''.old'' where bucket_id=''battlemaps'' and name=$1',
    'D delete from storage.objects where bucket_id=''battlemaps'' and name=$1'] loop
    begin
      execute substr(q,3) using path; get diagnostics n=row_count; raise exception 'undo %',n;
    exception when insufficient_privilege then null;
      when raise_exception then if sqlerrm<>'undo 0' then can := can||left(q,1); end if;
    end;
  end loop;
  reset role; return can;
end $$;
create function pg_temp.pictures(dm uuid,ada uuid,bo uuid,eve uuid) returns table(path text,may text) language sql as $$
  select name,format('dm:%s ada:%s bo:%s eve:%s anon:%s',pg_temp.may(dm,name),pg_temp.may(ada,name),pg_temp.may(bo,name),pg_temp.may(eve,name),pg_temp.may(null,name))
    from storage.objects where bucket_id='battlemaps' order by name $$;

-- ── Map pictures ──
insert into storage.objects(bucket_id,name) values('battlemaps',:'s'||'/1.png'),('battlemaps',:'s'||'/library/2.png'),
  ('battlemaps','loose.png'),('battlemaps','library/3.png'),('battlemaps','00000000/4.png'),('battlemaps',:'other'||'/5.png'),('battlemaps',:'other'||'/library/6.png');
create temp table want(path text,may text);
insert into want values(:'s'||'/1.png','dm:ASD ada:ASD bo: eve: anon:'),(:'s'||'/library/2.png','dm:ASD ada: bo: eve: anon:'),
  ('loose.png','dm: ada: bo: eve: anon:'),('library/3.png','dm: ada: bo: eve: anon:'),('00000000/4.png','dm: ada: bo: eve: anon:'),
  (:'other'||'/5.png','dm: ada: bo:ASD eve: anon:'),(:'other'||'/library/6.png','dm: ada: bo:ASD eve: anon:');
select pg_temp.is('pictures: '||path,p.may,w.may) from pg_temp.pictures(:'dm',:'ada',:'bo',:'eve') p join want w using(path);
select pg_temp.is('all were checked',(select count(*)::int from want),7);
-- While the DM locks the map, players cannot take its picture away.
select pg_temp.me(:'dm'); update battlemaps set background_locked=true where session_id=:'s';
select pg_temp.is('locked',pg_temp.may(:'ada',:'s'||'/1.png'),'AS'); select pg_temp.is('not for the DM',pg_temp.may(:'dm',:'s'||'/1.png'),'ASD');
-- Whoever leaves loses access.
set local role authenticated; select pg_temp.me(:'ada'); delete from session_members where player_id=:'ada'; reset role;
select pg_temp.is('left',pg_temp.may(:'ada',:'s'||'/1.png'),'');

-- ── Joining ──
set local role authenticated; select pg_temp.me(:'eve');
select pg_temp.fails(format('insert into session_members(session_id,player_id) values(%L,%L)',:'s',:'eve'),'new row violates row-level security policy%');
select pg_temp.fails('select join_session_by_code(''ABC235'')','invite code not found');
select pg_temp.is('the code lets them in',(join_session_by_code('abc234')).id::text,:'s'); select pg_temp.is('as a member',is_session_member(:'s'),true);
select pg_temp.me(:'dm'); insert into session_members(session_id,player_id) values(:'s',:'ada'); select pg_temp.is('the DM may add someone',(select count(*)::int from session_members),2);
delete from session_members where player_id=:'eve'; select pg_temp.is('and remove them',(select count(*)::int from session_members),1);
select pg_temp.fails(format('insert into session_members(session_id,player_id) values(%L,%L)',:'other',:'dm'),'new row violates row-level security policy%');
reset role;
rollback;
\echo Access rules passed
