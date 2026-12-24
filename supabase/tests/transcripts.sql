-- Rules of migrations 019, which 020 keeps, and 021. Disposable, empty database only.
-- Rolls everything back.
\set ON_ERROR_STOP on
begin;
do $$ begin if exists(select from public.profiles) then raise exception 'Requires an empty database'; end if; end $$;
create temp table v(k text primary key,x text); grant all on v to public;
create function pg_temp.me(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub',coalesce(p::text,''),true) $$;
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
insert into auth.users(id,email) values(:'dm','dee@example.com'),(:'ada','ada@example.com'),(:'eve','eve@example.com');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Alex'),(:'eve','Eve');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA');
insert into session_members(session_id,player_id) values(:'s',:'ada');
insert into characters(session_id,player_id,name,sheet) values(:'s',:'ada','Mara Voss','{}');

-- Every recording uses the owner's credit, so only DMs the owner has approved may start
-- one. The owner goes by the email of the account, and always gets the whole list back.
insert into game_sessions(dm_id,name) values(:'eve','Hers');
select pg_temp.fails('select * from allow_recording(''nobody@example.com'')','No Mage account uses nobody@example.com%');
do $$ begin
  assert (select count(*)=0 from allow_recording()),'nobody at first';
  assert (select array_agg(email)=array['eve@example.com'] from allow_recording(' Eve@Example.com ')),'approved, however the email is written';
  assert (select array_agg(email)=array['eve@example.com'] from allow_recording('eve@example.com')),'approved twice is approved once';
end $$;
-- That approves nobody else, and the apps can neither see the list nor change it.
set local role authenticated; select pg_temp.me(:'dm');
select pg_temp.fails(format('select start_transcript(%L)',:'s'),'Recording isn''t switched on%');
select pg_temp.fails('select * from recording_dms','permission denied%');
select pg_temp.fails(format('insert into recording_dms values(%L)',:'dm'),'permission denied%');
select pg_temp.fails('select * from allow_recording(''dee@example.com'')','permission denied%');
reset role; set local role anon;
select pg_temp.fails('select * from recording_dms','permission denied%'); select pg_temp.fails('select * from allow_recording()','permission denied%');
reset role;
insert into auth.users(id,email) values(gen_random_uuid(),'zoe@example.com');
do $$ begin
  assert (select array_agg(email||' '||name)=array['dee@example.com Dee','eve@example.com Eve'] from allow_recording('dee@example.com')),'one more';
  assert (select array_agg(email)=array['dee@example.com','eve@example.com','zoe@example.com'] from allow_recording('zoe@example.com')),'even before signing in for the first time';
  delete from auth.users where email='zoe@example.com';
  assert (select array_agg(email)=array['dee@example.com','eve@example.com'] from allow_recording()),'gone with the account';
end $$;

set local role authenticated;
-- Only the DM starts, and a second start returns the same recording.
select pg_temp.me(:'ada'); select pg_temp.fails(format('select start_transcript(%L)',:'s'),'Only the chronicle DM%');
select pg_temp.me(:'dm'); insert into v select 't',start_transcript(:'s');
select 1/(start_transcript(:'s')::text=(select x from v where k='t'))::int;
-- A DM who is no longer approved finishes the recording that is running.
reset role; do $$ begin assert (select array_agg(email)=array['eve@example.com'] from allow_recording('dee@example.com',false)),'only the DM is removed'; end $$;
set local role authenticated; select 1/(start_transcript(:'s')::text=(select x from v where k='t'))::int;
insert into v select 'dm',join_transcript((select x from v where k='t')::uuid);
select pg_temp.me(:'ada'); insert into v select 'ada',join_transcript((select x from v where k='t')::uuid);
select 1/(jsonb_array_length(my_transcripts())=1 and my_transcripts()#>>'{0,dm}'='false' and jsonb_array_length(my_transcripts()#>'{0,people}')=2)::int;
-- Outsiders see and join nothing.
select pg_temp.me(:'eve'); select 1/(my_transcripts()='[]' and not exists(select from transcripts))::int;
select pg_temp.fails(format('select join_transcript(%L)',(select x from v where k='t')),'%not available%');
select pg_temp.fails(format('select end_transcript(%L)',(select x from v where k='t')),'Only the chronicle DM%');
-- Nobody reads the working tables, or calls the internal functions.
select pg_temp.fails('select * from transcript_members','permission denied%');
select pg_temp.fails('select * from transcript_levels','permission denied%');
select pg_temp.fails('insert into transcript_lines(transcript_id,name,at,text) values(gen_random_uuid(),''x'',now(),''x'')','permission denied%');
select pg_temp.fails(format('select decide_speech(%L,1,1)',:'s'),'permission denied%');
select pg_temp.fails('select pass_holder(''x'')','permission denied%');

-- The recorder has a pass and no account.
reset role; set local role anon; select pg_temp.me(null);
-- Not signed in: no rows, and nothing but ids could ever be asked for.
do $$ begin assert not exists(select id from transcripts),'recordings hidden without an account'; end $$;
select pg_temp.fails('select title from transcripts','permission denied%'); select pg_temp.fails('select text from transcript_lines','permission denied%');
select pg_temp.fails('select my_transcripts()','permission denied%');
select pg_temp.fails('select speech_tick(''nope'',''on'',1,-60,''[]'')','%no longer valid');
select pg_temp.fails(format('select speech_tick(%L,''on'',1,-60,''{}'')',(select x from v where k='ada')),'Unreadable%');
reset role;
update transcripts set started_at=started_at-interval '10 minutes';
update transcript_progress set decided=(select speech_frame(started_at) from transcripts);
update transcript_members set upto=(select decided from transcript_progress);
insert into v select 'f',decided+10 from transcript_progress;
set local role anon;
create function pg_temp.say(who text,at integer,levels jsonb,own boolean default false,upto integer default null,state text default 'on') returns jsonb language sql as $$
  select speech_tick((select x from v where k=who),state,(select x from v where k='f')::bigint+coalesce(upto,at+39),-60,
    case when levels='[]' then '[]' else jsonb_build_array(jsonb_build_object('f',(select x from v where k='f')::bigint+at,'v',levels,'own',own)) end) $$;
create function pg_temp.lv(l integer) returns jsonb language sql as $$ select jsonb_agg(l) from generate_series(1,20) $$;
-- Each teaches the phones their voice, then they speak in turn.
select pg_temp.say('dm',0,pg_temp.lv(-30),true),pg_temp.say('ada',0,pg_temp.lv(-45));
select pg_temp.say('ada',40,pg_temp.lv(-32),true),pg_temp.say('dm',40,pg_temp.lv(-44));
select pg_temp.say('dm',80,pg_temp.lv(-36)),pg_temp.say('ada',80,pg_temp.lv(-51));   -- the DM, quietly
select pg_temp.say('ada',120,pg_temp.lv(-26)),pg_temp.say('dm',120,pg_temp.lv(-38)); -- Ada, loudly
-- Then soft music, which is as loud on both phones and is nobody's.
insert into v select 'd1',pg_temp.say('dm',160,pg_temp.lv(-51))#>>'{}'; insert into v select 'a1',pg_temp.say('ada',160,pg_temp.lv(-50))#>>'{}';
insert into v select 'd1b',pg_temp.say('dm',160,'[]')#>>'{}';
reset role;
do $$ begin
  assert (select x::jsonb->'spans' from v where k='d1b')=(select jsonb_agg(jsonb_build_object('id',id,'from',from_f,'to',to_f,'head',1,'tail',1)) from transcript_spans where phone='00000000-0000-4000-8000-00000000000a'),'one span for the DM, repeated until done';
  assert (select count(*)=2 and bool_and(speaker=phone and state='ready') from transcript_spans),'two spans';
  assert (select from_f-(select x::bigint from v where k='f') between 118 and 122 from transcript_spans where speaker='00000000-0000-4000-8000-00000000000b'),'right time';
end $$;
insert into v select 'ds',id from transcript_spans where phone=:'dm'; insert into v select 'as',id from transcript_spans where phone=:'ada';
set local role anon;
-- Only the phone that owns the stretch may send it, once at a time.
select 1/(speech_accept((select x from v where k='ada'),(select x from v where k='ds')::uuid)->>'state'='done')::int;
insert into v select 'go',speech_accept((select x from v where k='dm'),(select x from v where k='ds')::uuid);
select 1/((select x::jsonb->>'state' from v where k='go')='go' and (select x::jsonb->'names' from v where k='go')='["Alex", "Mara Voss"]')::int;
select 1/(speech_accept((select x from v where k='dm'),(select x from v where k='ds')::uuid)->>'state'='wait')::int;
select speech_save((select x from v where k='ada'),(select x from v where k='ds')::uuid,'forged');
select speech_save((select x from v where k='dm'),(select x from v where k='ds')::uuid,null,'balance');
reset role; do $$ begin assert (select problem='balance' from transcripts) and not exists(select from transcript_lines),'problem shown'; end $$; set local role anon;
select 1/(speech_accept((select x from v where k='dm'),(select x from v where k='ds')::uuid)->>'state'='go')::int;
select speech_save((select x from v where k='dm'),(select x from v where k='ds')::uuid,' The door creaks open. ');
select speech_save((select x from v where k='dm'),(select x from v where k='ds')::uuid,'twice');
do $$ begin assert not exists(select id from transcript_lines),'lines hidden without an account'; end $$;
select 1/(speech_accept((select x from v where k='dm'),(select x from v where k='ds')::uuid)->>'state'='done')::int;
select speech_accept((select x from v where k='ada'),(select x from v where k='as')::uuid);
select speech_save((select x from v where k='ada'),(select x from v where k='as')::uuid,'I ready my wand.');
reset role;
do $$ begin
  assert (select array_agg(name||': '||text order by at)=array['Storyteller: The door creaks open.','Alex (Mara Voss): I ready my wand.'] from transcript_lines),'named lines';
  assert (select problem='' and spent between 8 and 16 from transcripts,transcript_progress),'counted once';
end $$;
insert into v select 'dl',id from transcript_lines where speaker=:'dm'; insert into v select 'al',id from transcript_lines where speaker=:'ada';

set local role authenticated;
-- Corrections.
select pg_temp.me(:'ada'); select 1/(count(*)=2)::int from transcript_lines;
select edit_line((select x from v where k='al')::uuid,' I raise my wand. ');
select pg_temp.fails(format('select edit_line(%L,''x'')',(select x from v where k='dl')),'You can only%');
select pg_temp.fails(format('select delete_line(%L)',(select x from v where k='dl')),'You can only%');
select pg_temp.fails(format('select assign_line(%L,null)',(select x from v where k='al')),'Only the chronicle DM%');
select pg_temp.fails(format('select edit_line(%L,''  '')',(select x from v where k='al')),'A line needs%');
select pg_temp.fails(format('select transcript_speakers(%L)',:'s'),'Only the chronicle DM%');
select pg_temp.me(:'eve'); select 1/(count(*)=0)::int from transcript_lines;
select pg_temp.fails(format('select edit_line(%L,''x'')',(select x from v where k='al')),'You can only%');
select pg_temp.me(:'dm');
select 1/(transcript_speakers(:'s')#>>'{0,name}'='Storyteller' and jsonb_array_length(transcript_speakers(:'s'))=2)::int;
select assign_line((select x from v where k='al')::uuid,:'dm');
select 1/(name='Storyteller' and text='I raise my wand.' and edited)::int from transcript_lines where id=(select x from v where k='al')::uuid;
select assign_line((select x from v where k='al')::uuid,null);
select 1/(name='Unknown speaker')::int from transcript_lines where id=(select x from v where k='al')::uuid;
select pg_temp.fails(format('select assign_line(%L,%L)',(select x from v where k='al'),:'eve'),'That person%');
select rename_transcript((select x from v where k='t')::uuid,'  First night ');
select pg_temp.fails(format('select delete_transcript(%L)',(select x from v where k='t')),'%once it has ended');

-- Ada was cut off while the DM carried on. Her late report still counts.
reset role; update transcript_progress set resumed_at=resumed_at-interval '1 minute';
update transcript_members set seen_at=seen_at-interval '1 minute' where player_id=:'ada'; set local role anon;
select pg_temp.say('dm',200,'[]',false,260);
select pg_temp.say('ada',200,pg_temp.lv(-31));
reset role; do $$ begin assert exists(select from transcript_spans where speaker='00000000-0000-4000-8000-00000000000b' and state<>'done'),'late speech kept'; end $$;
-- The limit stops spending.
update transcript_spans set state='ready' where state='open'; update transcript_progress set spent=21599;
insert into v select 'late',id from transcript_spans where state='ready' limit 1; set local role anon;
select 1/(speech_accept((select x from v where k='ada'),(select x from v where k='late')::uuid)->>'state'='done')::int;
reset role; do $$ begin assert (select problem='limit' and spent=21599 from transcripts,transcript_progress),'limit'; end $$;

-- A player who leaves the chronicle loses the pass at once. Their lines stay.
delete from session_members where player_id=:'ada'; set local role anon;
select pg_temp.fails(format('select speech_tick(%L,''on'',1,-60,''[]'')',(select x from v where k='ada')),'%no longer valid');
reset role;
-- It ends by itself after half an hour of silence, and passes stop a day later.
update transcript_progress set heard_at=now()-interval '31 minutes'; update transcripts set started_at=now()-interval '2 hours'; set local role authenticated; select pg_temp.me(:'dm');
select 1/(my_transcripts()='[]')::int; select 1/(status='ended' and title='First night')::int from transcripts;
reset role; set local role anon; select 1/(pg_temp.say('dm',300,'[]')->>'status'='ended')::int;
-- What describes a voice stays while a phone may still report, and no longer.
reset role; do $$ begin assert exists(select from transcript_voices),'voices kept for late reports'; end $$;
update transcript_members set state='left' where player_id=:'ada'; set local role anon; select pg_temp.say('dm',300,'[]',false,1000000);
reset role; do $$ begin assert not exists(select from transcript_voices) and not exists(select from transcript_levels),'voices deleted at the end'; end $$;
insert into transcript_voices select id,:'ada',:'ada',-30,20 from transcripts;
update transcripts set ended_at=now()-interval '25 hours'; set local role authenticated; select pg_temp.me(:'dm'); select my_transcripts();
reset role; do $$ begin assert not exists(select from transcript_voices),'voices deleted after a day'; end $$;
set local role anon;
select pg_temp.fails(format('select speech_tick(%L,''on'',1,-60,''[]'')',(select x from v where k='dm')),'%no longer valid');
reset role; set local role authenticated; select delete_transcript((select x from v where k='t')::uuid);
select pg_temp.fails(format('select start_transcript(%L)',:'s'),'Recording isn''t switched on%'); -- and starts no other
reset role; do $$ begin assert not exists(select from transcript_lines) and not exists(select from transcript_spans),'all gone'; end $$;
rollback;
\echo Transcript rules passed
