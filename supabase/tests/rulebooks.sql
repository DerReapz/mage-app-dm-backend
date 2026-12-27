-- Rules of migration 031: who uploads a rulebook, who can download it, and when.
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
\set cy '00000000-0000-4000-8000-00000000000d'
\set eve '00000000-0000-4000-8000-00000000000e'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'cy'),(:'eve');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'cy','Cy'),(:'eve','Eve');
insert into game_sessions(id,dm_id,name) values('00000000-0000-4000-8000-0000000000aa',:'dm','QA'),('00000000-0000-4000-8000-0000000000bb',:'cy','Other');
insert into session_members(session_id,player_id) values('00000000-0000-4000-8000-0000000000aa',:'ada'),('00000000-0000-4000-8000-0000000000bb',:'eve');
insert into recording_dms values(:'dm');
create function pg_temp.book() returns uuid language sql as $$ select id from rulebooks order by created_at desc limit 1 $$;
create function pg_temp.put(who text,book uuid,part text) returns void language sql as $$
  insert into storage.objects(bucket_id,name) values('rulebooks',who||'/'||book||'/'||part) $$;
create function pg_temp.files() returns integer language sql as $$ select count(*)::int from storage.objects where bucket_id='rulebooks' $$;
select pg_temp.is('the files are private',(select public from storage.buckets where id='rulebooks'),false);

set local role authenticated;
-- ── Uploading ──
select pg_temp.me(:'cy'); select pg_temp.is('not on the list',may_share_rulebooks(),false);
select pg_temp.fails('insert into rulebooks(edition_id,name,bytes,parts) values(''mummy'',''M.pdf'',9,2)','%row-level security%');
select pg_temp.me(:'dm'); select pg_temp.is('on the list',may_share_rulebooks(),true);
insert into rulebooks(edition_id,name,bytes,parts) values('mummy','M.pdf',9,2);
select pg_temp.fails('insert into rulebooks(edition_id,name,bytes,parts,ready) values(''mummy'',''M.pdf'',9,2,true)','%permission denied%');
select pg_temp.fails('update rulebooks set ready=true','%permission denied%');
select pg_temp.put(:'dm',pg_temp.book(),'0');
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L)',:'dm',pg_temp.book(),bad),'%row-level security%') from unnest(array['2','-1','x','1/1']) bad;
select pg_temp.fails(format('select publish_rulebook(%L)',pg_temp.book()),'The upload is not complete');
select pg_temp.me(:'ada'); select pg_temp.is('players do not see half a book',(select count(*)::int from rulebooks)+pg_temp.files(),0);
select pg_temp.me(:'dm'); select pg_temp.put(:'dm',pg_temp.book(),'1'); select publish_rulebook(pg_temp.book());
select pg_temp.fails(format('select pg_temp.put(%L,%L,''1'')',:'dm',pg_temp.book()),'%');
-- ── Downloading ──
select pg_temp.me(:'ada'); select pg_temp.is('a player gets the book',(select count(*)::int from rulebooks)+pg_temp.files(),3);
delete from rulebooks; delete from storage.objects;
select pg_temp.is('but cannot remove it',(select count(*)::int from rulebooks)+pg_temp.files(),3);
select pg_temp.fails(format('select pg_temp.put(%L,%L,''0'')',:'ada',pg_temp.book()),'%row-level security%');
select pg_temp.fails(format('select publish_rulebook(%L)',pg_temp.book()),'This book is not yours%');
select pg_temp.me(:'eve'); select pg_temp.is('a player of another DM gets nothing',(select count(*)::int from rulebooks)+pg_temp.files(),0);
select pg_temp.me(:'cy'); select pg_temp.is('nor does that DM',(select count(*)::int from rulebooks)+pg_temp.files(),0);
reset role; set local role anon;
select pg_temp.fails('select from rulebooks','permission denied%'); select pg_temp.is('nor anyone without an account',pg_temp.files(),0);
select pg_temp.fails(format('select plays_with(%L)',:'dm'),'permission denied%');
reset role;
-- ── Leaving and removing ──
delete from session_members where player_id=:'ada';
set local role authenticated;
select pg_temp.me(:'ada'); select pg_temp.is('not after leaving',(select count(*)::int from rulebooks)+pg_temp.files(),0);
select pg_temp.me(:'dm'); delete from storage.objects; delete from rulebooks;
select pg_temp.is('the DM removes it',(select count(*)::int from rulebooks)+pg_temp.files(),0);
reset role;
rollback;
\echo 'rulebooks: ok'
