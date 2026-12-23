-- Requires 019. Makes transcripts faster, keeps them in the order people spoke, tells
-- people apart by how their voices sound, and remembers their voices, so that everyone
-- reads their lines only once. That last part needs the function "transcribe" from the
-- same release. Apps from 2.3.6 keep working. Safe to re-run.
-- See supabase/TRANSCRIPTS.md for what it improves and by how much.
begin;

-- Finding who else spoke at a moment must stay quick after hours of talk.
create index if not exists transcript_spans_order on public.transcript_spans(transcript_id,from_f);

-- How a voice sounds, apart from how loud it is: 12 numbers that each stray by about
-- 1 while the same person talks. Phones report them from version 2.4.1, one letter for
-- each number. Deleted with the rest of what describes a voice when the recording is
-- over.
alter table public.transcript_levels add column if not exists sound text;
alter table public.transcript_voices add column if not exists sound real[],
  add column if not exists sounds integer not null default 0, -- frames it is the average of
  add column if not exists guessed real not null default 0;   -- frames found by looking back instead of taught

-- What people's voices are like on their own phone, from the lines they read. This is
-- never a recording, only 13 numbers. Kept until they read again, forget their voice
-- or delete their account. Nobody can read it but the function "transcribe".
create table if not exists public.kept_voices (
  speaker uuid primary key references public.profiles on delete cascade,
  sound real[] not null,
  pitch real,
  read_at timestamptz not null default clock_timestamp()
);
alter table public.kept_voices enable row level security;
revoke all on public.kept_voices from public,anon,authenticated;

alter table public.transcript_members add column if not exists since bigint not null default 0, -- listening without a gap from here on
  add column if not exists sure boolean; -- whether looking back tells which voice is theirs
alter table public.transcript_lines add column if not exists named boolean not null default false; -- by the DM

alter table public.transcript_progress add column if not exists names text[], -- from the chapters, as hints for the speech service
  -- When to look back again, counted in frames of speech
  add column if not exists spoken integer not null default 0,
  add column if not exists look_at integer not null default 12,
  add column if not exists fresh integer not null default 0,  -- when the last phone joined or returned
  add column if not exists asked integer not null default 0,  -- times the function was asked to look back, without an answer
  add column if not exists looked bigint not null default 0;  -- the last frame it has looked at

-- Replaced below by one that takes another argument.
drop function if exists public.decide_speech(uuid,bigint);

-- ── Where a line ends ─────────────────────────────────────────────────────
-- How long someone may pause within a line, in quarter seconds. The longer the
-- line, the shorter the pause that ends it, so that a story appears bit by bit
-- while words and sentences stay whole.
create or replace function public.line_pause(p_from bigint,p_to bigint) returns integer
language sql immutable set search_path='' as $$
  select case when p_to-p_from<16 then 3 when p_to-p_from<48 then 1 else 0 end
$$;

-- Whether someone else began to speak after this line did. What its speaker says
-- after a pause then belongs below the reply, in a new line.
create or replace function public.line_answered(p_id uuid,p_span uuid,p_speaker uuid,p_from bigint,p_until bigint) returns boolean
language sql stable set search_path='' as $$
  select exists(select from public.transcript_spans where transcript_id=p_id and id<>p_span
    and speaker is distinct from p_speaker and from_f>p_from and from_f<p_until and to_f>from_f)
$$;

-- Whether someone else was speaking at this moment. No line is longer than 100.
create or replace function public.others_spoke(p_id uuid,p_span uuid,p_speaker uuid,p_frame bigint) returns boolean
language sql stable set search_path='' as $$
  select exists(select from public.transcript_spans where transcript_id=p_id and id<>p_span
    and speaker<>coalesce(p_speaker,'00000000-0000-0000-0000-000000000000') and from_f between p_frame-100 and p_frame and to_f>=p_frame)
$$;

-- Adds a frame to what someone is saying, or starts a new line with it.
create or replace function public.grow_span(p_id uuid,p_phone uuid,p_speaker uuid,p_frame bigint) returns void
language plpgsql security definer set search_path='' as $$
declare
  s public.transcript_spans;
begin
  select * into s from public.transcript_spans where transcript_id=p_id and phone=p_phone and speaker is not distinct from p_speaker
    and state='open' and p_frame>=from_f order by to_f desc limit 1;
  if s.id is not null and (p_frame<=s.to_f+1 or (p_frame-s.to_f-1<=public.line_pause(s.from_f,s.to_f)
    and not public.line_answered(p_id,s.id,p_speaker,s.from_f,p_frame))) then
    -- 25 seconds without any pause are cut all the same.
    update public.transcript_spans set to_f=greatest(to_f,p_frame),state=case when p_frame-from_f>=99 then 'ready' else state end where id=s.id;
    return;
  end if;
  insert into public.transcript_spans(transcript_id,phone,speaker,from_f,to_f) values(p_id,p_phone,p_speaker,p_frame,p_frame);
  -- `close_spans` drops the one before if it was only a knock.
  update public.transcript_spans set state='ready' where id=s.id and to_f-from_f>=case when p_speaker is null then 2 else 1 end;
end $$;

-- What ended long enough before this frame can be sent. A knock or a cough is not
-- worth a line.
create or replace function public.close_spans(p_id uuid,p_before bigint) returns void
language sql security definer set search_path='' as $$
  delete from public.transcript_spans where transcript_id=p_id and state='open' and to_f<p_before-3
    and to_f-from_f<case when speaker is null then 2 else 1 end;
  update public.transcript_spans s set state='ready' where transcript_id=p_id and state='open' and to_f<p_before
    and to_f-from_f>=case when speaker is null then 2 else 1 end
    and (p_before-to_f>public.line_pause(from_f,to_f) or public.line_answered(p_id,s.id,speaker,from_f,p_before));
$$;

-- ── Who spoke ─────────────────────────────────────────────────────────────
create or replace function public.voice_numbers(p_letters text) returns real[]
language sql immutable strict set search_path='' as $$
  select array(select (ascii(letter)-80)/6.0 from unnest(string_to_array(p_letters,null)) with ordinality u(letter,place) order by place)
$$;

-- Adds a frame to what someone teaches about their voice: how loud it is on every
-- phone, its pitch and its sound. p_levels and p_quiet are in the order of p_who.
create or replace function public.learn_voice(p_id uuid,p_speaker uuid,p_who uuid[],p_levels real[],p_quiet real[],p_tone real,p_frame bigint) returns void
language sql security definer set search_path='' as $$
  insert into public.transcript_voices as old(transcript_id,speaker,phone,level,weight,tones)
    select p_id,p_speaker,p_who[x],coalesce(p_levels[x],p_quiet[x]+3),1,
      case when p_who[x]=p_speaker and p_tone is not null then array[p_tone] else '{}' end
    from generate_subscripts(p_who,1) x
  on conflict(transcript_id,speaker,phone) do update set weight=least(old.weight+1,40),guessed=0,
    -- What was only guessed before no longer counts.
    level=case when old.weight=0 then excluded.level else old.level+(excluded.level-old.level)/(least(old.weight,39)+1) end,
    tones=case when old.weight=0 then excluded.tones else (old.tones||excluded.tones)[1:80] end,
    sounds=case when old.weight=0 then 0 else old.sounds end;
  update public.transcript_voices y set sounds=y.sounds+1,sound=case when y.sounds=0 then public.voice_numbers(l.sound) else
      array(select usual+(now-usual)/(y.sounds+1) from unnest(public.voice_numbers(l.sound),y.sound) with ordinality u(now,usual,place) order by place) end
    from public.transcript_levels l where l.transcript_id=p_id and l.frame=p_frame and l.sound is not null
      and l.level>p_quiet[array_position(p_who,l.phone)]+7
      and y.transcript_id=p_id and y.speaker=p_speaker and y.phone=l.phone;
  insert into public.kept_voices(speaker,sound,pitch) select speaker,sound,(select percentile_cont(0.5) within group (order by u) from unnest(tones) u)
    from public.transcript_voices where transcript_id=p_id and speaker=p_speaker and phone=p_speaker and weight>=12 and sounds>=12
  on conflict(speaker) do update set sound=excluded.sound,pitch=excluded.pitch,read_at=excluded.read_at;
$$;

-- Looking back takes the last eight minutes, and what was heard of lines that the DM gave
-- to someone. Once decided, everything else that is older is deleted.
create or replace function public.drop_levels(p_id uuid,p_since bigint,p_decided bigint) returns void
language sql security definer set search_path='' as $$
  delete from public.transcript_levels l where transcript_id=p_id and frame>p_since-1920 and frame<=p_decided-1920
    and not exists(select from public.transcript_spans s join public.transcript_lines n on n.span_id=s.id
      where s.transcript_id=p_id and s.from_f between l.frame-100 and l.frame and s.to_f>=l.frame and n.named);
$$;

-- Finds the speaker of every frame up to p_to. All phones have reported up to
-- p_seen, and what lies between helps to decide. Unlike in 019 it compares how the
-- voices sound and decides sooner.
create or replace function public.decide_speech(p_id uuid,p_to bigint,p_seen bigint) returns void
language plpgsql security definer set search_path='' as $$
declare
  -- Set with real meetings, played through a phone in front of each person, who also
  -- turned their heads.
  switch constant real := 5;          -- how much better a new speaker must fit
  spread constant real := 2;          -- how far a level strays from the pattern, in dB
  untaught constant real := 6;        -- and how much further before it is learned
  louder constant real := 6;          -- how much louder a second speaker makes their own phone
  sounding constant real := 0.6;      -- how much the sound of a voice counts next to its loudness
  since bigint; nxt bigint; lo bigint; hi bigint; f bigint;
  who uuid[]; quiet real[];           -- phones, and the noise on each
  n integer; nf integer; i integer; p integer; x integer; b integer; k integer;
  heard real[]; learned real[]; stray real[]; base real[]; -- by (speaker-1)*n+phone
  tone real[]; taught boolean[];      -- by speaker
  obs real[]; pitch real[]; clear real[]; own integer[]; busy boolean[]; -- by frame
  unlike real[]; described boolean[]; -- by ((frame-1)*n+speaker-1)*n+phone, and by frame
  cost real[]; ahead real[]; past real[]; now_c real[];  -- by (frame-1)*m+speaker
  m integer;                          -- n+1 is a stranger, and m=n+2 no voice at all
  s real; sw real; sd real; e real; c real; v real; low real; next_best real;
  talk integer := 0; reading boolean := false; -- frames of speech, and whether someone read their lines
  r record;
begin
  select decided into since from public.transcript_progress where transcript_id=p_id;
  if p_to<=since then return; end if;
  select min(frame) into nxt from public.transcript_levels where transcript_id=p_id and frame>since;
  if nxt is null or nxt>p_to then
    -- Nothing was said until the next report, so skip ahead to it.
    update public.transcript_progress set decided=p_to where transcript_id=p_id;
    perform public.close_spans(p_id,p_to);
    perform public.drop_levels(p_id,since,p_to);
    return;
  end if;
  lo := nxt-8; hi := least(p_to,nxt+199); nf := (least(hi+3,p_seen)-lo+1)::integer;

  select array_agg(player_id order by player_id),array_agg(coalesce(floor,-75) order by player_id) into who,quiet
    from public.transcript_members where transcript_id=p_id and (state='on' or player_id in
      (select phone from public.transcript_levels where transcript_id=p_id and frame between lo and lo+nf-1));
  n := cardinality(who); m := n+2;
  heard := array_fill(0::real,array[n*n]); learned := array_fill(0::real,array[n*n]);
  stray := array_fill(0::real,array[n*n]); base := array_fill(0::real,array[n*n]);
  tone := array_fill(null::real,array[n]); taught := array_fill(false,array[n]);
  for r in select *,(select percentile_cont(0.5) within group (order by u) from unnest(tones) u) middle
    from public.transcript_voices where transcript_id=p_id loop
    p := array_position(who,r.speaker); x := array_position(who,r.phone);
    if p is null or x is null then continue; end if;
    heard[(p-1)*n+x] := r.level; learned[(p-1)*n+x] := r.weight+r.guessed;
    if p=x then tone[p] := r.middle; taught[p] := r.weight>0; end if;
  end loop;
  -- A voice that nobody has taught, or not to this phone, is as much quieter on
  -- someone else's phone as the known ones are. Without any that is 10 dB.
  s := 10; k := 1;
  for p in 1..n loop
    for x in 1..n loop
      if p<>x and learned[(p-1)*n+x]>=6 and learned[(x-1)*n+x]>=6 then
        s := s+heard[(x-1)*n+x]-heard[(p-1)*n+x]; k := k+1;
      end if;
    end loop;
  end loop;
  for x in 1..n loop
    if learned[(x-1)*n+x]=0 then heard[(x-1)*n+x] := quiet[x]+25; end if;
    for p in 1..n loop
      if p<>x and learned[(p-1)*n+x]=0 then heard[(p-1)*n+x] := heard[(x-1)*n+x]-s/k; end if;
    end loop;
  end loop;
  -- What is not known about someone counts neither for nor against them. Otherwise
  -- all they say would go to those who are known.
  for p in 1..n loop
    for x in 1..n loop
      sd := spread+untaught/(1+learned[(p-1)*n+x]/2);
      stray[(p-1)*n+x] := sd;
      base[(p-1)*n+x] := 2*ln(sd)-case when taught[p] then 2.6 else 2 end/(1+learned[(p-1)*n+x]/2);
    end loop;
  end loop;

  obs := array_fill(null::real,array[nf*n]); own := array_fill(0,array[nf]); busy := array_fill(false,array[nf]);
  pitch := array_fill(null::real,array[nf]); clear := array_fill(null::real,array[nf]);
  for r in select * from public.transcript_levels where transcript_id=p_id and frame between lo and lo+nf-1 loop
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

  -- How unlike each person's voice every phone's sound is: about 12 for the one who
  -- speaks, and more for the others.
  unlike := array_fill(null::real,array[nf*n*n]); described := array_fill(false,array[nf]);
  for r in select l.frame,l.phone,y.speaker,l.level,(select sum((now-usual)^2) from unnest(l.numbers,y.sound) u(now,usual)) away
    from (select frame,phone,level,public.voice_numbers(sound) numbers from public.transcript_levels
      where transcript_id=p_id and frame between lo and lo+nf-1 and sound is not null offset 0) l
    join public.transcript_voices y on y.transcript_id=p_id and y.phone=l.phone and y.sounds>=6 loop
    p := array_position(who,r.speaker); x := array_position(who,r.phone); i := (r.frame-lo)::integer+1;
    if p is null or r.level<=quiet[x]+7 then continue; end if;
    unlike[((i-1)*n+p-1)*n+x] := r.away; described[i] := true;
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
          sd := stray[(p-1)*n+x];
          s := s+(v-heard[(p-1)*n+x])/(sd*sd); sw := sw+1/(sd*sd);
        end if;
      end loop;
      s := s/sw; c := (s/9)*(s/9);
      for x in 1..n loop
        v := obs[(i-1)*n+x]; e := heard[(p-1)*n+x]+s;
        -- A phone only reports what is 7 dB above its background noise.
        e := case when v is null then greatest(0,e-quiet[x]-6) else v-greatest(e,quiet[x]) end/stray[(p-1)*n+x];
        -- One phone alone decides little, because it may be a moment early or late, or
        -- someone turned away from it.
        c := c+ln(1+e*e)+base[(p-1)*n+x];
      end loop;
      if pitch[i] is not null then
        c := c+case when tone[p] is null then 1 else least(((pitch[i]-tone[p])/5)^2,3) end;
      end if;
      if described[i] then
        s := 0; k := 0;
        for x in 1..n loop
          v := unlike[((i-1)*n+p-1)*n+x];
          if v is not null then s := s+v; k := k+1; end if;
        end loop;
        c := c+sounding*case when k=0 then 10 else least(s/k,30) end;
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
    if described[i] then
      cost[i*m-1] := cost[i*m-1]+sounding*18; cost[i*m] := cost[i*m]+sounding*18;
    end if;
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
  for i in 1..nf loop
    f := lo+i-1; low := null;
    exit when f>greatest(hi,p_seen-2); -- two frames more show whether two people talk at once
    for p in 1..m loop low := least(low,past[p]); end loop;
    if not busy[i] then
      for p in 1..m loop past[p] := least(past[p]-low,switch/2); end loop;
      hi := greatest(hi,f);
      continue;
    end if;
    b := 1; c := null; next_best := null;
    for p in 1..m loop
      past[p] := least(past[p]-low,switch)+cost[(i-1)*m+p]; v := past[p]+ahead[(i-1)*m+p];
      if c is null or v<c then c := v; b := p; end if;
    end loop;
    if f>hi then
      -- What follows can make up for a difference of `switch` at most, so anything
      -- clearer than that is certain already.
      for p in 1..m loop if p<>b then next_best := least(next_best,past[p]); end if; end loop;
      exit when next_best-past[b]<=switch;
      hi := f;
    end if;
    if f<=since then continue; end if;

    if own[i]<>0 then
      p := own[i]; -- teaching, so this is certainly the owner, on every phone
      if p>0 and coalesce(obs[(i-1)*n+p],-99)>quiet[p]+7 then -- as the app counts it
        perform public.learn_voice(p_id,who[p],who,obs[(i-1)*n+1:i*n],quiet,pitch[i],f);
        reading := true;
      end if;
      continue;
    end if;
    if b=m then continue; end if;
    talk := talk+1;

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

    -- Someone else talking at the same time is louder on their own phone than this
    -- speaker can explain, and the sound there is more like their voice.
    for p in 1..n loop
      if p=b or learned[(p-1)*n+p]=0 or learned[(b-1)*n+p]=0
        or coalesce(obs[(i-1)*n+p],-99)<heard[(p-1)*n+p]-9 then continue; end if;
      c := 0; k := 0; e := 0; sw := 0;
      for x in greatest(1,i-2)..least(nf,i+2) loop
        if obs[(x-1)*n+p] is null or obs[(x-1)*n+b] is null then continue; end if;
        s := obs[(x-1)*n+b]-heard[(b-1)*n+b];
        c := c+obs[(x-1)*n+p]-greatest(heard[(b-1)*n+p]+s,quiet[p]); k := k+1;
      end loop;
      if k<3 or c<0 then continue; end if;
      for x in greatest(1,i-2)..least(nf,i+2) loop
        v := unlike[((x-1)*n+b-1)*n+p]; s := unlike[((x-1)*n+p-1)*n+p];
        if v is not null and s is not null then e := e+least(v,60)-least(s,60); sw := sw+1; end if;
      end loop;
      -- Phones that do not report the sound go by loudness alone, as before.
      if (c/k+case when sw>0 then 2*e/sw else 0 end>=louder) then perform public.grow_span(p_id,who[p],who[p],f); end if;
    end loop;
  end loop;

  update public.transcript_progress set decided=hi,spoken=spoken+talk,look_at=case when reading then least(look_at,spoken) else look_at end
    where transcript_id=p_id;
  perform public.close_spans(p_id,hi);
  perform public.drop_levels(p_id,since,hi);
end $$;

-- ── Looking back ──────────────────────────────────────────────────────────
-- Several minutes of talk as a whole tell better who is who than the last moment
-- does. So the function "transcribe" now and then sorts them by voice, while it waits
-- for the speech service. It then says what everyone's voice is like on every phone,
-- also of people who did not read their lines this time, and corrects earlier names.

-- A phone joined or returned, so what is known of the voices on it is out of date.
create or replace function public.look_soon(p_id uuid) returns void
language sql security definer set search_path='' as $$
  update public.transcript_progress set fresh=spoken,look_at=least(look_at,spoken+12) where transcript_id=p_id
$$;

-- What the phones heard in the last eight minutes, and of the last three lines before
-- that which the DM gave to each person while it was still there. Only for the function.
create or replace function public.speech_heard(p_transcript uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with g as (select decided from public.transcript_progress where transcript_id=p_transcript),
  phone as (select player_id id,row_number() over (order by player_id)-1 place,coalesce(floor,-75) quiet,since
    from public.transcript_members,g where transcript_id=p_transcript and state='on' and since<decided-8),
  taught as (select p.id,jsonb_build_object('pitch',(select percentile_cont(0.5) within group (order by u) from public.transcript_voices o,unnest(o.tones) u
        where o.transcript_id=p_transcript and o.speaker=p.id and o.phone=p.id),
      'level',jsonb_agg(v.level order by q.place),'sound',jsonb_agg(case when v.sounds>=6 then v.sound end order by q.place)) voice
    from phone p cross join phone q
    left join public.transcript_voices v on v.transcript_id=p_transcript and v.speaker=p.id and v.phone=q.id and v.weight>0
    group by p.id having bool_or(v.phone=p.id and v.weight>=8)),
  told as (select * from (select s.id,s.from_f,s.to_f,row_number() over (partition by l.speaker order by s.from_f desc) latest
      from public.transcript_lines l join public.transcript_spans s on s.id=l.span_id,g
      where l.transcript_id=p_transcript and l.named and l.speaker is not null and s.from_f<=g.decided-1920
        and exists(select from public.transcript_levels v where v.transcript_id=p_transcript and v.frame between s.from_f and s.to_f)) l where latest<=3),
  spoken as (select id from told union all select s.id from public.transcript_spans s,g
    where s.transcript_id=p_transcript and s.state<>'open' and s.from_f>g.decided-1920 and s.to_f<=g.decided)
  select jsonb_build_object('upto',(select decided from g),
    'phones',(select jsonb_agg(jsonb_build_object('id',p.id,'quiet',p.quiet,'since',p.since,'taught',taught.voice,
        'kept',case when taught.id is null then (select jsonb_build_object('sound',k.sound,'pitch',k.pitch) from public.kept_voices k where k.speaker=p.id) end)
        order by p.place) from phone p left join taught on taught.id=p.id),
    'heard',(select coalesce(jsonb_agg(jsonb_build_array(l.frame,p.place,l.level,l.tone,l.sound,l.own) order by l.frame),'[]')
      from public.transcript_levels l join phone p on p.id=l.phone,g where l.transcript_id=p_transcript and l.frame<=g.decided
        and (l.frame>g.decided-1920 or exists(select from told where l.frame between from_f and to_f))),
    -- Lines, with who is said to have spoken, and whether a person has said so
    'lines',(select coalesce(jsonb_agg(jsonb_build_array(s.id,s.from_f,s.to_f,coalesce(p.place,-1),coalesce(l.named,false),coalesce(l.edited,false))),'[]')
      from spoken join public.transcript_spans s using(id) left join public.transcript_lines l on l.span_id=s.id
      cross join lateral (select case when l.named then l.speaker else s.speaker end who) w left join phone p on p.id=w.who
      where w.who is null or p.id is not null))
$$;

-- What the function found: how each voice is on every phone, whether it is sure of
-- someone, and lines that someone else spoke. What people taught or corrected stays.
create or replace function public.speech_learned(p_transcript uuid,p_upto bigint,p_voices jsonb,p_sure jsonb,p_names jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts;
begin
  select * into t from public.transcripts where id=p_transcript for update;
  update public.transcript_progress set asked=0,looked=p_upto where transcript_id=t.id and looked<p_upto;
  if not found then return; end if; -- a later look was faster

  update public.transcript_spans s set speaker=x.speaker from jsonb_to_recordset(p_names) x(span uuid,speaker uuid)
    where s.id=x.span and s.transcript_id=t.id and s.state<>'open';
  update public.transcript_lines l set speaker=x.speaker,name=public.speaker_label(t.session_id,x.speaker)
    from jsonb_to_recordset(p_names) x(span uuid,speaker uuid)
    where l.span_id=x.span and l.transcript_id=t.id and not l.named and not l.edited and l.speaker is distinct from x.speaker;

  -- Once a recording is over, nothing that describes a voice may stay behind.
  if t.status='ended' then return; end if;
  insert into public.transcript_voices as old(transcript_id,speaker,phone,level,weight,guessed,tones,sound,sounds)
    select t.id,x.speaker,x.phone,x.level,0,least(x.frames,40),case when x.pitch is null then '{}' else array[x.pitch] end,
      x.sound,case when x.sound is null then 0 else 40 end
    from jsonb_to_recordset(p_voices) x(speaker uuid,phone uuid,level real,frames real,pitch real,sound real[])
    join public.transcript_members m on m.transcript_id=t.id and m.player_id=x.speaker
  on conflict(transcript_id,speaker,phone) do update set level=excluded.level,guessed=excluded.guessed,tones=excluded.tones,
    sound=coalesce(excluded.sound,old.sound),sounds=greatest(excluded.sounds,old.sounds) where old.weight=0;
  update public.transcript_members m set sure=value::boolean from jsonb_each_text(p_sure)
    where m.transcript_id=t.id and m.player_id=key::uuid and m.sure is distinct from value::boolean;
  if found then update public.transcripts set revision=revision+1 where id=t.id; end if;
end $$;

-- ── For the apps ──────────────────────────────────────────────────────────
-- As in 019. Whoever joins brings along the voice they taught before.
create or replace function public.join_transcript(p_transcript uuid) returns text
language plpgsql security definer set search_path='' as $$
declare
  t public.transcripts;
  pass text := replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  now_f bigint := public.speech_frame(clock_timestamp());
begin
  if not public.can_read_transcript(p_transcript) then raise exception 'This recording is not available to you'; end if;
  perform public.expire_transcripts((select session_id from public.transcripts where id=p_transcript));
  select * into t from public.transcripts where id=p_transcript for update;
  if t.status is distinct from 'active' then raise exception 'This recording has ended'; end if;
  insert into public.transcript_members(transcript_id,player_id,pass_hash,upto,since)
    values(t.id,auth.uid(),sha256(convert_to(pass,'UTF8')),now_f,now_f)
  on conflict(transcript_id,player_id) do update set pass_hash=excluded.pass_hash,state='on',
    seen_at=excluded.seen_at,upto=excluded.upto,since=excluded.since,floor=null;
  insert into public.transcript_voices(transcript_id,speaker,phone,level,weight,tones,sound,sounds)
    select t.id,speaker,speaker,-50,0,case when pitch is null then '{}' else array[pitch] end,sound,40 from public.kept_voices where speaker=auth.uid()
    on conflict do nothing;
  perform public.look_soon(t.id);
  update public.transcripts set revision=revision+1 where id=t.id;
  return pass;
end $$;

-- As in 019, and also forgets the voice that was kept. Without a recording it forgets
-- the voice everywhere.
create or replace function public.forget_voice(p_transcript uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  -- Everything that changes a recording starts by locking it, so nothing waits in a circle.
  perform from public.transcripts t where (p_transcript is null or t.id=p_transcript)
    and exists(select from public.transcript_voices v where v.transcript_id=t.id and v.speaker=auth.uid()) order by t.id for update;
  delete from public.transcript_voices where speaker=auth.uid() and (p_transcript is null or transcript_id=p_transcript);
  delete from public.kept_voices where speaker=auth.uid();
  update public.transcript_members set sure=null where player_id=auth.uid() and sure is not null and (p_transcript is null or transcript_id=p_transcript);
end $$;

-- When the caller read the lines their voice is known by, or null.
create or replace function public.my_voice() returns timestamptz
language sql stable security definer set search_path='' as $$
  select read_at from public.kept_voices where speaker=auth.uid()
$$;

-- As in 019. The DM's word is final, and tells the function whose voice that was.
create or replace function public.assign_line(p_line uuid,p_speaker uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  t uuid := (select transcript_id from public.transcript_lines where id=p_line);
  s uuid;
begin
  perform from public.transcripts where id=t for update;
  s := public.own_line(p_line);
  if not public.is_session_dm(s) then raise exception 'Only the chronicle DM can change who spoke'; end if;
  if p_speaker is not null and not exists(select from public.game_sessions where id=s and dm_id=p_speaker)
    and not exists(select from public.session_members where session_id=s and player_id=p_speaker)
    then raise exception 'That person is not in this chronicle'; end if;
  update public.transcript_lines set speaker=p_speaker,name=public.speaker_label(s,p_speaker),named=true where id=p_line;
  update public.transcript_progress set look_at=least(look_at,spoken) where transcript_id=t;
end $$;

-- As in 019, but a voice is also ready when it was kept or found by looking back.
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
          'state',m.state,'live',m.seen_at>clock_timestamp()-interval '30 seconds','ready',w.taught or w.found,
          -- They read their lines before, but Mage cannot tell which voice is theirs now.
          'unsure',w.kept and not w.taught and not w.found) order by m.player_id),'[]')
        from public.transcript_members m join public.transcript_progress p on p.transcript_id=m.transcript_id
        cross join lateral (select exists(select from public.kept_voices where speaker=m.player_id) kept) k
        cross join lateral (select k.kept,exists(select from public.transcript_voices v where v.transcript_id=t.id
            and v.speaker=m.player_id and v.phone=m.player_id and v.weight>=12) taught,
          -- Without answers from the function, only voices taught here are known.
          coalesce(m.sure,k.kept) and p.asked<4 found) w
        where m.transcript_id=t.id)) order by t.started_at),'[]')
    from public.transcripts t join public.game_sessions g on g.id=t.session_id
    where t.status='active' and (g.dm_id=auth.uid() or public.is_session_member(g.id)));
end $$;

-- ── For the recorder, with a pass ─────────────────────────────────────────
create or replace function public.speech_tick(p_pass text,p_state text,p_upto bigint,p_floor real,p_levels jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  m public.transcript_members := public.pass_holder(p_pass);
  t public.transcripts;
  g public.transcript_progress;
  now_f bigint; last_f bigint; seen bigint; target bigint; at_f bigint; mine real; lvl real;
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

  select level into mine from public.transcript_voices where transcript_id=t.id and speaker=m.player_id and phone=m.player_id and weight+guessed>0;
  for part in select value from jsonb_array_elements(p_levels) loop
    for j in 0..jsonb_array_length(part->'v')-1 loop
      at_f := (part->>'f')::bigint+j; lvl := greatest(-96,least(0,(part->'v'->>j)::real));
      if at_f>last_f or at_f<public.speech_frame(t.started_at) then continue; end if;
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
  return jsonb_build_object('now',floor(extract(epoch from now()+(clock_timestamp()-now())/2)*1000),'status',t.status,
    'decided',g.decided,'end',last_f,
    -- This phone's line seems to be over. The reports of the other phones will tell,
    -- so it asks again as soon as they are in instead of a second later.
    'wait',case when exists(select from public.transcript_spans where transcript_id=t.id and phone=m.player_id and state='open'
      and (to_f<g.decided or not exists(select from public.transcript_levels where transcript_id=t.id and phone=m.player_id
        and frame>=p_upto-1 and level>p_floor+6))) then 250 end,
    'spans',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'from',from_f,'to',to_f,
        'head',case when public.others_spoke(t.id,s.id,s.speaker,from_f-1) then 0 else 1 end,
        'tail',case when public.others_spoke(t.id,s.id,s.speaker,to_f+1) then 0 else 1 end) order by from_f),'[]')
      from (select * from public.transcript_spans where transcript_id=t.id and phone=m.player_id and state='ready'
        order by from_f limit 40) s));
end $$;

-- Finds names in a text: words with a capital letter that do not start a sentence.
create or replace function public.names_in(p_text text) returns setof text
language sql immutable set search_path='' as $$
  select (regexp_matches(p_text,'(?<=[[:lower:]0-9,;:] )[[:upper:]][[:alpha:]][[:alpha:]''’-]+(?: [[:upper:]][[:alpha:]][[:alpha:]''’-]+){0,2}','g'))[1]
$$;

-- The names the group writes most in its chapters. That takes a second when there
-- are hundreds, so every recording looks once.
create or replace function public.chapter_names(p_session uuid) returns text[]
language sql stable set search_path='' as $$
  select coalesce(array_agg(w order by often desc,w),'{}') from (
    select w,count(*) often from public.story_pages,public.names_in(content) w
      where session_id=p_session and deleted_at is null and length(w)<=60 group by w order by 2 desc,1 limit 40) found
$$;

-- Names as hints for the speech service: the characters and players first, then
-- those in lines that someone has corrected, then those from the chapters.
create or replace function public.speech_names(p_session uuid,p_chapters text[]) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(w order by rank,place,w),'[]') from (
    select w,min(rank) rank,min(place) place from (
      select 1 rank,0::bigint place,btrim(c.name) w from public.characters c where c.session_id=p_session
      union all select 1,0,btrim(f.handle) from public.session_members x join public.profiles f on f.id=x.player_id
        where x.session_id=p_session
      union all select 2,row_number() over (order by at desc),names from (
        select l.at,l.text from public.transcript_lines l join public.transcripts t on t.id=l.transcript_id
          where t.session_id=p_session and l.edited order by l.at desc limit 200) corrected,public.names_in(corrected.text) names
      union all select 3,place,names from unnest(p_chapters) with ordinality u(names,place)
    ) found where length(w) between 2 and 60 group by w order by 2,3,1 limit 40) names
$$;

create or replace function public.speech_accept(p_pass text,p_span uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  m public.transcript_members := public.pass_holder(p_pass);
  s public.transcript_spans;
  t public.transcripts;
  g public.transcript_progress;
  secs integer;
  chapters text[];
  look boolean := false;
begin
  -- Before the locks below, so that the other phones do not have to wait.
  select names into chapters from public.transcript_progress where transcript_id=m.transcript_id;
  if chapters is null then
    chapters := public.chapter_names((select session_id from public.transcripts where id=m.transcript_id));
  end if;
  select * into t from public.transcripts where id=m.transcript_id for update;
  update public.transcript_progress set names=chapters where transcript_id=t.id and names is null;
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
  -- Time to look back? The longer the same people have talked, the longer until the
  -- next time. The function does it while the speech service writes.
  select * into g from public.transcript_progress where transcript_id=t.id;
  if g.spoken>=g.look_at and (select count(*) from public.transcript_members where transcript_id=t.id and state='on')>1 then
    update public.transcript_progress set asked=asked+1,look_at=spoken+greatest(6,least(900,(spoken-fresh)/2)) where transcript_id=t.id;
    look := true;
  end if;
  return jsonb_build_object('state','go','seconds',secs,'names',public.speech_names(t.session_id,chapters))
    ||case when look then jsonb_build_object('look',t.id) else '{}' end;
end $$;

revoke all on function public.line_pause(bigint,bigint),public.line_answered(uuid,uuid,uuid,bigint,bigint),
  public.others_spoke(uuid,uuid,uuid,bigint),public.close_spans(uuid,bigint),public.decide_speech(uuid,bigint,bigint),
  public.drop_levels(uuid,bigint,bigint),public.learn_voice(uuid,uuid,uuid[],real[],real[],real,bigint),public.voice_numbers(text),public.look_soon(uuid),
  public.names_in(text),public.chapter_names(uuid),public.speech_names(uuid,text[]),
  public.speech_heard(uuid),public.speech_learned(uuid,bigint,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.speech_heard(uuid),public.speech_learned(uuid,bigint,jsonb,jsonb,jsonb) to service_role;
revoke all on function public.my_voice() from public,anon;
grant execute on function public.my_voice() to authenticated;
notify pgrst, 'reload schema';
commit;
