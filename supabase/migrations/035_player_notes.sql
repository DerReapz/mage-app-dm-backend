-- Requires 016. The players' notebooks: notes and folders that only the player can read, and
-- single notes that they share with the DM of a chronicle they are in. Safe to re-run.
-- Nothing existing is touched, and older apps keep working without it.
begin;

-- The same as dm_notes and dm_note_tree (032 and 033), except that they belong to a player.
-- subject is '' for the general notes, or a character's own id for the page about them.
create table if not exists public.player_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  subject text not null check (length(subject)<=200),
  content text not null check (length(content)<=100000),
  revision integer not null default 1,
  shared_with uuid references public.game_sessions on delete set null, -- its DM can read this note
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id,subject),
  constraint folders_are_not_shared check (shared_with is null or subject not like 'folder:%')
);
create index if not exists player_notes_shared on public.player_notes(shared_with);
create table if not exists public.player_note_tree (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  subject text not null check (length(subject)<=200),
  kind text not null check (kind in ('note','folder')),
  title text not null default '' check (length(title)<=200),
  parent text check (length(parent)<=200 and parent<>subject),
  position double precision not null default 0,
  removed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id,subject)
);
alter table public.player_notes enable row level security;
alter table public.player_note_tree enable row level security;
revoke all on public.player_notes,public.player_note_tree from public,anon,authenticated;
grant select on public.player_notes,public.player_note_tree to authenticated;
grant insert(user_id,subject,content),update(content,revision) on public.player_notes to authenticated;
grant insert(user_id,subject,kind,title,parent,position,removed),
  update(user_id,subject,kind,title,parent,position,removed) on public.player_note_tree to authenticated;
drop policy if exists player_notes_own on public.player_notes;
create policy player_notes_own on public.player_notes for all to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid());
drop policy if exists player_note_tree_own on public.player_note_tree;
create policy player_note_tree_own on public.player_note_tree for all to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid());
-- Only for the text, because the DM sees when a note was last written.
drop trigger if exists player_notes_touch on public.player_notes;
create trigger player_notes_touch before update of content on public.player_notes
  for each row execute function public.touch_updated_at();
drop trigger if exists player_note_tree_touch on public.player_note_tree;
create trigger player_note_tree_touch before update on public.player_note_tree
  for each row execute function public.touch_updated_at();

-- The only way to share a note, with one chronicle at a time, or with none (null).
create or replace function public.share_note(p_subject text,p_session uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_session is not null and not public.is_session_member(p_session) then raise exception 'You are not in this chronicle.'; end if;
  insert into public.player_notes(user_id,subject,content,shared_with) values(auth.uid(),p_subject,'',p_session)
  on conflict(user_id,subject) do update set shared_with=excluded.shared_with;
end $$;

-- The only way for a DM to read one. Other people get no rows. The page about a character has that
-- character's name, unless the player gave it another title.
create or replace function public.shared_notes(p_session uuid,p_player uuid)
returns table(subject text,title text,content text,updated_at timestamptz)
language sql stable security definer set search_path='' as $$
  select n.subject,coalesce(nullif(btrim(t.title),''),c.name,''),n.content,n.updated_at from public.player_notes n
  join public.session_members m on m.session_id=n.shared_with and m.player_id=n.user_id
  left join public.player_note_tree t on t.user_id=n.user_id and t.subject=n.subject
  left join public.player_characters c on c.player_id=n.user_id and c.char_id=n.subject
  where n.shared_with=p_session and n.user_id=p_player and public.is_session_dm(p_session) and t.removed is not true
  order by n.updated_at desc,n.subject $$;

-- Sharing ends for good when the player leaves the chronicle, and when the note is deleted.
create or replace function public.end_sharing_with_chronicle() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.player_notes set shared_with=null where user_id=old.player_id and shared_with=old.session_id;
  return null;
end $$;
drop trigger if exists members_end_sharing on public.session_members;
create trigger members_end_sharing after delete on public.session_members
  for each row execute function public.end_sharing_with_chronicle();
create or replace function public.end_sharing_of_note() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.player_notes set shared_with=null where user_id=new.user_id and subject=new.subject and shared_with is not null;
  return null;
end $$;
drop trigger if exists player_note_tree_end_sharing on public.player_note_tree;
create trigger player_note_tree_end_sharing after insert or update on public.player_note_tree
  for each row when (new.removed) execute function public.end_sharing_of_note();

revoke all on function public.end_sharing_with_chronicle(),public.end_sharing_of_note() from public,anon,authenticated;
revoke all on function public.share_note(text,uuid),public.shared_notes(uuid,uuid) from public,anon;
grant execute on function public.share_note(text,uuid),public.shared_notes(uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
