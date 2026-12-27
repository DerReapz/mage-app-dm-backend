-- Rules of migration 034: Mage writes nothing down until everyone in the chronicle has
-- accepted. Disposable, empty database only. Rolls everything back.
\set ON_ERROR_STOP on
begin;
do $$ begin if exists(select from public.profiles) then raise exception 'Requires an empty database'; end if; end $$;
create temp table v(k text primary key,x text); grant all on v to public;
create function pg_temp.me(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub',coalesce(p::text,''),true) $$;
create function pg_temp.got(p text) returns text language sql as $$ select x from v where k=p $$;
create function pg_temp.put(p text,q text) returns void language sql as $$ insert into v values(p,q) on conflict(k) do update set x=excluded.x $$;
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
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Alex'),(:'bo','Bo'),(:'cy','Cy'),(:'eve','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo');

create function pg_temp.t() returns uuid language sql as $$ select pg_temp.got('t')::uuid $$;
create function pg_temp.start() returns void language plpgsql as $$
begin
  perform pg_temp.me('00000000-0000-4000-8000-00000000000a');
  update transcripts set status='ended',ended_at=clock_timestamp() where status='active';
  perform pg_temp.put('t',ask_to_record('00000000-0000-4000-8000-0000000000aa')::text);
end $$;
create function pg_temp.answer(who uuid,what text) returns void language plpgsql as $$ begin perform pg_temp.me(who); perform answer_recording(pg_temp.t(),what); end $$;
create function pg_temp.phone(who uuid) returns void language plpgsql as $$ begin perform pg_temp.me(who); perform pg_temp.put(who::text,join_transcript(pg_temp.t())); end $$;
create function pg_temp.absent(who uuid,gone boolean default true) returns void language plpgsql as $$
begin perform pg_temp.me('00000000-0000-4000-8000-00000000000a'); perform mark_absent(pg_temp.t(),who,gone); end $$;
-- What the app of `who` shows
create function pg_temp.sees(who uuid,key text) returns jsonb language plpgsql as $$ begin perform pg_temp.me(who); return my_transcripts()->0->key; end $$;
create function pg_temp.waits() returns boolean language sql as $$ select pg_temp.sees('00000000-0000-4000-8000-00000000000b','waiting')::boolean $$;
create function pg_temp.answers() returns text language sql as $$
  select string_agg((x->>'name')||' '||coalesce(x->>'answer','-'),', ' order by x->>'name') from jsonb_array_elements(pg_temp.sees('00000000-0000-4000-8000-00000000000a','asked')) x $$;
-- Lets time pass: everything so far moves into the past.
create function pg_temp.later(seconds integer) returns void language plpgsql as $$
declare t uuid := pg_temp.t(); d interval := make_interval(secs=>seconds); f integer := seconds*4;
begin
  update transcripts set started_at=started_at-d where id=t;
  update transcript_progress set decided=decided-f,agreed=agreed-f,heard_at=heard_at-d,ticked_at=ticked_at-d,resumed_at=resumed_at-d where transcript_id=t;
  update transcript_members set upto=upto-f,since=since-f,seen_at=seen_at-d where transcript_id=t;
  update transcript_spans set from_f=from_f-f,to_f=to_f-f,leased_until=leased_until-d where transcript_id=t;
  update transcript_levels set frame=f-frame where transcript_id=t; update transcript_levels set frame=-frame where transcript_id=t;
end $$;
-- One phone reports silence, or that `who` spoke from `a` to `b` quarter seconds ago.
create function pg_temp.report(phone uuid,who uuid default null,a integer default 32,b integer default 10,state text default 'on',own boolean default false) returns jsonb language sql as $$
  select speech_tick(pg_temp.got(phone::text),state,speech_frame(clock_timestamp()),-60,case when who is null then '[]' else jsonb_build_array(jsonb_build_object('f',speech_frame(clock_timestamp())-a,
    'v',(select jsonb_agg(case when phone=who then -30 else -47 end) from generate_series(b,a)),'p',(select jsonb_agg(20) from generate_series(b,a)),'own',own)) end) $$;
create function pg_temp.speaks(who uuid,a integer default 32,b integer default 10) returns void language sql as $$
  select pg_temp.report(player_id,who,a,b) from transcript_members where transcript_id=pg_temp.t() and state<>'left' order by player_id $$;
-- What the phones are to send: who spoke, and `…` while they may go on
create function pg_temp.spans() returns text language sql as $$
  select string_agg(coalesce(f.handle,'?')||case s.state when 'open' then '…' when 'done' then '.' else '' end,' ' order by from_f)
    from transcript_spans s left join profiles f on f.id=s.speaker where transcript_id=pg_temp.t() $$;
-- Whether the apps were told to look again since the last time
create function pg_temp.news() returns boolean language plpgsql as $$
declare n integer := (select revision from transcripts where id=pg_temp.t()); old integer := pg_temp.got('news')::int;
begin perform pg_temp.put('news',n::text); return n>old; end $$;
create function pg_temp.levels() returns integer language sql as $$ select count(*)::int from transcript_levels where transcript_id=pg_temp.t() $$;
create function pg_temp.words() returns text language sql as $$ select string_agg(text,' ' order by at) from transcript_lines where transcript_id=pg_temp.t() $$;
create function pg_temp.sends(what text) returns void language plpgsql as $$
declare s record;
begin
  for s in select phone,id from transcript_spans where transcript_id=pg_temp.t() and state='ready' loop
    perform speech_accept(pg_temp.got(s.phone::text),s.id); perform speech_save(pg_temp.got(s.phone::text),s.id,what);
  end loop;
end $$;

-- ── Starting asks everyone ──
select pg_temp.me(:'ada'); select pg_temp.fails(format('select ask_to_record(%L)',:'s'),'Only the chronicle DM can start a recording');
select pg_temp.me(:'dm'); select pg_temp.fails(format('select ask_to_record(%L)',:'s'),'Recording isn''t switched on for your account yet%');
insert into recording_dms values(:'dm');
-- The app's question whether this DM may record, before Android asks for the microphone
select pg_temp.fails(format('select ask_to_record(%L,''ask'')',:'s'),'%transcripts_mode_check%');
select pg_temp.is('that started nothing',(select count(*)::int from transcripts),0);
select pg_temp.start(); select pg_temp.is('starting twice is one recording',ask_to_record(:'s')::text,pg_temp.got('t'));
select pg_temp.is('Mage waits',pg_temp.waits(),true); select pg_temp.is('for both players',pg_temp.answers(),'Alex -, Bo -');
select pg_temp.is('the DM sees who that is',pg_temp.sees(:'dm','asked')->0,jsonb_build_object('id',:'ada','name','Alex','answer',null));
select pg_temp.is('players are asked',pg_temp.sees(:'ada','asks')||pg_temp.sees(:'ada','answer'),'[true, null]'::jsonb);
select pg_temp.is('and do not see whom Mage waits for',pg_temp.sees(:'ada','asked'),'null'::jsonb);

-- ── Nothing is used while Mage waits ──
select pg_temp.phone(:'dm'),pg_temp.phone(:'ada'); select pg_temp.is('joining is accepting, as in older apps',pg_temp.answers(),'Alex yes, Bo -');
select pg_temp.is('the DM sees both phones',jsonb_array_length(pg_temp.sees(:'dm','people')),2); select pg_temp.is('players only their own',jsonb_path_query_array(pg_temp.sees(:'ada','people'),'$[*].id'),jsonb_build_array(:'ada'));
select pg_temp.later(60),pg_temp.put('r',pg_temp.report(:'dm',:'ada')::text); select pg_temp.speaks(:'ada');
select pg_temp.is('phones are told to keep their microphones off, and to ask again soon',pg_temp.got('r')::jsonb-'{now,decided,end}'::text[],'{"hold":true,"wait":2000,"spans":[],"status":"active"}'::jsonb);
select pg_temp.is('older phones, which listen all the same, may delete what they heard',(pg_temp.got('r')::jsonb->>'decided')::bigint>=speech_frame(clock_timestamp())-4,true);
select pg_temp.is('nothing of what was said is kept',pg_temp.levels()||coalesce(pg_temp.spans(),''),'0');
select pg_temp.report(:'ada',:'ada',own=>true); select pg_temp.is('nor of a voice',(select count(*)::int from transcript_voices),0);
insert into transcript_spans(transcript_id,phone,speaker,from_f,to_f) values(pg_temp.t(),:'ada',:'ada',speech_frame(clock_timestamp()),speech_frame(clock_timestamp())+9);
select pg_temp.is('not even if an older function is put back',pg_temp.spans(),null::text);

-- ── The last answer starts it ──
select pg_temp.news(); select pg_temp.answer(:'bo','yes');
select pg_temp.is('Mage listens',pg_temp.waits(),false); select pg_temp.is('and players see all phones again',jsonb_array_length(pg_temp.sees(:'ada','people')),2); select pg_temp.is('and the apps hear of it',pg_temp.news(),true);
select pg_temp.is('so do the phones',pg_temp.report(:'dm')->'hold','false'::jsonb);
select pg_temp.is('it takes a few seconds, so that all phones begin at once',(select agreed-speech_frame(clock_timestamp()) between 10 and 14 from transcript_progress where transcript_id=pg_temp.t()),true);
insert into transcript_spans(transcript_id,phone,speaker,from_f,to_f) select pg_temp.t(),:'ada',:'ada',agreed+x,agreed+9 from transcript_progress,generate_series(-1,1) x where transcript_id=pg_temp.t();
select pg_temp.is('only what comes after that counts, whoever puts it there',(select string_agg((from_f-agreed)::text,' ') from transcript_spans join transcript_progress using(transcript_id) where transcript_id=pg_temp.t()),'1');
delete from transcript_spans where transcript_id=pg_temp.t(); select pg_temp.later(10); select pg_temp.speaks(:'ada',60,28);
select pg_temp.is('what was said before that does not count',pg_temp.levels()||coalesce(pg_temp.spans(),''),'0');
select pg_temp.later(10); select pg_temp.speaks(:'ada'); select pg_temp.is('what is said now does',pg_temp.spans(),'Alex');
select pg_temp.sends('Hello.'); select pg_temp.is('and is written down',pg_temp.words(),'Hello.');

-- ── Answers ──
select pg_temp.start(); select pg_temp.is('every recording asks again',pg_temp.answers(),'Alex -, Bo -'); select pg_temp.news(); select pg_temp.absent(:'bo'); select pg_temp.is('the apps hear who is not here',pg_temp.news(),true); select pg_temp.absent(:'bo',false); select pg_temp.is('and that it was taken back',pg_temp.news(),true);
select pg_temp.phone(:'dm'),pg_temp.phone(:'ada'); select pg_temp.news(); select pg_temp.answer(:'bo','no'); select pg_temp.is('the apps hear of every answer',pg_temp.news(),true);
select pg_temp.answer(:'ada','yes'); select pg_temp.is('a second yes leaves the phone on',pg_temp.report(:'ada')->>'status','active');
select pg_temp.is('a no',pg_temp.waits(),true); select pg_temp.is('the DM sees it',pg_temp.answers(),'Alex yes, Bo no');
select pg_temp.is('so does whoever gave it',pg_temp.sees(:'bo','answer'),'"no"'::jsonb); select pg_temp.is('nobody else',pg_temp.sees(:'ada','asked'),'null'::jsonb);
select pg_temp.report(:'dm'); select pg_temp.is('it lasts',pg_temp.waits(),true);
select pg_temp.answer(:'bo','away'); select pg_temp.is('someone who is not at the table',pg_temp.waits(),false);
select pg_temp.answer(:'bo','no'); select pg_temp.is('may still say no',pg_temp.waits(),true);
select pg_temp.answer(:'bo','yes'); select pg_temp.is('and change their mind',pg_temp.waits(),false);
select pg_temp.fails('select pg_temp.answer('''||:'bo'||''',''absent'')','Unknown answer'); select pg_temp.fails('select pg_temp.answer('''||:'bo'||''',null)','Unknown answer');
select pg_temp.fails('select pg_temp.answer('''||:'dm'||''',''no'')','You started this recording%');

-- ── The DM says who is not here ──
select pg_temp.start(); select pg_temp.phone(:'dm'),pg_temp.phone(:'ada');
select pg_temp.absent(:'bo'); select pg_temp.is('Mage does not wait for them',pg_temp.waits(),false); select pg_temp.is('the list says why',pg_temp.answers(),'Alex yes, Bo absent');
select pg_temp.is('they are asked all the same',pg_temp.sees(:'bo','answer'),'null'::jsonb);
select pg_temp.absent(:'bo',false); select pg_temp.is('taken back',pg_temp.waits(),true); select pg_temp.absent(:'bo');
select pg_temp.answer(:'bo','no'); select pg_temp.is('their own answer counts',pg_temp.waits(),true);
select pg_temp.fails('select pg_temp.absent('''||:'bo'||''')','They have answered themselves'); select pg_temp.fails('select pg_temp.absent('''||:'bo'||''',false)','They have answered themselves');
select pg_temp.is('and stays',pg_temp.answers(),'Alex yes, Bo no');
select pg_temp.fails('select pg_temp.absent('''||:'cy'||''')','That person is not in this chronicle'); select pg_temp.fails('select pg_temp.absent('''||:'dm'||''')','That person is not in this chronicle');
select pg_temp.me(:'ada'); select pg_temp.fails(format('select mark_absent(%L,%L,true)',pg_temp.t(),:'bo'),'Only the chronicle DM can say who is not here');

-- ── Withdrawing ──
select pg_temp.start(); select pg_temp.phone(:'dm'),pg_temp.phone(:'ada'),pg_temp.phone(:'bo');
select pg_temp.later(20); select pg_temp.speaks(:'ada'); select pg_temp.sends('Hello.');
select pg_temp.later(10); select pg_temp.speaks(:'ada'); select pg_temp.put('sent',(select id::text from transcript_spans where state='ready')),pg_temp.put('phone',(select phone::text from transcript_spans where state='ready'));
select pg_temp.is('is being written down',speech_accept(pg_temp.got(pg_temp.got('phone')),pg_temp.got('sent')::uuid)->>'state','go');
select pg_temp.later(10); select pg_temp.speaks(:'bo',12,0); select pg_temp.is('before',pg_temp.spans(),'Alex. Alex Bo…');
select pg_temp.answer(:'bo','no'); select pg_temp.is('Mage stops for the whole table',pg_temp.waits(),true); select pg_temp.is('the DM sees who withdrew',pg_temp.answers(),'Alex yes, Bo no');
select pg_temp.is('only what is written down stays',pg_temp.spans()||pg_temp.levels(),'Alex.0');
select pg_temp.is('the rest is not sent any more',speech_accept(pg_temp.got(pg_temp.got('phone')),pg_temp.got('sent')::uuid)->>'state','done');
select speech_save(pg_temp.got(pg_temp.got('phone')),pg_temp.got('sent')::uuid,'Too late.'); select pg_temp.is('what comes back too late is dropped',pg_temp.words(),'Hello.');
select pg_temp.is('their phone is told to stop',pg_temp.report(:'bo')->>'status','ended'); select pg_temp.is('and is done at once',pg_temp.report(:'bo',state=>'left')-'{now,decided,end}'::text[],'{"hold":true,"wait":2000,"spans":[],"status":"active"}'::jsonb);
select pg_temp.is('the others keep their microphones off',pg_temp.report(:'ada')->'hold','true'::jsonb);
select pg_temp.later(30); select pg_temp.speaks(:'ada'); select pg_temp.phone(:'bo'); select pg_temp.is('they accept again',pg_temp.waits(),false);
select pg_temp.later(10); select pg_temp.report(:'ada',:'ada',200,28); select pg_temp.report(:'dm'),pg_temp.report(:'bo');
select pg_temp.is('what was said in between is never used',pg_temp.spans()||pg_temp.levels(),'Alex.0');
select pg_temp.later(10); select pg_temp.speaks(:'bo'); select pg_temp.sends('Goodbye.'); select pg_temp.is('and Mage carries on',pg_temp.words(),'Hello. Goodbye.');
-- Whoever leaves the table does not stop the others, and their phone still sends their last words.
select pg_temp.later(10); select pg_temp.speaks(:'bo'); select pg_temp.answer(:'bo','away'); select pg_temp.is('the others carry on',pg_temp.waits(),false);
select pg_temp.is('a phone that leaves',(pg_temp.report(:'bo')->>'status')||jsonb_array_length(pg_temp.report(:'bo')->'spans'),'ended1');
select pg_temp.sends('Good night.'); select pg_temp.is('their last words',pg_temp.words(),'Hello. Goodbye. Good night.');
select pg_temp.later(10); select pg_temp.speaks(:'ada'); select pg_temp.is('the next ones',pg_temp.spans(),'Alex. Bo. Bo. Alex');

-- ── A phone without a connection ──
select pg_temp.start(); select pg_temp.phone(:'dm'),pg_temp.phone(:'ada'),pg_temp.phone(:'bo');
select pg_temp.later(60); select pg_temp.report(:'dm'),pg_temp.report(:'bo'); select pg_temp.answer(:'bo','no'); select pg_temp.later(60); select pg_temp.report(:'dm'); select pg_temp.phone(:'bo');
select pg_temp.later(60); select pg_temp.report(:'dm'),pg_temp.report(:'bo');
-- Alex's phone heard them speak three times: before, while Mage waited, and after.
select pg_temp.report(:'ada',:'ada',700,680),pg_temp.report(:'ada',:'ada',400,380); select pg_temp.is('neither counts',pg_temp.spans(),null::text);
update transcript_members set upto=upto-400 where player_id=:'ada' and transcript_id=pg_temp.t(); select pg_temp.report(:'ada',:'ada',200,180);
select pg_temp.is('the last does',pg_temp.spans(),'Alex…');

-- ── Someone joins or leaves the chronicle ──
select pg_temp.start(); select pg_temp.phone(:'dm'),pg_temp.phone(:'ada'),pg_temp.phone(:'bo'); select pg_temp.later(20); select pg_temp.speaks(:'ada');
insert into session_members(session_id,player_id) values(:'s',:'cy'); select pg_temp.news();
select pg_temp.is('Mage waits for whoever is new',pg_temp.report(:'dm')->'hold','true'::jsonb); select pg_temp.is('and the apps hear of it',pg_temp.news(),true);
select pg_temp.report(:'dm'); select pg_temp.is('once',pg_temp.news(),false); select pg_temp.is('they are on the list',pg_temp.answers(),'Alex yes, Bo yes, Cy -');
select pg_temp.is('they are asked',pg_temp.sees(:'cy','waiting')||pg_temp.sees(:'cy','answer'),'[true, null]'::jsonb); select pg_temp.is('and heard nothing yet',pg_temp.spans(),null::text);
select pg_temp.answer(:'cy','yes'); select pg_temp.is('goes on',pg_temp.waits(),false);
select pg_temp.answer(:'cy','no'); delete from session_members where player_id=:'cy';
select pg_temp.is('nor for whoever has left the chronicle',pg_temp.report(:'dm')->'hold','false'::jsonb);
insert into session_members(session_id,player_id,joined_at) values(:'s',:'cy',clock_timestamp()); select pg_temp.is('whoever comes back is asked again',pg_temp.answers(),'Alex yes, Bo yes, Cy -'); select pg_temp.is('in their app as well',pg_temp.sees(:'cy','answer'),'null'::jsonb);
select pg_temp.is('and Mage waits',pg_temp.report(:'dm')->'hold','true'::jsonb); select pg_temp.absent(:'cy'); select pg_temp.is('the DM may say that they are not here',pg_temp.answers(),'Alex yes, Bo yes, Cy absent'); delete from session_members where player_id=:'cy';
insert into session_members(session_id,player_id) values(:'s',:'dm'); select pg_temp.is('a DM who is in their own chronicle as well',pg_temp.report(:'dm')->'hold','false'::jsonb); select pg_temp.is('is not on the list',pg_temp.answers(),'Alex yes, Bo yes');
delete from session_members where player_id=:'dm';

-- ── The end ──
select pg_temp.start(); select pg_temp.phone(:'dm'),pg_temp.phone(:'ada');
select pg_temp.later(1500); select pg_temp.report(:'dm'); select pg_temp.later(1500); select pg_temp.report(:'dm');
select pg_temp.is('Mage waits as long as a phone does',pg_temp.waits(),true);
select pg_temp.later(60); select pg_temp.me(:'dm'); select end_transcript(pg_temp.t());
select pg_temp.fails('select pg_temp.answer('''||:'bo'||''',''yes'')','This recording has ended'); select pg_temp.fails('select pg_temp.absent('''||:'bo'||''')','This recording has ended');
select pg_temp.report(:'ada',:'ada',40,20); select pg_temp.is('nothing from before counts then either',pg_temp.levels()||coalesce(pg_temp.spans(),''),'0');
update transcripts set ended_at=ended_at-interval '1 minute' where id=pg_temp.t(); select pg_temp.put('r',pg_temp.report(:'ada',:'ada',300,250)::text);
select pg_temp.is('nor what comes later',pg_temp.levels()||coalesce(pg_temp.spans(),''),'0');
select pg_temp.is('and the phones are done',(pg_temp.got('r')::jsonb->>'status')||((pg_temp.got('r')::jsonb->>'decided')::bigint>=(pg_temp.got('r')::jsonb->>'end')::bigint),'endedtrue');
select pg_temp.start(); select pg_temp.phone(:'dm'); select pg_temp.later(1900); select pg_temp.is('without any phone it ends by itself',pg_temp.sees(:'dm','id'),null::jsonb);

-- ── Older versions of Mage DM ──
select pg_temp.me(:'dm'); select pg_temp.put('t',start_transcript(:'s')::text); select pg_temp.phone(:'dm'),pg_temp.phone(:'ada');
select pg_temp.is('they do not ask',pg_temp.sees(:'bo','asks')||pg_temp.sees(:'bo','waiting'),'[false, false]'::jsonb); select pg_temp.is('so there is no list',pg_temp.sees(:'dm','asked'),'null'::jsonb);
select pg_temp.later(20); select pg_temp.speaks(:'ada'); select pg_temp.is('they record as before',pg_temp.spans(),'Alex'); select pg_temp.is('without a hold',pg_temp.report(:'dm')->'hold','false'::jsonb);
select pg_temp.fails('select pg_temp.answer('''||:'bo'||''',''no'')','This recording was started with an older version of Mage DM%');
select pg_temp.me(:'dm'); select pg_temp.is('nor does it change under way',ask_to_record(:'s')::text,pg_temp.got('t')); select pg_temp.is('it goes on',pg_temp.waits(),false);

-- ── A chronicle without players ──
insert into game_sessions(id,dm_id,name) values('00000000-0000-4000-8000-0000000000ab',:'dm','Alone'); select pg_temp.me(:'dm');
select pg_temp.put('t',ask_to_record('00000000-0000-4000-8000-0000000000ab')::text); select pg_temp.is('there is nobody to wait for',(select agreed is not null from transcript_progress where transcript_id=pg_temp.t()),true);

-- ── Who may do what ──
select pg_temp.start(); select pg_temp.me(:'eve');
select pg_temp.is('strangers see nothing',my_transcripts(),'[]'::jsonb); select pg_temp.fails('select pg_temp.answer('''||:'eve'||''',''yes'')','This recording is not available to you');
select pg_temp.fails(format('select mark_absent(%L,%L,true)',pg_temp.t(),:'bo'),'This recording is not available to you');
set local role authenticated; select pg_temp.me(:'ada');
select pg_temp.fails('select * from transcript_answers','permission denied%'); select pg_temp.fails('insert into transcript_answers values(null,null,null)','permission denied%');
select pg_temp.fails('select settle_recording(null)','permission denied%'); select answer_recording(pg_temp.t(),'yes');
reset role; set local role anon; select pg_temp.me(null);
select pg_temp.fails('select ask_to_record(null)','permission denied%'); select pg_temp.fails('select answer_recording(null,null)','permission denied%'); select pg_temp.fails('select mark_absent(null,null,true)','permission denied%');
select pg_temp.fails('select * from transcript_answers','permission denied%'); reset role;
delete from transcripts where id=pg_temp.t(); select pg_temp.is('answers go with the recording',(select count(*)::int from transcript_answers where transcript_id=pg_temp.t()),0);
rollback;
\echo Consent rules passed
