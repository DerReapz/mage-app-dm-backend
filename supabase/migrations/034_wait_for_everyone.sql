-- Requires 021. Safe to re-run.
-- 1. Mage writes nothing down until every player in the chronicle has accepted being
--    recorded. A player who withdraws stops it for the whole table. Recordings started
--    with a version of Mage DM before 2.4.24 do not ask. See supabase/TRANSCRIPTS.md.
-- 2. Only the people in a chronicle can list, add or delete its map pictures. Before,
--    every account could, for all chronicles.
-- 3. Joining a chronicle takes the invite code. Before, its internal id was enough.
begin;

alter table public.transcripts add column if not exists asks boolean not null default false;
-- Speech after this frame counts. Null while Mage waits.
alter table public.transcript_progress add column if not exists agreed bigint;

create table if not exists public.transcript_answers (
  transcript_id uuid not null references public.transcripts on delete cascade,
  player_id uuid not null references public.profiles on delete cascade,
  -- away: they say that they are not at the table. absent: the DM says so, until they answer.
  answer text not null check (answer in ('yes','no','away','absent')),
  at timestamptz not null default clock_timestamp(),
  primary key (transcript_id,player_id)
);
alter table public.transcript_answers enable row level security;
revoke all on public.transcript_answers from public,anon,authenticated;

-- ── Waiting ───────────────────────────────────────────────────────────────
-- Everyone who is asked, with their answer. Whoever leaves the chronicle and comes back
-- is asked again.
create or replace function public.recording_answers(p_id uuid) returns table(player uuid,answer text)
language sql stable security definer set search_path='' as $$
  select s.player_id,a.answer from public.transcripts t join public.game_sessions g on g.id=t.session_id
    join public.session_members s on s.session_id=g.id and s.player_id<>g.dm_id
    left join public.transcript_answers a on a.transcript_id=t.id and a.player_id=s.player_id and a.at>=s.joined_at
    where t.id=p_id
$$;

-- Returns whether Mage waits for someone. When it starts to wait, it deletes everything
-- that is not written down yet. The caller holds the row lock on the transcript, and
-- every phone asks at least every three seconds, so this also notices who is new.
create or replace function public.settle_recording(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts;
  waited boolean;
  now_f bigint := public.speech_frame(clock_timestamp());
begin
  select * into t from public.transcripts where id=p_id;
  if not t.asks then return false; end if;
  select agreed is null into waited from public.transcript_progress where transcript_id=p_id;
  if t.status='ended' then return waited; end if;
  if exists(select from public.recording_answers(p_id) where coalesce(answer,'no')='no') then
    update public.transcript_progress set agreed=null,decided=greatest(decided,now_f),heard_at=clock_timestamp() where transcript_id=p_id;
    if not waited then
      delete from public.transcript_spans where transcript_id=p_id and state<>'done';
      delete from public.transcript_levels where transcript_id=p_id;
      update public.transcripts set revision=revision+1 where id=p_id;
    end if;
    return true;
  end if;
  if waited then
    -- By then every phone knows and listens, so that no voice is missing on one of them.
    update public.transcript_progress set agreed=now_f+14,decided=now_f+14 where transcript_id=p_id;
    update public.transcripts set revision=revision+1 where id=p_id;
  end if;
  return false;
end $$;

-- On the table, so that running 019 or 020 again cannot write anything down without
-- everyone's yes. Mage would then wait until 034 has run again as well.
create or replace function public.check_consent() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.transcripts t join public.transcript_progress g on g.transcript_id=t.id
    where t.id=new.transcript_id and t.asks and (g.agreed is null or new.from_f<=g.agreed)) then return null; end if;
  return new;
end $$;
create or replace trigger check_consent before insert on public.transcript_spans
  for each row execute function public.check_consent();

-- ── For the apps, signed in ───────────────────────────────────────────────
-- A recording under way that the caller belongs to, locked.
create or replace function public.active_recording(p_transcript uuid) returns public.transcripts
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts;
begin
  if not public.can_read_transcript(p_transcript) then raise exception 'This recording is not available to you'; end if;
  perform public.expire_transcripts((select session_id from public.transcripts where id=p_transcript));
  select * into t from public.transcripts where id=p_transcript for update;
  if t.status is distinct from 'active' then raise exception 'This recording has ended'; end if;
  return t;
end $$;

-- Like start_transcript, which older versions of Mage DM use, but asks everyone first.
create or replace function public.ask_to_record(p_session uuid,p_mode text default 'online') returns uuid
language plpgsql security definer set search_path='' as $$
declare
  under_way uuid := (select id from public.transcripts where session_id=p_session and status='active');
  t uuid := public.start_transcript(p_session,p_mode);
begin
  if t is distinct from under_way then
    update public.transcripts set asks=true where id=t;
    perform public.settle_recording(t);
  end if;
  return t;
end $$;

-- The caller's own answer: yes, no, or away when they are not at the table.
create or replace function public.answer_recording(p_transcript uuid,p_answer text) returns void
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts := public.active_recording(p_transcript);
begin
  if coalesce(p_answer,'') not in ('yes','no','away') then raise exception 'Unknown answer'; end if;
  if public.is_session_dm(t.session_id) then raise exception 'You started this recording, so end it instead'; end if;
  if not t.asks then raise exception 'This recording was started with an older version of Mage DM. Ask your Storyteller to end it.'; end if;
  insert into public.transcript_answers values(t.id,auth.uid(),p_answer)
    on conflict(transcript_id,player_id) do update set answer=excluded.answer,at=excluded.at;
  -- Their phone may be another one than this. Its next report tells it to stop.
  if p_answer<>'yes' then update public.transcript_members set state='left' where transcript_id=t.id and player_id=auth.uid(); end if;
  update public.transcripts set revision=revision+1 where id=t.id;
  perform public.settle_recording(t.id);
end $$;

-- The DM says that a player who has not answered is not here, or takes that back.
create or replace function public.mark_absent(p_transcript uuid,p_player uuid,p_absent boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts := public.active_recording(p_transcript);
  a text;
begin
  if not public.is_session_dm(t.session_id) then raise exception 'Only the chronicle DM can say who is not here'; end if;
  select x.answer into a from public.recording_answers(t.id) x where x.player=p_player;
  if not found then raise exception 'That person is not in this chronicle'; end if;
  if a<>'absent' then raise exception 'They have answered themselves'; end if;
  delete from public.transcript_answers where transcript_id=t.id and player_id=p_player;
  if p_absent then insert into public.transcript_answers values(t.id,p_player,'absent'); end if;
  update public.transcripts set revision=revision+1 where id=t.id;
  perform public.settle_recording(t.id);
end $$;

-- As in 020. Whoever joins has accepted, also in older apps, which do not ask as 034 does.
create or replace function public.join_transcript(p_transcript uuid) returns text
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts := public.active_recording(p_transcript);
  pass text := replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  now_f bigint := public.speech_frame(clock_timestamp());
begin
  insert into public.transcript_members(transcript_id,player_id,pass_hash,upto,since)
    values(t.id,auth.uid(),sha256(convert_to(pass,'UTF8')),now_f,now_f)
  on conflict(transcript_id,player_id) do update set pass_hash=excluded.pass_hash,state='on',
    seen_at=excluded.seen_at,upto=excluded.upto,since=excluded.since,floor=null;
  insert into public.transcript_voices(transcript_id,speaker,phone,level,weight,tones,sound,sounds)
    select t.id,speaker,speaker,-50,0,case when pitch is null then '{}' else array[pitch] end,sound,40 from public.kept_voices where speaker=auth.uid()
    on conflict do nothing;
  perform public.look_soon(t.id);
  if t.asks then
    insert into public.transcript_answers values(t.id,auth.uid(),'yes')
      on conflict(transcript_id,player_id) do update set answer=excluded.answer,at=excluded.at;
    perform public.settle_recording(t.id);
  end if;
  update public.transcripts set revision=revision+1 where id=t.id;
  return pass;
end $$;

-- As in 020, with whether Mage waits and what the caller answered. Only the DM sees whom
-- Mage waits for, so players do not see the others' phones until it listens.
create or replace function public.my_transcripts() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  s uuid;
begin
  for s in select t.session_id from public.transcripts t where t.status='active'
    and (public.is_session_dm(t.session_id) or public.is_session_member(t.session_id)) loop
    perform public.expire_transcripts(s);
  end loop;
  -- A phone that never returned kept these. Its pass stops working after a day.
  delete from public.transcript_voices v using public.transcripts t
    where t.id=v.transcript_id and t.ended_at<clock_timestamp()-interval '24 hours';
  delete from public.transcript_levels l using public.transcripts t
    where t.id=l.transcript_id and t.ended_at<clock_timestamp()-interval '24 hours';
  return (select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'session_id',t.session_id,'campaign',g.name,'mode',t.mode,
      'started_at',t.started_at,'problem',t.problem,'dm',g.dm_id=auth.uid(),
      'asks',t.asks,'waiting',t.asks and q.agreed is null,
      'answer',(select nullif(answer,'absent') from public.recording_answers(t.id) where player=auth.uid()),
      'asked',case when t.asks and g.dm_id=auth.uid() then (select coalesce(jsonb_agg(jsonb_build_object('id',player,'name',name,'answer',answer) order by name,player),'[]')
        from public.recording_answers(t.id) cross join lateral (select public.speaker_label(g.id,player) name) n) end,
      'people',(select coalesce(jsonb_agg(jsonb_build_object('id',m.player_id,'name',public.speaker_label(g.id,m.player_id),
          'state',m.state,'live',m.seen_at>clock_timestamp()-interval '30 seconds','ready',w.taught or w.found,
          -- They read their lines before, but Mage cannot tell which voice is theirs now.
          'unsure',w.kept and not w.taught and not w.found) order by m.player_id),'[]')
        from public.transcript_members m join public.transcript_progress p on p.transcript_id=m.transcript_id
        cross join lateral (select exists(select from public.kept_voices where speaker=m.player_id) kept) k
        cross join lateral (select k.kept,exists(select from public.transcript_voices v where v.transcript_id=t.id
            and v.speaker=m.player_id and v.phone=m.player_id and v.weight>=12) taught,
          -- Without answers from the function, only voices taught here are known.
          coalesce(m.sure,k.kept) and p.asked<4 found) w
        where m.transcript_id=t.id and (auth.uid() in (g.dm_id,m.player_id) or not t.asks or p.agreed is not null))) order by t.started_at),'[]')
    from public.transcripts t join public.game_sessions g on g.id=t.session_id join public.transcript_progress q on q.transcript_id=t.id
    where t.status='active' and (g.dm_id=auth.uid() or public.is_session_member(g.id)));
end $$;

-- ── For the recorder, with a pass ─────────────────────────────────────────
-- As in 020, but while Mage waits it ignores what the phones heard and tells them to keep
-- their microphones off (`hold`).
create or replace function public.speech_tick(p_pass text,p_state text,p_upto bigint,p_floor real,p_levels jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  m public.transcript_members := public.pass_holder(p_pass);
  t public.transcripts;
  g public.transcript_progress;
  waiting boolean;
  first_f bigint; now_f bigint; last_f bigint; seen bigint; target bigint; at_f bigint; mine real; lvl real;
  part jsonb; j integer;
begin
  if p_state not in ('on','paused','left') or p_upto is null or jsonb_typeof(p_levels) is distinct from 'array'
    or pg_column_size(p_levels)>200000 then raise exception 'Unreadable report'; end if;
  perform public.expire_transcripts((select session_id from public.transcripts where id=m.transcript_id));
  select * into t from public.transcripts where id=m.transcript_id for update;
  waiting := public.settle_recording(t.id);
  if waiting then p_levels := '[]'; end if;
  select * into g from public.transcript_progress where transcript_id=t.id;
  first_f := public.speech_frame(t.started_at);
  now_f := public.speech_frame(clock_timestamp());
  last_f := least(now_f,coalesce(public.speech_frame(t.ended_at),now_f));
  -- The internet was gone for everyone. Give the other phones a moment to return.
  if g.ticked_at<clock_timestamp()-interval '15 seconds' then g.resumed_at := clock_timestamp(); end if;

  select level into mine from public.transcript_voices where transcript_id=t.id and speaker=m.player_id and phone=m.player_id and weight+guessed>0;
  for part in select value from jsonb_array_elements(p_levels) loop
    for j in 0..jsonb_array_length(part->'v')-1 loop
      at_f := (part->>'f')::bigint+j; lvl := greatest(-96,least(0,(part->'v'->>j)::real));
      if at_f>last_f or at_f<first_f then continue; end if;
      if at_f>g.decided then
        insert into public.transcript_levels values(t.id,at_f,m.player_id,lvl,(part->'p'->>j)::real,
          coalesce((part->>'own')::boolean,false),
          case when length(part->>'s')>=12*j+12 then substr(part->>'s',12*j+1,12) end)
          on conflict do nothing;
      elsif m.upto<at_f and not coalesce((part->>'own')::boolean,false) and lvl>=coalesce(mine,p_floor+25)-7
        and not exists(select from public.transcript_spans where transcript_id=t.id and from_f between at_f-102 and at_f and to_f>=at_f-2) then
        -- This phone was cut off while the others carried on. Its owner was close by.
        perform public.grow_span(t.id,m.player_id,m.player_id,at_f);
      end if;
    end loop;
  end loop;

  update public.transcript_members set state=case when state='left' then 'left' else p_state end,
    seen_at=clock_timestamp(),upto=greatest(upto,least(p_upto,now_f)),floor=greatest(-96,least(0,p_floor))
    where transcript_id=t.id and player_id=m.player_id;
  update public.transcript_progress set ticked_at=clock_timestamp(),resumed_at=g.resumed_at,
    heard_at=case when jsonb_array_length(p_levels)>0 and t.status='active' then clock_timestamp() else heard_at end
    where transcript_id=t.id;
  if m.state<>p_state and m.state<>'left' then
    update public.transcripts set revision=revision+1 where id=t.id;
  end if;
  if p_state='on' and (m.state='paused' or m.upto<g.decided) then perform public.look_soon(t.id); end if;

  -- Wait for phones that are still connected, then decide who spoke.
  select min(upto) into seen from public.transcript_members where transcript_id=t.id and state='on'
    and (seen_at>clock_timestamp()-interval '20 seconds' or g.resumed_at>clock_timestamp()-interval '20 seconds');
  seen := least(coalesce(seen,last_f),last_f); target := seen;
  if t.status='ended' then
    if t.ended_at<clock_timestamp()-interval '30 seconds' then seen := last_f; target := last_f; end if;
  elsif exists(select from public.transcript_levels l join public.transcript_members p on p.transcript_id=l.transcript_id and p.player_id=l.phone
    where l.transcript_id=t.id and l.frame=seen and l.level>coalesce(p.floor,-75)+6) then
    -- Someone is still talking. What comes next helps to tell who it is.
    target := seen-3;
  end if;
  perform public.decide_speech(t.id,target,seen);
  select * into g from public.transcript_progress where transcript_id=t.id;
  -- What a phone did not listen to must not look as if it had heard nothing.
  update public.transcript_members set since=g.decided+1 where transcript_id=t.id and state<>'left' and (upto<g.decided or state='paused');
  if t.status='ended' and g.decided>=last_f then
    perform public.close_spans(t.id,last_f+5); -- nothing follows, so every line is over
    -- Every phone has reported everything, so what describes a voice can go.
    if not exists(select from public.transcript_members where transcript_id=t.id and state<>'left' and upto<last_f) then
      delete from public.transcript_voices where transcript_id=t.id;
      delete from public.transcript_levels where transcript_id=t.id;
    end if;
  end if;

  -- Phones set their clocks by the middle of this call, so that waiting for others does not matter.
  return jsonb_build_object('now',floor(extract(epoch from now()+(clock_timestamp()-now())/2)*1000),
    -- For a phone whose owner said no or left the table on another one, it is over.
    'status',case when m.state='left' and p_state<>'left' then 'ended' else t.status end,
    'decided',g.decided,'end',last_f,'hold',waiting,
    -- This phone's line seems to be over. The reports of the other phones will tell,
    -- so it asks again as soon as they are in instead of a second later.
    'wait',case when waiting then 2000 when exists(select from public.transcript_spans where transcript_id=t.id and phone=m.player_id and state='open'
      and (to_f<g.decided or not exists(select from public.transcript_levels where transcript_id=t.id and phone=m.player_id
        and frame>=p_upto-1 and level>p_floor+6))) then 250 end,
    'spans',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'from',from_f,'to',to_f,
        'head',case when public.others_spoke(t.id,s.id,s.speaker,from_f-1) then 0 else 1 end,
        'tail',case when public.others_spoke(t.id,s.id,s.speaker,to_f+1) then 0 else 1 end) order by from_f),'[]')
      from (select * from public.transcript_spans where transcript_id=t.id and phone=m.player_id and state='ready'
        order by from_f limit 40) s));
end $$;

-- ── Map pictures ──────────────────────────────────────────────────────────
-- They lie in a folder named after their chronicle, those of the DM's library in the
-- folder `library` in it. Players may use the map's own, but not take it away while the
-- DM locks it. Pictures load by their public links, which need no rule.
create or replace function public.may_use_map_picture(p_name text,p_delete boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.game_sessions g where g.id::text=split_part(p_name,'/',1) and (g.dm_id=auth.uid()
    or (public.is_session_member(g.id) and split_part(p_name,'/',2)<>'library'
      and not (p_delete and exists(select from public.battlemaps where session_id=g.id and background_locked)))))
$$;
revoke all on function public.may_use_map_picture(text,boolean) from public,anon;
grant execute on function public.may_use_map_picture(text,boolean) to authenticated;
drop policy if exists "battlemaps insert" on storage.objects;
drop policy if exists "battlemaps update" on storage.objects;
drop policy if exists "battlemaps delete" on storage.objects;
drop policy if exists "battlemaps read" on storage.objects;
create policy "battlemaps insert" on storage.objects for insert to authenticated
  with check (bucket_id='battlemaps' and public.may_use_map_picture(name));
create policy "battlemaps delete" on storage.objects for delete to authenticated
  using (bucket_id='battlemaps' and public.may_use_map_picture(name,true));
create policy "battlemaps read" on storage.objects for select to authenticated
  using (bucket_id='battlemaps' and public.may_use_map_picture(name));

-- ── Joining ───────────────────────────────────────────────────────────────
-- The apps only use join_session_by_code.
drop policy if exists members_self_join on public.session_members;

-- ──────────────────────────────────────────────────────────────────────────
revoke all on function public.recording_answers(uuid),public.settle_recording(uuid),public.check_consent(),public.active_recording(uuid) from public,anon,authenticated;
revoke all on function public.ask_to_record(uuid,text),public.answer_recording(uuid,text),public.mark_absent(uuid,uuid,boolean) from public,anon;
grant execute on function public.ask_to_record(uuid,text),public.answer_recording(uuid,text),public.mark_absent(uuid,uuid,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;

select 'Mage now waits until everyone has accepted being recorded.' as "Update 034 is installed";
