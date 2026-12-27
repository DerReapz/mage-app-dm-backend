-- Rules of migration 035: a player's notes are theirs alone, and the DM of a chronicle reads
-- only the notes that a player in it shares with them.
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
\set s3 '00000000-0000-4000-8000-0000000000cc'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'bo'),(:'other');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'bo','Bo'),(:'other','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA'),(:'s2',:'other','Else'),(:'s3',:'dm','Third');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo'),(:'s2',:'bo'),(:'s3',:'ada');
insert into player_characters(player_id,char_id,name,sheet,client_updated_at) values(:'ada','aria','Aria','{}',now()),(:'bo','aria','Bo''s own','{}',now());
-- As the app does it.
create function pg_temp.write(u uuid,subject text,content text) returns void language sql as $$
  insert into player_notes(user_id,subject,content) values(u,subject,content) $$;
create function pg_temp.put(u uuid,subject text,kind text,title text,removed boolean) returns void language sql as $$
  insert into player_note_tree(user_id,subject,kind,title,parent,position,removed) values(u,subject,kind,title,null,1,removed)
  on conflict(user_id,subject) do update set user_id=excluded.user_id,subject=excluded.subject,kind=excluded.kind,
    title=excluded.title,parent=excluded.parent,position=excluded.position,removed=excluded.removed $$;
create function pg_temp.seen() returns integer language sql as $$
  select (select count(*) from player_notes)::int+(select count(*) from player_note_tree)::int $$;
create function pg_temp.reads(s uuid,p uuid) returns text language sql as $$
  select coalesce(string_agg(subject||':'||title||'='||content,', ' order by subject),'nothing') from shared_notes(s,p) $$;
create function pg_temp.shared(note text) returns uuid language sql as $$ select shared_with from player_notes where subject=note $$;

set local role authenticated;
-- ── A player's own notebook ──
select pg_temp.me(:'ada');
select pg_temp.write(:'ada','','Ada has a secret'),pg_temp.write(:'ada','aria','Aria owes Bo'),pg_temp.write(:'ada','n1','Met a stranger');
select pg_temp.put(:'ada','f1','folder','Sessions',false),pg_temp.put(:'ada','n1','note','Session 1',false);
select pg_temp.is('the player reads their notes',pg_temp.seen(),5);
select pg_temp.put(:'ada','n1','note','Session 12',false);
select pg_temp.is('a title changes without a second row',pg_temp.seen(),5);
update player_notes set content='Met a stranger at the docks',revision=2 where subject='n1' and revision=1;
select pg_temp.is('a change is kept',(select content||revision from player_notes where subject='n1'),'Met a stranger at the docks2');
select pg_temp.fails(format('select pg_temp.write(%L,%L,%L)',:'ada','n1','Twice'),'%unique%');
select pg_temp.fails('update player_note_tree set parent=''f1'' where subject=''f1''','%check constraint%');
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,false)',:'ada','x','page','Wrong'),'%check constraint%');
select pg_temp.fails('delete from player_notes','%permission denied%');
select pg_temp.fails('delete from player_note_tree','%permission denied%');

-- ── Nobody else ──
select pg_temp.me(:'bo');
select pg_temp.is('another player reads nothing',pg_temp.seen(),0);
select pg_temp.fails(format('select pg_temp.write(%L,%L,%L)',:'ada','x','Hacked'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,false)',:'ada','x','note','Hacked'),'%row-level security%');
select pg_temp.fails(format('insert into player_note_tree(user_id,subject,kind) values(%L,%L,%L)',:'ada','x','note'),'%row-level security%');
select pg_temp.fails(format('select pg_temp.put(%L,%L,%L,%L,false)',:'ada','n1','note','Hacked'),'%row-level security%');
update player_notes set content='Hacked'; update player_note_tree set title='Hacked';
select pg_temp.me(:'dm');
select pg_temp.is('nor does the DM',pg_temp.seen(),0);
select pg_temp.is('and nothing is shared at first',pg_temp.reads(:'s',:'ada'),'nothing');
update player_notes set content='Hacked'; update player_note_tree set title='Hacked';
reset role;
select pg_temp.is('nothing was changed',(select count(*)::int from player_notes where content='Hacked')+(select count(*)::int from player_note_tree where title='Hacked'),0);
select pg_temp.is('signed-out visitors can do nothing',has_table_privilege('anon','public.player_notes','select') or has_table_privilege('anon','public.player_note_tree','select')
  or has_function_privilege('anon','public.shared_notes(uuid,uuid)','execute') or has_function_privilege('anon','public.share_note(text,uuid)','execute'),false);

-- ── Sharing with one DM ──
update player_notes set updated_at='2026-01-02 03:04:05+00';
set local role authenticated;
select pg_temp.me(:'ada');
select pg_temp.fails(format('update player_notes set shared_with=%L',:'s'),'%permission denied%');
select pg_temp.fails(format('insert into player_notes(user_id,subject,content,shared_with) values(%L,%L,%L,%L)',:'ada','x','',:'s'),'%permission denied%');
select pg_temp.fails(format('select share_note(%L,%L)','n1',:'s2'),'%not in this chronicle%');
select pg_temp.fails(format('select share_note(%L,%L)','n1',gen_random_uuid()),'%not in this chronicle%');
select pg_temp.fails(format('select share_note(%L,%L)','folder:1',:'s'),'%check constraint%');
select share_note('n1',:'s');
select pg_temp.is('the player sees whom it is shared with',pg_temp.shared('n1'),:'s'::uuid);
select pg_temp.is('only the DM reads through sharing',pg_temp.reads(:'s',:'ada'),'nothing');
select pg_temp.me(:'dm');
select pg_temp.is('the DM reads this note and no other',pg_temp.reads(:'s',:'ada'),'n1:Session 12=Met a stranger at the docks');
select pg_temp.is('sharing does not make it look newly written',(select updated_at from shared_notes(:'s',:'ada')),'2026-01-02 03:04:05+00'::timestamptz);
select pg_temp.is('still not from the tables',pg_temp.seen(),0);
select pg_temp.is('only under its own chronicle',pg_temp.reads(:'s3',:'ada'),'nothing');
select pg_temp.is('and under its own player',pg_temp.reads(:'s',:'bo'),'nothing');
select pg_temp.me(:'bo'); select pg_temp.is('another player of the chronicle reads nothing',pg_temp.reads(:'s',:'ada'),'nothing');
select share_note('n1',:'s2'); -- a page of Bo's with the same id
select pg_temp.me(:'other'); select pg_temp.is('nor does another DM',pg_temp.reads(:'s',:'ada')||pg_temp.reads(:'s2',:'ada'),'nothingnothing');
select pg_temp.is('who reads what was shared with them',pg_temp.reads(:'s2',:'bo'),'n1:=');

-- It stays shared while the player goes on writing, and gives it another title.
select pg_temp.me(:'ada');
update player_notes set content='He lied',revision=3 where subject='n1' and revision=2;
select pg_temp.put(:'ada','n1','note','The docks',false);
select pg_temp.me(:'dm');
select pg_temp.is('the DM reads the new text',pg_temp.reads(:'s',:'ada'),'n1:The docks=He lied');
select pg_temp.is('with its new date',(select updated_at from shared_notes(:'s',:'ada')),now());

-- A page that has no text and no title of its own yet can be shared as well.
select pg_temp.me(:'ada');
select share_note('new',:'s'),share_note('',:'s');
select pg_temp.me(:'dm');
select pg_temp.is('an empty page and the general notes',pg_temp.reads(:'s',:'ada'),':=Ada has a secret, n1:The docks=He lied, new:=');

-- The page about a character has the character's name, until the player gives it another title.
select pg_temp.me(:'ada'); select share_note('aria',:'s3');
select pg_temp.me(:'dm'); select pg_temp.is('named like the character',pg_temp.reads(:'s3',:'ada'),'aria:Aria=Aria owes Bo');
select pg_temp.me(:'ada'); select pg_temp.put(:'ada','aria','note',' ',false);
select pg_temp.me(:'dm'); select pg_temp.is('also when it was only moved',pg_temp.reads(:'s3',:'ada'),'aria:Aria=Aria owes Bo');
select pg_temp.me(:'ada'); select pg_temp.put(:'ada','aria','note','Debts',false);
select pg_temp.me(:'dm'); select pg_temp.is('a title of its own',pg_temp.reads(:'s3',:'ada'),'aria:Debts=Aria owes Bo');
select pg_temp.me(:'ada'); select share_note('aria',null);

-- ── Taking it back ──
select pg_temp.me(:'ada'); select share_note('',null),share_note('new',:'s3');
select pg_temp.me(:'dm');
select pg_temp.is('no longer after it is taken back',pg_temp.reads(:'s',:'ada'),'n1:The docks=He lied');
select pg_temp.is('one DM at a time',pg_temp.reads(:'s3',:'ada'),'new:=');
select pg_temp.me(:'ada'); select pg_temp.put(:'ada','n1','note','Session 12',true);
select pg_temp.me(:'dm'); select pg_temp.is('no longer after it is deleted',pg_temp.reads(:'s',:'ada'),'nothing');
select pg_temp.me(:'ada'); select pg_temp.put(:'ada','n1','note','Session 12',false);
select pg_temp.is('restoring it does not share it again',pg_temp.shared('n1'),null::uuid);
-- Another device that has not heard of the deletion.
select pg_temp.put(:'ada','n1','note','Session 12',true),share_note('n1',:'s');
select pg_temp.me(:'dm'); select pg_temp.is('a deleted note cannot be read',pg_temp.reads(:'s',:'ada'),'nothing');
select pg_temp.me(:'ada'); select pg_temp.put(:'ada','n1','note','Session 12',false),share_note('n1',:'s');

-- ── Leaving ──
select pg_temp.me(:'bo'); select share_note('b1',:'s');
select pg_temp.me(:'ada');
delete from session_members where session_id=:'s' and player_id=:'ada';
select pg_temp.is('leaving ends the sharing',pg_temp.shared('n1'),null::uuid);
select pg_temp.is('but not with other chronicles',pg_temp.shared('new'),:'s3'::uuid);
select pg_temp.me(:'dm'); select pg_temp.is('the DM reads nothing any more',pg_temp.reads(:'s',:'ada'),'nothing');
select pg_temp.is('but still what others share',pg_temp.reads(:'s',:'bo'),'b1:=');
insert into session_members(session_id,player_id) values(:'s',:'ada');
select pg_temp.is('and nothing when the player comes back',pg_temp.reads(:'s',:'ada'),'nothing');
select pg_temp.me(:'ada'); select share_note('n1',:'s');
select pg_temp.me(:'dm'); delete from session_members where session_id=:'s' and player_id=:'ada';
select pg_temp.me(:'ada'); select pg_temp.is('the same when the DM removes the player',pg_temp.shared('n1'),null::uuid);
reset role;
-- Should a note ever still name a chronicle that its player is not in.
update player_notes set shared_with=:'s' where subject='n1' and user_id=:'ada';
set local role authenticated; select pg_temp.me(:'dm');
select pg_temp.is('a note of someone who is not in the chronicle cannot be read',pg_temp.reads(:'s',:'ada'),'nothing');
select pg_temp.me(:'ada'); update player_notes set content='Still mine',revision=revision+1 where subject='n1';
select pg_temp.is('and its player can go on writing',(select content from player_notes where subject='n1'),'Still mine');

-- ── What stays and what goes ──
reset role;
delete from game_sessions where id in (:'s',:'s3');
select pg_temp.is('notes outlive a chronicle',(select count(*)::int from player_notes where shared_with is null),5);
delete from auth.users where id=:'ada';
select pg_temp.is('and go with the account',(select count(*)::int from player_notes where user_id=:'ada')+(select count(*)::int from player_note_tree),0);
rollback;
\echo player note rules hold
