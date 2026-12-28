-- Requires 016. Enemies on character sheets, and the fights they are in, for the Combat section
-- of the DM's command centre. Only the DM who made them can read them. Safe to re-run.
-- Nothing existing is touched, and older apps keep working without it.
begin;

-- Without a chronicle an enemy is in the DM's library, which all their chronicles share. With one
-- it is a copy in that chronicle's fight. `fight` holds its initiative, note and defeat. The app
-- makes the ids, so that it can add enemies without a connection. removed hides a row on every
-- device, and the app deletes such rows after a month.
create table if not exists public.dm_enemies (
  id uuid primary key default gen_random_uuid(),
  dm_id uuid not null references public.profiles on delete cascade,
  session_id uuid references public.game_sessions on delete cascade,
  edition_id text not null check (length(edition_id)<=100),
  sheet jsonb not null check (jsonb_typeof(sheet)='object' and length(sheet::text)<1000000),
  fight jsonb not null default '{}' check (jsonb_typeof(fight)='object' and length(fight::text)<20000),
  removed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dm_enemies_dm on public.dm_enemies(dm_id,id);
create index if not exists dm_enemies_session on public.dm_enemies(session_id);

-- The round, whose turn it is (an enemy's or a character's id) and the players' initiative.
create table if not exists public.dm_combats (
  id uuid primary key references public.game_sessions on delete cascade,
  dm_id uuid not null references public.profiles on delete cascade,
  round integer not null default 1 check (round>=1),
  turn text check (length(turn)<=200),
  initiative jsonb not null default '{}' check (jsonb_typeof(initiative)='object' and length(initiative::text)<20000),
  removed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dm_combats_dm on public.dm_combats(dm_id);

alter table public.dm_enemies enable row level security;
alter table public.dm_combats enable row level security;
revoke all on public.dm_enemies,public.dm_combats from public,anon,authenticated;
grant select,delete on public.dm_enemies,public.dm_combats to authenticated;
grant insert(id,dm_id,session_id,edition_id,sheet,fight,removed),
  update(id,dm_id,session_id,edition_id,sheet,fight,removed) on public.dm_enemies to authenticated;
grant insert(id,dm_id,round,turn,initiative,removed),
  update(id,dm_id,round,turn,initiative,removed) on public.dm_combats to authenticated;
drop policy if exists dm_enemies_own on public.dm_enemies;
create policy dm_enemies_own on public.dm_enemies for all to authenticated
  using (dm_id=auth.uid()) with check (dm_id=auth.uid() and (session_id is null or public.is_session_dm(session_id)));
drop policy if exists dm_combats_own on public.dm_combats;
create policy dm_combats_own on public.dm_combats for all to authenticated
  using (dm_id=auth.uid()) with check (dm_id=auth.uid() and public.is_session_dm(id));
drop trigger if exists dm_enemies_touch on public.dm_enemies;
create trigger dm_enemies_touch before update on public.dm_enemies
  for each row execute function public.touch_updated_at();
drop trigger if exists dm_combats_touch on public.dm_combats;
create trigger dm_combats_touch before update on public.dm_combats
  for each row execute function public.touch_updated_at();

-- So that a DM's phone and tablet show the same fight.
do $$ declare t text; begin
  foreach t in array array['dm_enemies','dm_combats'] loop
    if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I',t);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
