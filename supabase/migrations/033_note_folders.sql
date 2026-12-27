-- Requires 032. Titles, folders and order of the DM's notes. The text of a note stays in
-- dm_notes, under the same subject. Safe to re-run. No existing note is touched, and older
-- apps keep working without it.
begin;

-- kind says what a row was made as. parent is the subject of the folder it is in, or null.
-- It is not a foreign key: two devices can send their changes in any order, and the app
-- shows a row whose folder is missing at the top level. Nothing is ever deleted for good.
create table if not exists public.dm_note_tree (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  subject text not null check (length(subject)<=200),
  kind text not null check (kind in ('note','folder')),
  title text not null default '' check (length(title)<=200),
  parent text check (length(parent)<=200 and parent<>subject),
  position double precision not null default 0,
  removed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id,subject)
);
alter table public.dm_note_tree enable row level security;
revoke all on public.dm_note_tree from public,anon,authenticated;
grant select on public.dm_note_tree to authenticated;
grant insert(session_id,subject,kind,title,parent,position,removed),
  update(session_id,subject,kind,title,parent,position,removed) on public.dm_note_tree to authenticated;
drop policy if exists dm_note_tree_dm on public.dm_note_tree;
create policy dm_note_tree_dm on public.dm_note_tree for all to authenticated
  using (public.is_session_dm(session_id)) with check (public.is_session_dm(session_id));
drop trigger if exists dm_note_tree_touch on public.dm_note_tree;
create trigger dm_note_tree_touch before update on public.dm_note_tree
  for each row execute function public.touch_updated_at();

notify pgrst, 'reload schema';
commit;
