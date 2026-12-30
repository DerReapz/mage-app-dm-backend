-- Requires 022. Biographies and logs of interactions about the people on the Cabal charts.
-- What a player writes stays on their own sheet. The DM's own is kept here, and the DM
-- chooses which of all of it the players read. Safe to re-run. Nothing existing is
-- touched, and older apps keep working without it.
begin;

-- Only the DM reads this table. person is a name, because the relationship map joins
-- charts by name. There is one biography for each person, and any number of events.
create table if not exists public.dm_people_notes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  person text not null check (btrim(person)<>'' and length(person)<=200),
  kind text not null check (kind in ('bio','event')),
  content text not null check (length(content)<=8000),
  shown boolean not null default false, -- to the players
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dm_people_notes_session on public.dm_people_notes(session_id,id);
alter table public.dm_people_notes enable row level security;
revoke all on public.dm_people_notes from public,anon,authenticated;
grant select,delete on public.dm_people_notes to authenticated;
grant insert(id,session_id,person,kind,content,shown),update(person,content,shown) on public.dm_people_notes to authenticated;
drop policy if exists dm_people_notes_dm on public.dm_people_notes;
create policy dm_people_notes_dm on public.dm_people_notes for all to authenticated
  using (public.is_session_dm(session_id)) with check (public.is_session_dm(session_id));
drop trigger if exists dm_people_notes_touch on public.dm_people_notes;
create trigger dm_people_notes_touch before update on public.dm_people_notes
  for each row execute function public.touch_updated_at();

-- What others wrote, as far as the DM shows it, for the people whom this player has on a
-- chart or sees on the relationship map. The DM's choices about a player's own words are in
-- map_shown: '!bio:' and the name in small letters, or '!event:' and the id of the event.
-- Nothing else leaves the database.
create or replace function public.people_notes(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  result jsonb;
begin
  if not (public.is_session_member(p_session) or public.is_session_dm(p_session)) then
    raise exception 'You are not in this chronicle';
  end if;
  with sheets as (
    select c.id,c.player_id=auth.uid() mine,coalesce(c.source_char_id,'') source_id,
      coalesce(nullif(btrim(c.sheet#>>'{identity,name}'),''),c.name) name,
      case when jsonb_typeof(c.sheet#>'{page4,cabal,members}')='array' then c.sheet#>'{page4,cabal,members}' else '[]' end members,
      case when jsonb_typeof(c.sheet#>'{page4,cabal,notes}')='array' then c.sheet#>'{page4,cabal,notes}' else '[]' end notes
    from public.characters c where c.session_id=p_session
  ), known as (
    select lower(btrim(name)) person from sheets where mine
    union select lower(btrim(m->>'name')) from sheets cross join lateral jsonb_array_elements(members) m where mine
    union select lower(btrim(p->>'name')) from jsonb_array_elements(public.relationship_map(p_session)->'people') p
  ), theirs as (
    select s.id,s.source_id,s.name writer,n->>'name' person,n->>'bio' bio,
      case when jsonb_typeof(n->'log')='array' then n->'log' else '[]' end log
    from sheets s cross join lateral jsonb_array_elements(s.notes) n where not s.mine
  ), written as (
    select md5(id::text) id,person,kind,'' writer,content,
      to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') at from public.dm_people_notes where session_id=p_session and shown
    union all
    select md5(t.id||'/bio/'||t.person),t.person,'bio',t.writer,t.bio,'' from theirs t join public.map_shown s
      on s.character_id=t.id and s.source_id=t.source_id and s.item='!bio:'||lower(btrim(t.person))
    union all
    select md5(t.id||'/'||(e->>'id')),t.person,'event',t.writer,e->>'text',coalesce(e->>'at','') from theirs t
      cross join lateral jsonb_array_elements(t.log) e join public.map_shown s
      on s.character_id=t.id and s.source_id=t.source_id and s.item='!event:'||(e->>'id')
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'person',w.person,'kind',w.kind,'by',w.writer,
    'text',left(w.content,8000),'at',w.at) order by w.at,w.id),'[]') into result
    from written w where btrim(w.content)<>'' and lower(btrim(w.person)) in (select person from known);
  return result;
end $$;
revoke all on function public.people_notes(uuid) from public,anon;
grant execute on function public.people_notes(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
