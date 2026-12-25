-- Requires 024 and 028. Lets a chronicle share a place on Google Maps or in Street View, and
-- draw on Google's map together. Safe to re-run. Its drawings are kept apart from those on
-- the satellite map, because Google does not allow its map to be linked to another one.
-- If 024 is ever run again, run this again after it.
begin;

-- Where everyone was last brought: {"lat","lng","zoom","at"}, and in Street View also
-- "pano", "heading" and "pitch".
alter table public.battlemaps add column if not exists google jsonb;
alter table public.battlemaps drop constraint if exists battlemaps_google_check;
alter table public.battlemaps add constraint battlemaps_google_check check (google is null or case
  when jsonb_typeof(google->'lat')='number' and jsonb_typeof(google->'lng')='number' and jsonb_typeof(google->'zoom')='number'
  then (google->>'lat')::numeric between -90 and 90 and (google->>'lng')::numeric between -180 and 180
    and (google->>'zoom')::numeric between 0 and 24 and length(google::text)<1000
  else false end);

-- As in 024, and the lock now also covers the shared place.
create or replace function public.battlemaps_enforce_bg_lock()
returns trigger language plpgsql security definer set search_path = public as $$
declare is_dm boolean;
begin
  is_dm := public.is_session_dm(old.session_id);
  if new.background_locked is distinct from old.background_locked and not is_dm then
    raise exception 'battlemap background lock is DM-only';
  end if;
  if old.background_locked
     and not is_dm
     and (new.background_url is distinct from old.background_url
       or new.width          is distinct from old.width
       or new.height         is distinct from old.height
       or new.satellite      is distinct from old.satellite
       or new.google         is distinct from old.google) then
    raise exception 'battlemap background is locked';
  end if;
  return new;
end $$;

-- Drawings and markers on Google's map. Points are [lat,lng], and a marker has only one.
create table if not exists public.google_strokes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  created_by uuid references public.profiles on delete set null,
  thickness real not null check (thickness between 1 and 40),
  zoom real not null check (zoom between 0 and 24),
  points jsonb not null check (jsonb_typeof(points)='array' and length(points::text)<200000),
  created_at timestamptz not null default now()
);
create index if not exists google_strokes_session on public.google_strokes(session_id,id);
alter table public.google_strokes enable row level security;
revoke all on public.google_strokes from public,anon,authenticated;
grant select,delete on public.google_strokes to authenticated;
grant insert(session_id,created_by,thickness,zoom,points) on public.google_strokes to authenticated;
drop policy if exists google_strokes_read on public.google_strokes;
create policy google_strokes_read on public.google_strokes for select to authenticated
  using (public.is_session_member(session_id) or public.is_session_dm(session_id));
drop policy if exists google_strokes_draw on public.google_strokes;
create policy google_strokes_draw on public.google_strokes for insert to authenticated
  with check (created_by=auth.uid() and (public.is_session_member(session_id) or public.is_session_dm(session_id)));
drop policy if exists google_strokes_erase on public.google_strokes;
create policy google_strokes_erase on public.google_strokes for delete to authenticated
  using (public.is_session_dm(session_id) or created_by=auth.uid());

-- As in 024: the Esri key and everyone's color. Someone who left now also keeps theirs for
-- as long as they have drawings on Google's map.
create or replace function public.satellite_map(p_session uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  dm uuid;
  newcomer uuid;
begin
  if not (public.is_session_member(p_session) or public.is_session_dm(p_session)) then
    raise exception 'You are not in this chronicle';
  end if;
  perform pg_advisory_xact_lock(hashtext('satellite_colors'),hashtext(p_session::text));
  select s.dm_id into dm from public.game_sessions s where s.id=p_session;
  delete from public.satellite_colors c where c.session_id=p_session and c.player_id<>dm
    and not exists(select from public.session_members m where m.session_id=p_session and m.player_id=c.player_id)
    and not exists(select from public.satellite_strokes i where i.session_id=p_session and i.created_by=c.player_id)
    and not exists(select from public.google_strokes i where i.session_id=p_session and i.created_by=c.player_id);
  insert into public.satellite_colors values(p_session,dm,0) on conflict do nothing;
  for newcomer in select m.player_id from public.session_members m where m.session_id=p_session
    and not exists(select from public.satellite_colors c where c.session_id=p_session and c.player_id=m.player_id) order by m.player_id
  loop
    insert into public.satellite_colors select p_session,newcomer,min(n) from generate_series(1,
      (select count(*)::int+1 from public.satellite_colors c where c.session_id=p_session)) n
      where not exists(select from public.satellite_colors c where c.session_id=p_session and c.slot=n);
  end loop;
  return jsonb_build_object('key',(select k.key from public.map_key k),
    'people',(select jsonb_agg(jsonb_build_object('id',c.player_id,'slot',c.slot,'name',p.handle,'dm',c.player_id=dm) order by c.slot)
      from public.satellite_colors c join public.profiles p on p.id=c.player_id where c.session_id=p_session));
end $$;
revoke all on function public.satellite_map(uuid) from public,anon;
grant execute on function public.satellite_map(uuid) to authenticated;

do $$ begin
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='google_strokes') then
    alter publication supabase_realtime add table public.google_strokes;
  end if;
end $$;
commit;
