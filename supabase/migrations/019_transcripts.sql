-- Requires 018. Adds automatic transcripts: who said what during a session.
-- Only adds to what exists, so apps from 2.3.6 keep working. Safe to re-run.
-- See supabase/TRANSCRIPTS.md for how speakers are told apart.
begin;

-- ── Tables ────────────────────────────────────────────────────────────────
-- Times inside a recording count in frames of a quarter of a second since 1970.
create table if not exists public.transcripts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  title text not null default '' check (length(title)<=120),
  mode text not null default 'online' check (mode in ('online','phone')),
  status text not null default 'active' check (status in ('active','ended')),
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  problem text not null default '',
  revision integer not null default 0
);
create unique index if not exists transcripts_one_active on public.transcripts(session_id) where status='active';
create index if not exists transcripts_session on public.transcripts(session_id,started_at desc);

-- Changes with every report from a phone, so it is kept out of live updates.
create table if not exists public.transcript_progress (
  transcript_id uuid primary key references public.transcripts on delete cascade,
  heard_at timestamptz not null default clock_timestamp(),
  ticked_at timestamptz not null default clock_timestamp(),
  resumed_at timestamptz not null default clock_timestamp(),
  decided bigint not null,          -- speech up to this frame has a speaker
  spent integer not null default 0  -- seconds sent to the speech service
);

create table if not exists public.transcript_members (
  transcript_id uuid not null references public.transcripts on delete cascade,
  player_id uuid not null references public.profiles on delete cascade,
  pass_hash bytea not null unique,
  state text not null default 'on' check (state in ('on','paused','left')),
  seen_at timestamptz not null default clock_timestamp(),
  upto bigint not null,             -- everything up to this frame is reported
  floor real,                       -- background noise on this phone, in dB
  primary key (transcript_id,player_id)
);

create table if not exists public.transcript_levels (
  transcript_id uuid not null references public.transcripts on delete cascade,
  frame bigint not null,
  phone uuid not null,
  level real not null,
  tone real,                        -- pitch of the voice in semitones, if clear
  own boolean not null,             -- the owner is teaching the phones their voice
  primary key (transcript_id,frame,phone)
);

-- How loud each speaker is on each phone, taught by reading a few lines aloud.
create table if not exists public.transcript_voices (
  transcript_id uuid not null references public.transcripts on delete cascade,
  speaker uuid not null,
  phone uuid not null,
  level real not null,
  weight real not null,             -- frames heard while teaching
  tones real[] not null default '{}', -- on the speaker's own phone
  primary key (transcript_id,speaker,phone)
);

create table if not exists public.transcript_spans (
  id uuid primary key default gen_random_uuid(),
  transcript_id uuid not null references public.transcripts on delete cascade,
  phone uuid not null,              -- who holds the audio
  speaker uuid,                     -- null when no voice matched
  from_f bigint not null,
  to_f bigint not null,
  state text not null default 'open' check (state in ('open','ready','done')),
  leased_until timestamptz,
  tries integer not null default 0
);
create index if not exists transcript_spans_todo on public.transcript_spans(transcript_id,phone) where state<>'done';

create table if not exists public.transcript_lines (
  id uuid primary key default gen_random_uuid(),
  transcript_id uuid not null references public.transcripts on delete cascade,
  span_id uuid unique references public.transcript_spans on delete set null,
  speaker uuid references public.profiles on delete set null,
  name text not null,
  at timestamptz not null,
  text text not null check (length(text) between 1 and 4000),
  edited boolean not null default false
);
create index if not exists transcript_lines_order on public.transcript_lines(transcript_id,at,id);

alter table public.transcripts enable row level security;
alter table public.transcript_progress enable row level security;
alter table public.transcript_members enable row level security;
alter table public.transcript_levels enable row level security;
alter table public.transcript_voices enable row level security;
alter table public.transcript_spans enable row level security;
alter table public.transcript_lines enable row level security;
revoke all on public.transcripts,public.transcript_progress,public.transcript_members,public.transcript_levels,public.transcript_voices,
  public.transcript_spans,public.transcript_lines from public,anon,authenticated;
grant select on public.transcripts,public.transcript_lines to authenticated;
-- The rules below hide every row from people who are not signed in. Without this
-- grant, live updates skip those rules and tell them that something changed.
grant select(id) on public.transcripts,public.transcript_lines to anon;

create or replace function public.can_read_transcript(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.transcripts t where t.id=p_id
    and (public.is_session_dm(t.session_id) or public.is_session_member(t.session_id)))
$$;
drop policy if exists transcripts_read on public.transcripts;
create policy transcripts_read on public.transcripts for select to authenticated
  using (public.is_session_dm(session_id) or public.is_session_member(session_id));
drop policy if exists transcript_lines_read on public.transcript_lines;
create policy transcript_lines_read on public.transcript_lines for select to authenticated
  using (public.can_read_transcript(transcript_id));

do $$
declare
  t text;
begin
  foreach t in array array['transcripts','transcript_lines'] loop
    if not exists(select from pg_catalog.pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename=t)
      then execute format('alter publication supabase_realtime add table public.%I',t); end if;
  end loop;
end $$;

-- ── Helpers ───────────────────────────────────────────────────────────────
create or replace function public.speech_frame(p_at timestamptz) returns bigint
language sql immutable set search_path='' as $$ select floor(extract(epoch from p_at)*4)::bigint $$;

create or replace function public.speaker_label(p_session uuid,p_player uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when p_player is null then 'Unknown speaker'
    when exists(select from public.game_sessions where id=p_session and dm_id=p_player) then 'Storyteller'
    else coalesce((select left(f.handle,60)||coalesce(' ('||left(nullif(btrim(c.name),''),60)||')','')
      from public.profiles f left join public.characters c on c.player_id=f.id and c.session_id=p_session
      where f.id=p_player),'Unknown speaker') end
$$;

-- Ends a recording that everyone walked away from.
create or replace function public.expire_transcripts(p_session uuid) returns void
language sql security definer set search_path='' as $$
  update public.transcripts t set status='ended',revision=revision+1,
    ended_at=least(clock_timestamp(),greatest(heard_at,started_at)+interval '30 minutes',started_at+interval '12 hours')
  from public.transcript_progress g
  where g.transcript_id=t.id and session_id=p_session and status='active'
    and (started_at<clock_timestamp()-interval '12 hours' or heard_at<clock_timestamp()-interval '30 minutes')
$$;

-- ── For the apps, signed in ───────────────────────────────────────────────
create or replace function public.start_transcript(p_session uuid,p_mode text default 'online') returns uuid
language plpgsql security definer set search_path='' as $$
declare
  t uuid;
begin
  perform 1 from public.game_sessions where id=p_session and dm_id=auth.uid() for update;
  if not found then raise exception 'Only the chronicle DM can start a recording'; end if;
  perform public.expire_transcripts(p_session);
  select id into t from public.transcripts where session_id=p_session and status='active';
  if found then return t; end if;
  insert into public.transcripts(session_id,mode) values(p_session,p_mode) returning id into t;
  insert into public.transcript_progress(transcript_id,decided) values(t,public.speech_frame(clock_timestamp()));
  return t;
end $$;

-- Returns a pass that lets this person's phone report speech for this recording
-- and do nothing else. A sign-in would expire during a long game.
create or replace function public.join_transcript(p_transcript uuid) returns text
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts;
  pass text := replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
  if not public.can_read_transcript(p_transcript) then raise exception 'This recording is not available to you'; end if;
  perform public.expire_transcripts((select session_id from public.transcripts where id=p_transcript));
  select * into t from public.transcripts where id=p_transcript for update;
  if t.status is distinct from 'active' then raise exception 'This recording has ended'; end if;
  insert into public.transcript_members(transcript_id,player_id,pass_hash,upto)
    values(t.id,auth.uid(),sha256(convert_to(pass,'UTF8')),public.speech_frame(clock_timestamp()))
  on conflict(transcript_id,player_id) do update set pass_hash=excluded.pass_hash,state='on',
    seen_at=excluded.seen_at,upto=excluded.upto,floor=null;
  update public.transcripts set revision=revision+1 where id=t.id;
  return pass;
end $$;

-- Forgets how the caller sounds, before they teach the phones again.
create or replace function public.forget_voice(p_transcript uuid) returns void
language sql security definer set search_path='' as $$
  delete from public.transcript_voices where transcript_id=p_transcript and speaker=auth.uid()
$$;

create or replace function public.end_transcript(p_transcript uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.transcripts t set status='ended',ended_at=clock_timestamp(),revision=revision+1
    where id=p_transcript and status='active' and public.is_session_dm(session_id);
  if not found and not exists(select from public.transcripts where id=p_transcript and public.is_session_dm(session_id))
    then raise exception 'Only the chronicle DM can end a recording'; end if;
end $$;

create or replace function public.rename_transcript(p_transcript uuid,p_title text) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.transcripts set title=left(btrim(coalesce(p_title,'')),120),revision=revision+1
    where id=p_transcript and public.is_session_dm(session_id);
  if not found then raise exception 'Only the chronicle DM can rename a recording'; end if;
end $$;

create or replace function public.delete_transcript(p_transcript uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  delete from public.transcripts where id=p_transcript and status='ended' and public.is_session_dm(session_id);
  if not found then raise exception 'Only the chronicle DM can delete a recording, once it has ended'; end if;
end $$;

-- Players may correct or delete what they said. The DM may do so for any line.
create or replace function public.own_line(p_line uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  s uuid;
begin
  select t.session_id into s from public.transcript_lines l join public.transcripts t on t.id=l.transcript_id
    where l.id=p_line and (public.is_session_dm(t.session_id)
      or (l.speaker=auth.uid() and public.is_session_member(t.session_id))) for update of l;
  if not found then raise exception 'You can only change your own lines'; end if;
  return s;
end $$;

create or replace function public.edit_line(p_line uuid,p_text text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public.own_line(p_line);
  if length(btrim(coalesce(p_text,''))) not between 1 and 4000 then raise exception 'A line needs between 1 and 4000 letters'; end if;
  update public.transcript_lines set text=btrim(p_text),edited=true where id=p_line;
end $$;

create or replace function public.delete_line(p_line uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public.own_line(p_line);
  delete from public.transcript_lines where id=p_line;
end $$;

create or replace function public.assign_line(p_line uuid,p_speaker uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  s uuid := public.own_line(p_line);
begin
  if not public.is_session_dm(s) then raise exception 'Only the chronicle DM can change who spoke'; end if;
  if p_speaker is not null and not exists(select from public.game_sessions where id=s and dm_id=p_speaker)
    and not exists(select from public.session_members where session_id=s and player_id=p_speaker)
    then raise exception 'That person is not in this chronicle'; end if;
  update public.transcript_lines set speaker=p_speaker,name=public.speaker_label(s,p_speaker) where id=p_line;
end $$;

-- Everyone who could be a speaker, for changing who spoke.
create or replace function public.transcript_speakers(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_session_dm(p_session) then raise exception 'Only the chronicle DM can change who spoke'; end if;
  return (select jsonb_agg(jsonb_build_object('id',x.id,'name',public.speaker_label(p_session,x.id)) order by x.dm desc,x.id)
    from (select dm_id id,true dm from public.game_sessions where id=p_session
      union all select player_id,false from public.session_members where session_id=p_session) x);
end $$;

-- Recordings under way in the caller's chronicles, and who has joined.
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
      'people',(select coalesce(jsonb_agg(jsonb_build_object('id',m.player_id,'name',public.speaker_label(g.id,m.player_id),
          'state',m.state,'live',m.seen_at>clock_timestamp()-interval '30 seconds',
          'ready',exists(select from public.transcript_voices v where v.transcript_id=t.id
            and v.speaker=m.player_id and v.phone=m.player_id and v.weight>=12)) order by m.player_id),'[]')
        from public.transcript_members m where m.transcript_id=t.id)) order by t.started_at),'[]')
    from public.transcripts t join public.game_sessions g on g.id=t.session_id
    where t.status='active' and (g.dm_id=auth.uid() or public.is_session_member(g.id)));
end $$;

-- ── Telling speakers apart ────────────────────────────────────────────────
-- Everyone sits in one room, so every phone hears everyone. A voice reaches the
-- phones in a pattern that depends on where the speaker sits, however loud they
-- are at that moment. People teach their pattern by reading a few lines aloud.
-- Each frame then goes to the person whose pattern and pitch fit best, given
-- that people keep talking for a while. supabase/tests/speech-match.mjs measures it.
-- p_to is the last frame to decide. The caller holds the row lock on the transcript.
create or replace function public.decide_speech(p_id uuid,p_to bigint) returns void
language plpgsql security definer set search_path='' as $$
declare
  -- Set with real meetings, played through a phone in front of each person.
  switch constant real := 5;          -- how much better a new speaker must fit
  spread constant real := 2.25;       -- how far a level strays from the pattern, in dB
  untaught constant real := 6;        -- and how much further before it is learned
  louder constant real := 6;          -- how much louder a second speaker makes their own phone
  since bigint; nxt bigint; lo bigint; hi bigint; f bigint;
  who uuid[]; quiet real[];           -- phones, and the noise on each
  n integer; nf integer; i integer; p integer; x integer; b integer; k integer;
  heard real[]; learned real[]; tone real[]; -- by (speaker-1)*n+phone, and by speaker
  obs real[]; pitch real[]; clear real[]; own integer[]; busy boolean[]; -- by frame
  cost real[]; ahead real[]; past real[]; now_c real[];  -- by (frame-1)*m+speaker
  m integer;                          -- n+1 is a stranger, and m=n+2 no voice at all
  s real; sw real; sd real; e real; c real; v real; low real;
  r record;
begin
  select decided into since from public.transcript_progress where transcript_id=p_id;
  if p_to<=since then return; end if;
  select min(frame) into nxt from public.transcript_levels where transcript_id=p_id and frame>since;
  if nxt is null or nxt>p_to then
    -- Nothing was said until the next report, so skip ahead to it.
    update public.transcript_progress set decided=p_to where transcript_id=p_id;
    perform public.close_spans(p_id,p_to-3);
    delete from public.transcript_levels where transcript_id=p_id and frame<=p_to-8;
    return;
  end if;
  lo := nxt-8; hi := least(p_to,nxt+199); nf := (hi+6-lo+1)::integer;

  select array_agg(player_id order by player_id),array_agg(coalesce(floor,-75) order by player_id) into who,quiet
    from public.transcript_members where transcript_id=p_id and (state='on' or player_id in
      (select phone from public.transcript_levels where transcript_id=p_id and frame between lo and hi+6));
  n := cardinality(who); m := n+2;
  heard := array_fill(0::real,array[n*n]); learned := array_fill(0::real,array[n*n]);
  tone := array_fill(null::real,array[n]);
  for r in select *,(select percentile_cont(0.5) within group (order by u) from unnest(tones) u) middle
    from public.transcript_voices where transcript_id=p_id loop
    p := array_position(who,r.speaker); x := array_position(who,r.phone);
    if p is null or x is null then continue; end if;
    heard[(p-1)*n+x] := r.level; learned[(p-1)*n+x] := r.weight;
    if p=x then tone[p] := r.middle; end if;
  end loop;
  -- For a voice nobody has taught, assume it is 10 dB quieter on someone else's phone.
  for x in 1..n loop
    if learned[(x-1)*n+x]=0 then heard[(x-1)*n+x] := quiet[x]+25; end if;
    for p in 1..n loop
      if p<>x and learned[(p-1)*n+x]=0 then heard[(p-1)*n+x] := heard[(x-1)*n+x]-10; end if;
    end loop;
  end loop;

  obs := array_fill(null::real,array[nf*n]); own := array_fill(0,array[nf]); busy := array_fill(false,array[nf]);
  pitch := array_fill(null::real,array[nf]); clear := array_fill(null::real,array[nf]);
  for r in select * from public.transcript_levels where transcript_id=p_id and frame between lo and hi+6 loop
    x := array_position(who,r.phone); i := (r.frame-lo)::integer+1; v := greatest(r.level,quiet[x]);
    obs[(i-1)*n+x] := v;
    -- Phones also report the quiet moments around speech, which are nobody's.
    busy[i] := busy[i] or r.own or v>quiet[x]+6;
    -- Two people teaching at once would each spoil the other's pattern.
    if r.own then own[i] := case when own[i] in (0,x) then x else -1 end; end if;
    -- The phone that hears the voice best has the clearest pitch.
    if r.tone is not null and (clear[i] is null or v-heard[(x-1)*n+x]>clear[i]) then
      clear[i] := v-heard[(x-1)*n+x]; pitch[i] := r.tone;
    end if;
  end loop;

  -- How badly each person fits each frame. Lower is better.
  cost := array_fill(0::real,array[nf*m]);
  for i in 1..nf loop
    if not busy[i] then continue; end if;
    for p in 1..n loop
      s := 0; sw := 0.004;  -- how much louder or softer than usual they are
      for x in 1..n loop
        v := obs[(i-1)*n+x];
        if v>quiet[x]+2 then
          sd := spread+untaught/(1+learned[(p-1)*n+x]/2);
          s := s+(v-heard[(p-1)*n+x])/(sd*sd); sw := sw+1/(sd*sd);
        end if;
      end loop;
      s := s/sw; c := (s/9)*(s/9);
      for x in 1..n loop
        sd := spread+untaught/(1+learned[(p-1)*n+x]/2); v := obs[(i-1)*n+x]; e := heard[(p-1)*n+x]+s;
        -- A phone only reports what is 7 dB above its background noise.
        e := case when v is null then greatest(0,e-quiet[x]-6) else v-greatest(e,quiet[x]) end/sd;
        -- One phone alone decides little, because it may be a moment early or late.
        c := c+least(e*e,6)+2*ln(sd);
      end loop;
      if pitch[i] is not null then
        c := c+case when tone[p] is null then 1 else least(((pitch[i]-tone[p])/3.5)^2,3) end;
      end if;
      cost[(i-1)*m+p] := c;
    end loop;
    -- Judged as loosely as the least familiar voice, so an untaught one is not a stranger.
    cost[(i-1)*m+n+1] := 2.5+n*(2.5+2*ln(spread+untaught/(1+(select min(l) from unnest(learned) l)/2)));
    -- Soft sound that rises alike on every phone comes from elsewhere, such as music.
    s := 0;
    for x in 1..n loop s := s+coalesce(obs[(i-1)*n+x]-quiet[x],4)/n; end loop;
    c := 2.5+(greatest(0,s-8)/4)^2;
    for x in 1..n loop
      c := c+least(((coalesce(obs[(i-1)*n+x]-quiet[x],4)-s)/2.5)^2,6)+2*ln(2.5);
    end loop;
    cost[i*m] := c;
  end loop;

  -- The best way to divide the whole stretch, looking ahead as well as back.
  ahead := array_fill(0::real,array[nf*m]);
  for i in reverse nf-1..1 loop
    now_c := array_fill(0::real,array[m]); low := null;
    for p in 1..m loop
      now_c[p] := ahead[i*m+p]+cost[i*m+p]; low := least(low,now_c[p]);
    end loop;
    for p in 1..m loop ahead[(i-1)*m+p] := least(now_c[p]-low,switch); end loop;
  end loop;
  past := array_fill(0::real,array[m]);
  for i in 1..nf-6 loop
    f := lo+i-1; low := null;
    for p in 1..m loop low := least(low,past[p]); end loop;
    if not busy[i] then
      for p in 1..m loop past[p] := least(past[p]-low,switch/2); end loop;
      continue;
    end if;
    b := 1; c := null;
    for p in 1..m loop
      past[p] := least(past[p]-low,switch)+cost[(i-1)*m+p]; v := past[p]+ahead[(i-1)*m+p];
      if c is null or v<c then c := v; b := p; end if;
    end loop;
    if f<=since then continue; end if;

    if own[i]<>0 then
      p := own[i]; -- teaching, so this is certainly the owner, on every phone
      if p>0 and coalesce(obs[(i-1)*n+p],-99)>quiet[p]+7 then -- as the app counts it
        insert into public.transcript_voices as old
          select p_id,who[p],who[ph],coalesce(obs[(i-1)*n+ph],quiet[ph]+3),1,
            case when ph=p and pitch[i] is not null then array[pitch[i]] else '{}' end from generate_series(1,n) ph
        on conflict(transcript_id,speaker,phone) do update set weight=least(old.weight+1,40),
          level=old.level+(excluded.level-old.level)/(least(old.weight,39)+1),tones=(old.tones||excluded.tones)[1:80];
      end if;
      continue;
    end if;
    if b=m then continue; end if;

    -- The audio comes from the speaker's own phone, or else the phone that hears them best.
    x := case when b<=n and obs[(i-1)*n+b] is not null then b end;
    if x is null then
      for k in 1..n loop
        if obs[(i-1)*n+k] is not null and (x is null
          or obs[(i-1)*n+k]-heard[(k-1)*n+k]>obs[(i-1)*n+x]-heard[(x-1)*n+x]) then x := k; end if;
      end loop;
    end if;
    perform public.grow_span(p_id,who[x],case when b<=n then who[b] end,f);
    if x is distinct from b then continue; end if;

    -- Someone else talking at the same time is louder on their own phone than
    -- this speaker can explain.
    for p in 1..n loop
      if p=b or learned[(p-1)*n+p]=0 or learned[(b-1)*n+p]=0
        or coalesce(obs[(i-1)*n+p],-99)<heard[(p-1)*n+p]-9 then continue; end if;
      c := 0; k := 0;
      for x in i-2..i+2 loop
        if x<1 or obs[(x-1)*n+p] is null or obs[(x-1)*n+b] is null then continue; end if;
        s := obs[(x-1)*n+b]-heard[(b-1)*n+b];
        c := c+obs[(x-1)*n+p]-greatest(heard[(b-1)*n+p]+s,quiet[p]); k := k+1;
      end loop;
      if k>=3 and c/k>=louder then perform public.grow_span(p_id,who[p],who[p],f); end if;
    end loop;
  end loop;

  update public.transcript_progress set decided=hi where transcript_id=p_id;
  perform public.close_spans(p_id,hi-3);
  delete from public.transcript_levels where transcript_id=p_id and frame<=hi-8;
end $$;

-- Adds a frame to what someone is saying. A pause of a second or 25 seconds of
-- talking starts a new line.
create or replace function public.grow_span(p_id uuid,p_phone uuid,p_speaker uuid,p_frame bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.transcript_spans set to_f=p_frame,state=case when p_frame-from_f>=99 then 'ready' else state end
    where transcript_id=p_id and phone=p_phone and speaker is not distinct from p_speaker and state='open' and to_f>=p_frame-4;
  if not found then
    insert into public.transcript_spans(transcript_id,phone,speaker,from_f,to_f) values(p_id,p_phone,p_speaker,p_frame,p_frame);
  end if;
end $$;

-- What ended before this frame can be sent. A knock or a cough is not worth a line.
create or replace function public.close_spans(p_id uuid,p_before bigint) returns void
language sql security definer set search_path='' as $$
  delete from public.transcript_spans where transcript_id=p_id and state='open' and to_f<p_before
    and to_f-from_f<case when speaker is null then 2 else 1 end;
  update public.transcript_spans set state='ready' where transcript_id=p_id and state='open' and to_f<p_before;
$$;

-- ── For the recorder, with a pass ─────────────────────────────────────────
create or replace function public.pass_holder(p_pass text) returns public.transcript_members
language plpgsql stable security definer set search_path='' as $$
declare
  m public.transcript_members;
begin
  select m1.* into m from public.transcript_members m1 join public.transcripts t on t.id=m1.transcript_id
    join public.game_sessions g on g.id=t.session_id
    where m1.pass_hash=sha256(convert_to(coalesce(p_pass,''),'UTF8'))
      and (t.ended_at is null or t.ended_at>clock_timestamp()-interval '24 hours')
      and (g.dm_id=m1.player_id or exists(select from public.session_members s
        where s.session_id=g.id and s.player_id=m1.player_id));
  if not found then raise exception 'This recording pass is no longer valid' using errcode='28000'; end if;
  return m;
end $$;

-- A phone reports how loud the speech it heard was, and learns which stretches
-- of audio it should send. p_levels is [{"f": first frame, "v": [dB, ...],
-- "p": [pitch or null, ...], "own": true while teaching}].
create or replace function public.speech_tick(p_pass text,p_state text,p_upto bigint,p_floor real,p_levels jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  m public.transcript_members := public.pass_holder(p_pass);
  t public.transcripts;
  g public.transcript_progress;
  now_f bigint; last_f bigint; target bigint; at_f bigint; mine real; lvl real;
  part jsonb; j integer;
begin
  if p_state not in ('on','paused','left') or p_upto is null or jsonb_typeof(p_levels) is distinct from 'array'
    or pg_column_size(p_levels)>200000 then raise exception 'Unreadable report'; end if;
  perform public.expire_transcripts((select session_id from public.transcripts where id=m.transcript_id));
  select * into t from public.transcripts where id=m.transcript_id for update;
  select * into g from public.transcript_progress where transcript_id=t.id;
  now_f := public.speech_frame(clock_timestamp());
  last_f := least(now_f,coalesce(public.speech_frame(t.ended_at),now_f));
  -- The internet was gone for everyone. Give the other phones a moment to return.
  if g.ticked_at<clock_timestamp()-interval '15 seconds' then g.resumed_at := clock_timestamp(); end if;

  select level into mine from public.transcript_voices where transcript_id=t.id and speaker=m.player_id and phone=m.player_id;
  for part in select value from jsonb_array_elements(p_levels) loop
    for j in 0..jsonb_array_length(part->'v')-1 loop
      at_f := (part->>'f')::bigint+j; lvl := greatest(-96,least(0,(part->'v'->>j)::real));
      if at_f>last_f or at_f<public.speech_frame(t.started_at) then continue; end if;
      if at_f>g.decided then
        insert into public.transcript_levels values(t.id,at_f,m.player_id,lvl,(part->'p'->>j)::real,
          coalesce((part->>'own')::boolean,false))
          on conflict do nothing;
      elsif m.upto<at_f and not coalesce((part->>'own')::boolean,false) and lvl>=coalesce(mine,p_floor+25)-7
        and not exists(select from public.transcript_spans where transcript_id=t.id and at_f between from_f and to_f+2) then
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

  -- Wait for phones that are still connected, then decide who spoke.
  select min(upto) into target from public.transcript_members where transcript_id=t.id and state='on'
    and (seen_at>clock_timestamp()-interval '20 seconds' or g.resumed_at>clock_timestamp()-interval '20 seconds');
  target := least(coalesce(target,last_f),last_f);
  if t.status='active' then target := target-6;
  elsif t.ended_at<clock_timestamp()-interval '30 seconds' then target := last_f; end if;
  perform public.decide_speech(t.id,target);
  select * into g from public.transcript_progress where transcript_id=t.id;
  if t.status='ended' and g.decided>=last_f then
    perform public.close_spans(t.id,last_f+1);
    -- Every phone has reported everything, so what describes a voice can go.
    if not exists(select from public.transcript_members where transcript_id=t.id and state<>'left' and upto<last_f) then
      delete from public.transcript_voices where transcript_id=t.id;
      delete from public.transcript_levels where transcript_id=t.id;
    end if;
  end if;

  -- Phones set their clocks by the middle of this call, so that waiting for others does not matter.
  return jsonb_build_object('now',floor(extract(epoch from now()+(clock_timestamp()-now())/2)*1000),'status',t.status,
    'decided',g.decided,'end',last_f,'spans',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'from',from_f,'to',to_f) order by from_f),'[]')
      from (select * from public.transcript_spans where transcript_id=t.id and phone=m.player_id and state='ready'
        order by from_f limit 40) s));
end $$;

-- Allows one stretch of audio to be transcribed. Six hours of speech is the limit
-- for one recording, and a retry is not counted twice.
create or replace function public.speech_accept(p_pass text,p_span uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  m public.transcript_members := public.pass_holder(p_pass);
  s public.transcript_spans;
  t public.transcripts;
  secs integer;
begin
  select * into t from public.transcripts where id=m.transcript_id for update;
  select * into s from public.transcript_spans where id=p_span and transcript_id=t.id and phone=m.player_id for update;
  if not found or s.state='done' then return '{"state":"done"}'; end if;
  if s.state='open' or s.leased_until>clock_timestamp() then return '{"state":"wait"}'; end if;
  secs := ceil((s.to_f-s.from_f+1)/4.0);
  if s.tries=0 then
    if (select spent from public.transcript_progress where transcript_id=t.id)+secs>21600 then
      update public.transcripts set problem='limit',revision=revision+1 where id=t.id and problem<>'limit';
      update public.transcript_spans set state='done' where id=s.id;
      return '{"state":"done"}';
    end if;
    update public.transcript_progress set spent=spent+secs where transcript_id=t.id;
  elsif s.tries>=50 then
    update public.transcript_spans set state='done' where id=s.id;
    return '{"state":"done"}';
  end if;
  update public.transcript_spans set tries=tries+1,leased_until=clock_timestamp()+interval '90 seconds' where id=s.id;
  return jsonb_build_object('state','go','seconds',secs,'names',(select coalesce(jsonb_agg(distinct w),'[]') from (
    select btrim(c.name) w from public.characters c where c.session_id=t.session_id
    union all select btrim(f.handle) from public.session_members x join public.profiles f on f.id=x.player_id
      where x.session_id=t.session_id) names where length(w) between 2 and 60));
end $$;

-- Saves what was said, or why it could not be transcribed yet.
create or replace function public.speech_save(p_pass text,p_span uuid,p_text text,p_problem text default null) returns void
language plpgsql security definer set search_path='' as $$
declare
  m public.transcript_members := public.pass_holder(p_pass);
  s public.transcript_spans;
  campaign uuid;
begin
  if p_problem is not null and p_problem not in ('key','balance','busy') then raise exception 'Unknown problem'; end if;
  select session_id into campaign from public.transcripts where id=m.transcript_id for update;
  select * into s from public.transcript_spans where id=p_span and transcript_id=m.transcript_id and phone=m.player_id for update;
  if not found or s.state<>'ready' then return; end if;
  update public.transcripts set problem=coalesce(p_problem,''),revision=revision+1
    where id=m.transcript_id and problem<>coalesce(p_problem,'') and problem<>'limit';
  if p_problem is not null then
    update public.transcript_spans set leased_until=null where id=s.id;
    return;
  end if;
  update public.transcript_spans set state='done',leased_until=null where id=s.id;
  if btrim(coalesce(p_text,''))<>'' then
    insert into public.transcript_lines(transcript_id,span_id,speaker,name,at,text) values(m.transcript_id,s.id,s.speaker,
      public.speaker_label(campaign,s.speaker),to_timestamp(s.from_f/4.0),left(btrim(p_text),4000));
  end if;
end $$;

-- ── Who may call what ─────────────────────────────────────────────────────
revoke all on function public.speech_frame(timestamptz),public.speaker_label(uuid,uuid),public.expire_transcripts(uuid),
  public.own_line(uuid),public.decide_speech(uuid,bigint),public.grow_span(uuid,uuid,uuid,bigint),public.close_spans(uuid,bigint),
  public.pass_holder(text) from public,anon,authenticated;
revoke all on function public.can_read_transcript(uuid),public.start_transcript(uuid,text),public.join_transcript(uuid),
  public.forget_voice(uuid),public.end_transcript(uuid),public.rename_transcript(uuid,text),public.delete_transcript(uuid),
  public.edit_line(uuid,text),public.delete_line(uuid),public.assign_line(uuid,uuid),
  public.transcript_speakers(uuid),public.my_transcripts() from public,anon;
grant execute on function public.can_read_transcript(uuid),public.start_transcript(uuid,text),public.join_transcript(uuid),
  public.forget_voice(uuid),public.end_transcript(uuid),public.rename_transcript(uuid,text),public.delete_transcript(uuid),
  public.edit_line(uuid,text),public.delete_line(uuid),public.assign_line(uuid,uuid),
  public.transcript_speakers(uuid),public.my_transcripts() to authenticated;
-- The recorder is not signed in. Its pass decides what it may do.
revoke all on function public.speech_tick(text,text,bigint,real,jsonb),public.speech_accept(text,uuid),
  public.speech_save(text,uuid,text,text) from public;
grant execute on function public.speech_tick(text,text,bigint,real,jsonb),public.speech_accept(text,uuid),
  public.speech_save(text,uuid,text,text) to anon,authenticated;
grant usage on schema public to anon;
notify pgrst, 'reload schema';
commit;
