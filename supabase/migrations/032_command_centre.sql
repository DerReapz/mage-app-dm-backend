-- Requires 016. For the DM's command centre: changes to health and other tracks of the
-- players in their chronicles, and notes that only the DM can read. Safe to re-run.
-- Existing characters are not touched, and older apps keep working without it.
begin;

-- The DM's changes wait here until the player's app takes them in and removes them, as
-- with cabal_edits. Only the player's app writes the sheet, so neither overwrites the other.
create table if not exists public.sheet_edits (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.game_sessions on delete cascade,
  character_id uuid not null references public.characters on delete cascade,
  player_id uuid not null references public.profiles on delete cascade,
  source_id text not null,
  patch jsonb not null check (jsonb_typeof(patch)='object' and length(patch::text)<2000),
  created_at timestamptz not null default now()
);
create index if not exists sheet_edits_player on public.sheet_edits(player_id,id);
create index if not exists sheet_edits_character on public.sheet_edits(character_id,id);
create index if not exists sheet_edits_session on public.sheet_edits(session_id,id);
alter table public.sheet_edits enable row level security;
revoke all on public.sheet_edits from public,anon,authenticated;
grant select,delete on public.sheet_edits to authenticated;
grant insert(session_id,character_id,player_id,source_id,patch) on public.sheet_edits to authenticated;
drop policy if exists sheet_edits_read on public.sheet_edits;
create policy sheet_edits_read on public.sheet_edits for select to authenticated
  using (player_id=auth.uid() or public.is_session_dm(session_id));
drop policy if exists sheet_edits_dm_add on public.sheet_edits;
create policy sheet_edits_dm_add on public.sheet_edits for insert to authenticated
  with check (public.is_session_dm(session_id) and exists(select from public.characters c
    where c.id=character_id and c.session_id=sheet_edits.session_id and c.player_id=sheet_edits.player_id
      and c.source_char_id=source_id));
drop policy if exists sheet_edits_player_done on public.sheet_edits;
create policy sheet_edits_player_done on public.sheet_edits for delete to authenticated
  using (player_id=auth.uid());

-- subject is '' for the chronicle, or the character's own id, so the notes stay when a
-- player leaves and comes back. revision stops one device from overwriting another.
create table if not exists public.dm_notes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  subject text not null check (length(subject)<=200),
  content text not null check (length(content)<=100000),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id,subject)
);
alter table public.dm_notes enable row level security;
revoke all on public.dm_notes from public,anon,authenticated;
grant select on public.dm_notes to authenticated;
grant insert(session_id,subject,content),update(content,revision) on public.dm_notes to authenticated;
drop policy if exists dm_notes_dm on public.dm_notes;
create policy dm_notes_dm on public.dm_notes for all to authenticated
  using (public.is_session_dm(session_id)) with check (public.is_session_dm(session_id));
drop trigger if exists dm_notes_touch on public.dm_notes;
create trigger dm_notes_touch before update on public.dm_notes
  for each row execute function public.touch_updated_at();

do $$ begin
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='sheet_edits') then
    alter publication supabase_realtime add table public.sheet_edits;
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
