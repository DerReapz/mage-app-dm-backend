-- Requires 003, 008 and 021. A DM can upload rulebooks for the players of their chronicles. The files
-- are private: only that DM and the members of their chronicles can download them. Only DMs
-- on the owner's list from 021 may upload, because the files use the owner's storage.
-- Changes nothing that exists, and older apps keep working without it. Safe to re-run.
-- See supabase/RULEBOOKS.md.
begin;
do $$ begin
  if to_regclass('public.recording_dms') is null then raise exception 'Run database update 021 first.'; end if;
end $$;

-- One book for one edition. Its file is stored in `parts` pieces, named <dm>/<id>/0 and up.
-- Players see a book once every piece has arrived (`ready`).
create table if not exists public.rulebooks (
  id uuid primary key default gen_random_uuid(),
  dm_id uuid not null default auth.uid() references auth.users on delete cascade,
  edition_id text not null check (edition_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(edition_id)<=80),
  name text not null check (length(btrim(name)) between 1 and 200),
  bytes bigint not null check (bytes between 1 and 524288000),
  parts integer not null check (parts between 1 and 100),
  ready boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists rulebooks_dm on public.rulebooks(dm_id,edition_id);
alter table public.rulebooks enable row level security;
revoke all on public.rulebooks from public,anon,authenticated;
grant select,delete on public.rulebooks to authenticated;
grant insert(edition_id,name,bytes,parts) on public.rulebooks to authenticated;

-- Is the caller in a chronicle of this DM?
create or replace function public.plays_with(p_dm uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.game_sessions s join public.session_members m on m.session_id=s.id
    where s.dm_id=p_dm and m.player_id=auth.uid())
$$;
-- May the caller upload books? The DM app asks before it offers to.
create or replace function public.may_share_rulebooks() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.recording_dms r where r.dm_id=auth.uid())
$$;
drop policy if exists rulebooks_read on public.rulebooks;
drop policy if exists rulebooks_add on public.rulebooks;
drop policy if exists rulebooks_remove on public.rulebooks;
create policy rulebooks_read on public.rulebooks for select to authenticated
  using (dm_id=auth.uid() or (ready and public.plays_with(dm_id)));
create policy rulebooks_add on public.rulebooks for insert to authenticated
  with check (dm_id=auth.uid() and not ready and public.may_share_rulebooks());
create policy rulebooks_remove on public.rulebooks for delete to authenticated using (dm_id=auth.uid());

insert into storage.buckets(id,name,public,file_size_limit) values('rulebooks','rulebooks',false,10485760)
  on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit;

-- The table's own rules decide which books the caller sees here. A finished book cannot be
-- changed, only removed or replaced by a new one.
drop policy if exists "rulebooks read" on storage.objects;
drop policy if exists "rulebooks insert" on storage.objects;
drop policy if exists "rulebooks delete" on storage.objects;
create policy "rulebooks read" on storage.objects for select to authenticated
  using (bucket_id='rulebooks' and (split_part(name,'/',1)=auth.uid()::text or
    exists(select from public.rulebooks b where b.ready and objects.name like b.dm_id||'/'||b.id||'/%')));
create policy "rulebooks insert" on storage.objects for insert to authenticated
  with check (bucket_id='rulebooks' and exists(select from public.rulebooks b, generate_series(0,b.parts-1) n
    where b.dm_id=auth.uid() and not b.ready and objects.name=b.dm_id||'/'||b.id||'/'||n));
create policy "rulebooks delete" on storage.objects for delete to authenticated
  using (bucket_id='rulebooks' and split_part(name,'/',1)=auth.uid()::text);

-- Shows a book to the players, once all of it is there.
create or replace function public.publish_rulebook(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  b public.rulebooks;
begin
  select * into b from public.rulebooks r where r.id=p_id and r.dm_id=auth.uid() for update;
  if not found then raise exception 'This book is not yours, or was removed'; end if;
  if (select count(*) from storage.objects o where o.bucket_id='rulebooks' and o.name like b.dm_id||'/'||b.id||'/%')<>b.parts then
    raise exception 'The upload is not complete';
  end if;
  update public.rulebooks r set ready=true where r.id=p_id;
end $$;
revoke all on function public.plays_with(uuid),public.may_share_rulebooks(),public.publish_rulebook(uuid) from public,anon;
grant execute on function public.plays_with(uuid),public.may_share_rulebooks(),public.publish_rulebook(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;

-- These DMs can upload rulebooks now. To add one: select * from allow_recording('their email');
select * from public.allow_recording();
