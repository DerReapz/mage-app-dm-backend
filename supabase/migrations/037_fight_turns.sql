-- Requires 036. Shows the players of a chronicle whose turn it is in a fight. Safe to re-run.
-- The DM's app writes the names in turn order here and nothing else, so that the health and
-- stats of enemies, in dm_enemies, stay readable by the DM only. Older apps keep working without it.
begin;

-- line is [{"id","name","player"}] in the order they act, where player is the account of a player's
-- character and missing for an enemy. turn is the id of whoever acts, or null outside a fight.
create table if not exists public.fight_turns (
  id uuid primary key references public.game_sessions on delete cascade,
  dm_id uuid not null references public.profiles on delete cascade,
  round integer not null default 1 check (round>=1),
  turn text check (length(turn)<=200),
  line jsonb not null default '[]' check (jsonb_typeof(line)='array' and length(line::text)<50000),
  removed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fight_turns_dm on public.fight_turns(dm_id);

alter table public.fight_turns enable row level security;
revoke all on public.fight_turns from public,anon,authenticated;
grant select,delete on public.fight_turns to authenticated;
grant insert(id,dm_id,round,turn,line,removed),
  update(id,dm_id,round,turn,line,removed) on public.fight_turns to authenticated;
drop policy if exists fight_turns_own on public.fight_turns;
create policy fight_turns_own on public.fight_turns for all to authenticated
  using (dm_id=auth.uid()) with check (dm_id=auth.uid() and public.is_session_dm(id));
drop policy if exists fight_turns_players on public.fight_turns;
create policy fight_turns_players on public.fight_turns for select to authenticated
  using (public.is_session_member(id));
drop trigger if exists fight_turns_touch on public.fight_turns;
create trigger fight_turns_touch before update on public.fight_turns
  for each row execute function public.touch_updated_at();

do $$ begin
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='fight_turns') then
    alter publication supabase_realtime add table public.fight_turns;
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
