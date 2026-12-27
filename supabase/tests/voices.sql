-- Rules of migration 020: where lines end, whose voice it is, and what is kept of a
-- voice. Disposable, empty database only. Rolls everything back.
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
\set s '00000000-0000-4000-8000-0000000000aa'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'bo');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Alex'),(:'bo','Bo');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA'); insert into recording_dms values(:'dm');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo');
insert into story_pages(session_id,title,content) values(:'s','One','They met Porthos Fitz-Empress in Doissetep. Later Porthos Fitz-Empress fell. The Nephandi came to Horizon, then to Horizon again.');

-- Starts a recording that everyone joins, ten minutes ago, so that the test sets the time.
create function pg_temp.record(joining uuid[]) returns void language plpgsql as $$
declare t uuid; u uuid;
begin
  perform pg_temp.me('00000000-0000-4000-8000-00000000000a'); t := start_transcript('00000000-0000-4000-8000-0000000000aa'); perform pg_temp.put('t',t::text);
  foreach u in array joining loop perform pg_temp.me(u); perform pg_temp.put(u::text,join_transcript(t)); end loop;
  update transcripts set started_at=started_at-interval '10 minutes' where id=t;
  update transcript_progress set decided=(select speech_frame(started_at) from transcripts where id=t) where transcript_id=t;
  perform pg_temp.put('f',(select decided+10 from transcript_progress where transcript_id=t)::text);
  update transcript_members set upto=(select decided from transcript_progress where transcript_id=t),since=0 where transcript_id=t;
end $$;
-- One phone reports 20 frames from `at` on, with a voice made of the same letter.
create function pg_temp.say(who uuid,at integer,level integer,letter text default null,own boolean default false,size integer default 20,upto integer default null,state text default 'on') returns jsonb language sql as $$
  select speech_tick(pg_temp.got(who::text),state,pg_temp.got('f')::bigint+coalesce(upto,at+39),-60,case when level is null then '[]' else jsonb_build_array(jsonb_build_object(
    'f',pg_temp.got('f')::bigint+at,'v',(select jsonb_agg(level) from generate_series(1,size)),'p',(select jsonb_agg(20) from generate_series(1,size)),'own',own,'s',repeat(letter,12*size))) end) $$;
create function pg_temp.person(p uuid) returns jsonb language sql as $$ select x from jsonb_array_elements(my_transcripts()#>'{0,people}') x where x->>'id'=p::text $$;

-- ── Where lines end ──
select pg_temp.record(array[:'dm',:'ada',:'bo']::uuid[]);
create function pg_temp.grow(who uuid,a integer,b integer) returns void language sql as $$
  select grow_span(pg_temp.got('t')::uuid,who,who,f) from generate_series(a,b) f $$;
create function pg_temp.lines() returns text language sql as $$
  select string_agg(right(speaker::text,1)||from_f||'-'||to_f||case state when 'open' then '…' else '' end,' ' order by from_f,to_f) from transcript_spans where transcript_id=pg_temp.got('t')::uuid $$;
select pg_temp.grow(:'ada',100,110),pg_temp.grow(:'ada',114,116); select pg_temp.is('a short pause does not end a line',pg_temp.lines(),'b100-116…');
select pg_temp.grow(:'ada',119,120); select pg_temp.is('in a longer line a pause of half a second does',pg_temp.lines(),'b100-116 b119-120…');
delete from transcript_spans;
select pg_temp.grow(:'ada',100,110),pg_temp.grow(:'bo',111,112),pg_temp.grow(:'ada',113,120);
select pg_temp.is('what follows a reply is a new line below it',pg_temp.lines(),'b100-110 c111-112… b113-120…');
delete from transcript_spans;
select pg_temp.grow(:'ada',100,110),pg_temp.grow(:'bo',111,111),pg_temp.grow(:'ada',112,120);
select pg_temp.is('a cough is no reply',pg_temp.lines(),'b100-120… c111-111…');
select close_spans(pg_temp.got('t')::uuid,130); select pg_temp.is('and gets no line',pg_temp.lines(),'b100-120');
delete from transcript_spans;
select pg_temp.grow(:'ada',100,260); select pg_temp.is('25 seconds without a pause are cut',pg_temp.lines(),'b100-199 b200-260…');
delete from transcript_spans;
select pg_temp.is('line_pause',array[line_pause(1,10),line_pause(1,30),line_pause(1,60)],array[3,1,0]);

-- ── Voices ──
-- Reading the lines teaches how a voice sounds on every phone, and what it is like on
-- one's own phone is kept.
select pg_temp.is('nothing kept yet',(select count(*)::int from kept_voices),0);
select pg_temp.me(:'dm'); select pg_temp.is('not known yet',pg_temp.person(:'dm')->'ready','false'::jsonb);
set local role anon;
select pg_temp.say(:'dm',0,-30,'S',true),pg_temp.say(:'ada',0,-45,'R'),pg_temp.say(:'bo',0,-46);
select pg_temp.say(:'dm',40,-44,'P'),pg_temp.say(:'ada',40,-32,'J',true),pg_temp.say(:'bo',40,-47);
select pg_temp.say(:'dm',80,null),pg_temp.say(:'ada',80,null),pg_temp.say(:'bo',80,null);
reset role;
select pg_temp.is('two voices kept',(select string_agg(right(speaker::text,1)||round(sound[1]::numeric,1)||'/'||cardinality(sound)||'/'||pitch,' ' order by speaker) from kept_voices),'a0.5/12/20 b-1.0/12/20');
select pg_temp.is('the sound on another phone is known, but not kept',(select round(sound[1]::numeric,2) from transcript_voices where speaker=:'dm' and phone=:'ada'),0.33);
select pg_temp.is('a phone that sends no letters',(select sounds from transcript_voices where speaker=:'dm' and phone=:'bo'),0);
select pg_temp.is('after a lesson it looks back soon',(select look_at=spoken from transcript_progress),true);
set local role authenticated; select pg_temp.me(:'dm');
select pg_temp.is('known now',pg_temp.person(:'dm')->'ready','true'::jsonb); select pg_temp.is('when they read',my_voice()>now()-interval '1 minute',true);
select pg_temp.me(:'bo'); select pg_temp.is('nothing about Bo',my_voice(),null::timestamptz);
-- Nobody can read what describes a voice, or act as the function does.
select pg_temp.fails('select * from kept_voices','permission denied%'); select pg_temp.fails('select * from transcript_voices','permission denied%');
select pg_temp.fails(format('select speech_heard(%L)',pg_temp.got('t')),'permission denied%');
select pg_temp.fails(format('select speech_learned(%L,1,''[]'',''{}'',''[]'')',pg_temp.got('t')),'permission denied%');
select pg_temp.fails('select learn_voice(null,null,null,null,null,null,null)','permission denied%');
reset role; set local role anon; select pg_temp.me(null);
select pg_temp.fails('select my_voice()','permission denied%'); select pg_temp.fails('select * from kept_voices','permission denied%');
select pg_temp.fails(format('select speech_heard(%L)',pg_temp.got('t')),'permission denied%');
reset role;
select pg_temp.is('who may call what: '||who,(select string_agg(proname,' ' order by proname) from pg_proc where pronamespace='public'::regnamespace
    and has_function_privilege(who,oid,'execute') and (prosrc~'transcript|kept_voices|recording' or proname~'transcript|speech|line|voice|names')),calls)
  from (values ('anon','speech_accept speech_save speech_tick'),('service_role','speech_heard speech_learned'),
    ('authenticated','answer_recording ask_to_record assign_line can_read_transcript delete_line delete_transcript edit_line end_transcript forget_voice join_transcript mark_absent may_share_rulebooks my_transcripts my_voice rename_transcript speech_accept speech_save speech_tick start_transcript transcript_speakers')) x(who,calls);
set local role anon;

-- Letters that make no sense do no harm.
select speech_tick(pg_temp.got(:'bo'),'on',pg_temp.got('f')::bigint+120,-60,jsonb_build_array(jsonb_build_object('f',pg_temp.got('f')::bigint+120,'v','[-40]'::jsonb,'s','x')));
-- Bo has not read, speaks, and is asked after when their line is sent.
select pg_temp.say(:'dm',122,-47,'P'),pg_temp.say(:'ada',122,-47,'P'),pg_temp.say(:'bo',122,-31,'Y');
select pg_temp.say(:'dm',162,null),pg_temp.say(:'ada',162,null),pg_temp.say(:'bo',162,null);
reset role;
select pg_temp.put('line',(select id::text from transcript_spans where state='ready' limit 1)),pg_temp.put('phone',(select phone::text from transcript_spans where state='ready' limit 1));
select pg_temp.is('speech was counted',(select spoken between 12 and 22 from transcript_progress),true);
set local role anon;
select pg_temp.put('go',speech_accept(pg_temp.got(pg_temp.got('phone')),pg_temp.got('line')::uuid)::text);
select pg_temp.is('time to look back',pg_temp.got('go')::jsonb->>'look',pg_temp.got('t'));
select pg_temp.is('names from the chapters are hints',(pg_temp.got('go')::jsonb->'names')@>'["Alex","Bo","Porthos Fitz-Empress","Doissetep","Horizon"]',true);
select speech_save(pg_temp.got(pg_temp.got('phone')),pg_temp.got('line')::uuid,'I wait by the door.');
reset role;
select pg_temp.is('the next look comes later',(select asked=1 and look_at>=spoken+6 from transcript_progress),true);
select pg_temp.is('chapters are read once',(select names@>'{Horizon}' from transcript_progress),true);

set local role service_role;
select pg_temp.put('heard',speech_heard(pg_temp.got('t')::uuid)::text);
reset role;
select pg_temp.is('three phones',jsonb_array_length(pg_temp.got('heard')::jsonb->'phones'),3);
select pg_temp.is('what the DM taught here',pg_temp.got('heard')::jsonb#>>'{phones,0,taught,level}','[-30, -45, -46]');
select pg_temp.is('sound where it is known',(pg_temp.got('heard')::jsonb#>'{phones,0,taught,sound,2}')||'"none"','[null, "none"]'::jsonb);
select pg_temp.is('Bo taught nothing',pg_temp.got('heard')::jsonb#>'{phones,2,taught}','null'::jsonb);
select pg_temp.is('reports are kept to look back',(select count(*)::int from jsonb_array_elements(pg_temp.got('heard')::jsonb->'heard') h where (h->>1)::int=2 and h->>4=repeat('Y',12)),20);
select pg_temp.is('and the line',pg_temp.got('heard')::jsonb#>>'{lines,0,0}',pg_temp.got('line'));

-- What was found: Bo's voice, and that the line was theirs. What people taught stays.
create function pg_temp.learn(upto bigint,sure jsonb,names jsonb) returns void language sql as $$ select speech_learned(pg_temp.got('t')::uuid,upto,jsonb_build_array(
  jsonb_build_object('speaker','00000000-0000-4000-8000-00000000000c','phone','00000000-0000-4000-8000-00000000000c','level',-31,'frames',20,'pitch',25,'sound',(select jsonb_agg(1.5) from generate_series(1,12))),
  jsonb_build_object('speaker','00000000-0000-4000-8000-00000000000c','phone','00000000-0000-4000-8000-00000000000a','level',-47,'frames',20,'pitch',null,'sound',null),
  jsonb_build_object('speaker','00000000-0000-4000-8000-00000000000a','phone','00000000-0000-4000-8000-00000000000a','level',-10,'frames',20,'pitch',1,'sound',null)),sure,names) $$;
create function pg_temp.line() returns text language sql as $$ select name from transcript_lines where span_id=pg_temp.got('line')::uuid $$;
update transcript_spans set speaker=null; update transcript_lines set speaker=null,name='Unknown speaker';
set local role service_role;
select pg_temp.learn(1000,jsonb_build_object(:'bo',true),jsonb_build_array(jsonb_build_object('span',pg_temp.got('line'),'speaker',:'bo')));
reset role;
select pg_temp.is('the line has the right name',pg_temp.line(),'Bo'); select pg_temp.is('an answer',(select asked from transcript_progress),0);
select pg_temp.is('Bo''s voice on two phones',(select string_agg(level||'/'||weight||'/'||guessed||'/'||sounds,' ' order by phone) from transcript_voices where speaker=:'bo'),'-47/0/20/0 -31/0/20/40');
select pg_temp.is('taught voices stay',(select level from transcript_voices where speaker=:'dm' and phone=:'dm'),-30::real);
select pg_temp.is('found voices are not kept',(select count(*)::int from kept_voices where speaker=:'bo'),0);
select pg_temp.me(:'dm'); select pg_temp.is('Bo is known now',pg_temp.person(:'bo')-'{id,name,state,live}'::text[],'{"ready":true,"unsure":false}'::jsonb);
-- Unsure again: Bo is asked to read. A look that took longer than a later one changes nothing.
set local role service_role; select pg_temp.learn(2000,jsonb_build_object(:'bo',false),'[]'); select pg_temp.learn(1500,jsonb_build_object(:'bo',true),'[]'); reset role;
select pg_temp.is('Bo is asked to read',pg_temp.person(:'bo')-'{id,name,state,live}'::text[],'{"ready":false,"unsure":false}'::jsonb);
-- What a person corrected is never changed by the function, and makes it look again soon.
update transcript_progress set look_at=5000;
set local role authenticated; select assign_line((select id from transcript_lines limit 1),:'ada'); reset role;
select pg_temp.is('looks again',(select look_at=spoken from transcript_progress),true);
set local role service_role; select pg_temp.learn(3000,'{}',jsonb_build_array(jsonb_build_object('span',pg_temp.got('line'),'speaker',:'bo')));
select pg_temp.put('heard',speech_heard(pg_temp.got('t')::uuid)::text); reset role;
select pg_temp.is('the DM''s word is final',pg_temp.line(),'Alex'); select pg_temp.is('and is evidence',(pg_temp.got('heard')::jsonb#>'{lines,0}')->3||(pg_temp.got('heard')::jsonb#>'{lines,0}'->4),'[1, true]'::jsonb);
update transcript_lines set named=false,edited=true;
set local role service_role; select pg_temp.learn(4000,'{}',jsonb_build_array(jsonb_build_object('span',pg_temp.got('line'),'speaker',:'bo'))); reset role;
select pg_temp.is('so is a text that someone corrected',pg_temp.line(),'Alex');

-- A phone that was gone did not hear nothing: it did not listen.
update transcript_members set seen_at=seen_at-interval '1 minute' where player_id=:'bo'; update transcript_progress set resumed_at=resumed_at-interval '1 minute',look_at=5000;
set local role anon; select pg_temp.say(:'dm',220,-31,'S'),pg_temp.say(:'ada',220,-46,'R'); select pg_temp.say(:'dm',300,null),pg_temp.say(:'ada',300,null); reset role;
select pg_temp.is('Bo''s phone was not listening',(select since>pg_temp.got('f')::bigint+240 from transcript_members where player_id=:'bo'),true);
select pg_temp.is('Ada''s was',(select since from transcript_members where player_id=:'ada'),0::bigint);
set local role anon; select pg_temp.say(:'bo',345,null); reset role;
select pg_temp.is('when it returns, look again soon',(select look_at=spoken+12 and fresh=spoken from transcript_progress),true);
-- While someone pauses, nothing is heard either.
update transcript_members set since=0; set local role anon; select pg_temp.say(:'bo',400,null,state=>'paused'); select pg_temp.say(:'dm',400,null),pg_temp.say(:'ada',400,null); reset role;
select pg_temp.is('paused',(select array_agg(since>0 order by player_id) from transcript_members),array[false,false,true]);

-- The end: the last words are sent, and what describes voices goes, except what is kept.
set local role anon; select pg_temp.say(:'bo',440,null); select pg_temp.say(:'dm',480,-31,'S',size=>18,upto=>497); select pg_temp.say(:'ada',480,-46,'R',size=>18,upto=>497); reset role;
update transcripts set status='ended',ended_at=to_timestamp((pg_temp.got('f')::bigint+498)/4.0); set local role anon;
select pg_temp.say(:'ada',498,null,upto=>540,state=>'left'); select pg_temp.say(:'bo',498,null,upto=>540,state=>'left'); select pg_temp.say(:'dm',498,null,upto=>540,state=>'left'); reset role;
select pg_temp.is('the last words',(select state from transcript_spans order by to_f desc limit 1),'ready');
select pg_temp.is('voices of the recording are gone',(select count(*)::int from transcript_voices)+(select count(*)::int from transcript_levels),0);
set local role service_role; select pg_temp.learn(9000000000,'{}','[]'); reset role;
select pg_temp.is('and stay away',(select count(*)::int from transcript_voices),0);

-- ── What the DM corrected ──
-- What the phones heard is deleted after eight minutes, but not of lines that the DM gave
-- to someone. These tell for as long as the recording runs whose voice that is.
select pg_temp.record(array[:'dm',:'ada',:'bo']::uuid[]);
create function pg_temp.turn(at integer) returns void language sql as $$ select pg_temp.say('00000000-0000-4000-8000-00000000000a',at,-47,'P'),
  pg_temp.say('00000000-0000-4000-8000-00000000000b',at,-47,'P'),pg_temp.say('00000000-0000-4000-8000-00000000000c',at,-31,'Y') $$;
create function pg_temp.silence(at integer) returns void language sql as $$ select pg_temp.say(player_id,at,null) from transcript_members where transcript_id=pg_temp.got('t')::uuid order by 1 $$;
create function pg_temp.kept() returns text language sql as $$ select string_agg(line||'/'||heard,' ' order by line) from (select (frame-pg_temp.got('f')::bigint)/40 line,count(*) heard from transcript_levels where transcript_id=pg_temp.got('t')::uuid group by 1) l $$;
select pg_temp.turn(n*40) from generate_series(0,5) n; select pg_temp.silence(240);
insert into transcript_lines(transcript_id,span_id,speaker,name,at,text) select transcript_id,id,speaker,'Bo',now(),'x' from transcript_spans where transcript_id=pg_temp.got('t')::uuid;
create function pg_temp.lines_at(numbers integer[]) returns setof uuid language sql as $$ select l.id from transcript_lines l join transcript_spans s on s.id=l.span_id
  where s.transcript_id=pg_temp.got('t')::uuid and (s.from_f-pg_temp.got('f')::bigint)/40=any(numbers) order by s.from_f $$;
select pg_temp.is('six lines',(select count(*)::int from pg_temp.lines_at('{0,1,2,3,4,5}')),6);
select pg_temp.me(:'dm'); select assign_line(l,:'ada') from pg_temp.lines_at('{0,1,2,4}') l;
select pg_temp.silence(2050); select pg_temp.is('of what is older, only the corrected lines stay, when nobody speaks',pg_temp.kept(),'0/60 1/60 2/60 4/60 5/60');
select pg_temp.turn(2100),pg_temp.silence(2200); select pg_temp.is('and when someone does',pg_temp.kept(),'0/60 1/60 2/60 4/60 52/60');
-- Of lines that are corrected later than that nothing is left to learn from.
select pg_temp.me(:'dm'); select assign_line(l,:'ada') from pg_temp.lines_at('{3,5}') l;
set local role service_role; select pg_temp.put('heard',speech_heard(pg_temp.got('t')::uuid)::text); reset role;
select pg_temp.is('the last three tell whose voice that is',(select string_agg(((x->>1)::bigint-pg_temp.got('f')::bigint)/40||case when (x->>4)::boolean then '/'||(x->>3) else '' end,' ' order by x->>1)
  from jsonb_array_elements(pg_temp.got('heard')::jsonb->'lines') x),'1/1 2/1 4/1 52');
select pg_temp.is('with what was heard of them',(select string_agg(distinct (((x->>0)::bigint-pg_temp.got('f')::bigint)/40)::text,' ') from jsonb_array_elements(pg_temp.got('heard')::jsonb->'heard') x),'1 2 4 52');
update transcripts set status='ended',ended_at=to_timestamp((pg_temp.got('f')::bigint+2240)/4.0) where id=pg_temp.got('t')::uuid;
select pg_temp.say(p,2240,null,upto=>2300,state=>'left') from unnest(array[:'dm',:'ada',:'bo']::uuid[]) p;
select pg_temp.is('until the recording ends',pg_temp.kept(),null::text);
delete from transcript_lines where transcript_id=pg_temp.got('t')::uuid;

-- ── The next evening ──
select pg_temp.record(array[:'dm',:'ada',:'bo']::uuid[]);
select pg_temp.me(:'dm'); select pg_temp.is('who read before need not read again',(select jsonb_agg(x->'ready' order by x->>'id') from jsonb_array_elements(my_transcripts()#>'{0,people}') x),'[true, true, false]'::jsonb);
select pg_temp.is('their voice came along',(select string_agg(right(speaker::text,1)||weight||'/'||guessed||'/'||sounds,' ' order by speaker) from transcript_voices),'a0/0/40 b0/0/40');
set local role service_role; select pg_temp.put('heard',speech_heard(pg_temp.got('t')::uuid)::text); reset role;
select pg_temp.is('nothing heard yet',pg_temp.got('heard')::jsonb->'heard','[]'::jsonb);
update transcript_progress set decided=decided+100; update transcript_members set since=0;
set local role service_role; select pg_temp.put('heard',speech_heard(pg_temp.got('t')::uuid)::text); reset role;
select pg_temp.is('the function gets the kept voice',round((pg_temp.got('heard')::jsonb#>>'{phones,1,kept,sound,0}')::numeric,1),-1.0);
-- If the function does not answer, because it is an older one, everyone reads as before.
update transcript_progress set asked=4; select pg_temp.is('no answer',pg_temp.person(:'ada')-'{id,name,state,live}'::text[],'{"ready":false,"unsure":true}'::jsonb);
update transcript_progress set asked=0;
-- Reading again starts afresh, and what was read replaces what was kept.
set local role authenticated; select pg_temp.me(:'ada'); select forget_voice(pg_temp.got('t')::uuid);
select pg_temp.is('forgotten',my_voice(),null::timestamptz); select pg_temp.is('not known',pg_temp.person(:'ada')->'ready','false'::jsonb);
reset role; select pg_temp.is('only theirs',(select string_agg(right(speaker::text,1),'') from kept_voices),'a'); update transcript_progress set decided=decided-100;
set local role anon; select pg_temp.say(:'dm',40,-44,'P'),pg_temp.say(:'ada',40,-32,'V',true),pg_temp.say(:'bo',40,-47,'P'); select pg_temp.say(:'dm',80,null),pg_temp.say(:'ada',80,null),pg_temp.say(:'bo',80,null); reset role;
select pg_temp.is('the new reading',(select sound[1] from kept_voices where speaker=:'ada'),1::real);
-- Forgetting without a recording forgets everywhere.
set local role authenticated; select pg_temp.me(:'ada'); select forget_voice(null); reset role;
select pg_temp.is('forgotten everywhere',(select count(*)::int from transcript_voices where speaker=:'ada')+(select count(*)::int from kept_voices where speaker=:'ada'),0);
-- An account that is deleted takes its voice along.
delete from auth.users where id=:'dm'; select pg_temp.is('no voice without an account',(select count(*)::int from kept_voices),0);
rollback;
\echo Voice rules passed
