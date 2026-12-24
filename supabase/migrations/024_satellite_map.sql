-- Requires 009. Adds a satellite view to the Map tab that everyone in a chronicle can draw
-- on, each in their own color. Safe to re-run. Picture maps and their ink are not touched,
-- and older apps keep working and go on showing the picture map.
-- Afterwards set the Esri key once, in the SQL Editor: select set_map_key('...');
begin;

-- Where the satellite view opens for everyone: {"lat","lng","zoom"}. Empty while a picture is in use.
alter table public.battlemaps add column if not exists satellite jsonb;
alter table public.battlemaps drop constraint if exists battlemaps_satellite_check;
alter table public.battlemaps add constraint battlemaps_satellite_check check (satellite is null or case
  when jsonb_typeof(satellite->'lat')='number' and jsonb_typeof(satellite->'lng')='number' and jsonb_typeof(satellite->'zoom')='number'
  then (satellite->>'lat')::numeric between -90 and 90 and (satellite->>'lng')::numeric between -180 and 180
    and (satellite->>'zoom')::numeric between 0 and 24
  else false end);
-- A token's place on the satellite view, next to its place on the picture.
alter table public.battlemap_tokens add column if not exists lat double precision check (lat between -90 and 90);
alter table public.battlemap_tokens add column if not exists lng double precision check (lng between -180 and 180);

-- As in 009, and the lock now also covers the satellite view.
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
       or new.satellite      is distinct from old.satellite) then
    raise exception 'battlemap background is locked';
  end if;
  return new;
end $$;

-- Ink on the satellite view: points are [lat,lng], and zoom is how near the view was when it
-- was drawn. It has no color of its own, because the color belongs to the person.
create table if not exists public.satellite_strokes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  created_by uuid references public.profiles on delete set null,
  thickness real not null check (thickness between 1 and 40),
  zoom real not null check (zoom between 0 and 24),
  points jsonb not null check (jsonb_typeof(points)='array' and length(points::text)<200000),
  created_at timestamptz not null default now()
);
create index if not exists satellite_strokes_session on public.satellite_strokes(session_id,id);
alter table public.satellite_strokes enable row level security;
revoke all on public.satellite_strokes from public,anon,authenticated;
grant select,delete on public.satellite_strokes to authenticated;
grant insert(session_id,created_by,thickness,zoom,points) on public.satellite_strokes to authenticated;
drop policy if exists satellite_strokes_read on public.satellite_strokes;
create policy satellite_strokes_read on public.satellite_strokes for select to authenticated
  using (public.is_session_member(session_id) or public.is_session_dm(session_id));
-- The DM can put back a player's ink after erasing it, so theirs may carry another name.
drop policy if exists satellite_strokes_draw on public.satellite_strokes;
create policy satellite_strokes_draw on public.satellite_strokes for insert to authenticated
  with check (public.is_session_dm(session_id) or (public.is_session_member(session_id) and created_by=auth.uid()));
drop policy if exists satellite_strokes_erase on public.satellite_strokes;
create policy satellite_strokes_erase on public.satellite_strokes for delete to authenticated
  using (public.is_session_dm(session_id) or created_by=auth.uid());

-- Everyone's color in a chronicle, as a number the apps have a color for. The DM is 0.
create table if not exists public.satellite_colors (
  session_id uuid not null references public.game_sessions on delete cascade,
  player_id uuid not null references public.profiles on delete cascade,
  slot integer not null check (slot>=0),
  primary key (session_id,player_id),
  unique (session_id,slot)
);
alter table public.satellite_colors enable row level security;
revoke all on public.satellite_colors from public,anon,authenticated;

-- The owner's Esri key. It is kept here and not in the apps, whose code is public, and a new
-- key works without a new app version. Only people in a chronicle receive it.
create table if not exists public.map_key (
  one boolean primary key default true check (one),
  key text not null
);
alter table public.map_key enable row level security;
revoke all on public.map_key from public,anon,authenticated;

-- What the satellite view needs: the key, and who draws in which color. Gives newcomers the
-- first free color. Someone who left keeps theirs for as long as their ink is on the map.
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
    and not exists(select from public.satellite_strokes i where i.session_id=p_session and i.created_by=c.player_id);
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

-- For the owner, in the SQL Editor. Without a key it removes the one in use.
create or replace function public.set_map_key(p_key text default null)
returns text language plpgsql set search_path='' as $$
begin
  p_key := btrim(p_key);
  if p_key is null then delete from public.map_key where one; return 'The satellite view is off.'; end if;
  if length(p_key)<20 or p_key !~ '^[A-Za-z0-9_.-]+$' then raise exception 'That does not look like an Esri key. Copy the whole key, without spaces.'; end if;
  insert into public.map_key(key) values(p_key) on conflict (one) do update set key=excluded.key;
  return 'The key is saved. Open the Map tab again to use it.';
end $$;
revoke all on function public.set_map_key(text) from public,anon,authenticated;

do $$ begin
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='satellite_strokes') then
    alter publication supabase_realtime add table public.satellite_strokes;
  end if;
end $$;
commit;
