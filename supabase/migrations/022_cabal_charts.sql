-- Requires 016. Lets a DM change the Cabal charts of the players in their chronicles,
-- and choose what players see on the chronicle's relationship map. Safe to re-run.
-- Existing characters are not touched, and older apps keep working without it.
begin;

-- The DM's changes wait here until the player's app takes them in and removes them.
-- Only the player's app writes the sheet, so neither side overwrites the other.
create table if not exists public.cabal_edits (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.game_sessions on delete cascade,
  character_id uuid not null references public.characters on delete cascade,
  player_id uuid not null references public.profiles on delete cascade,
  source_id text not null,
  patch jsonb not null check (jsonb_typeof(patch)='object' and length(patch::text)<200000),
  created_at timestamptz not null default now()
);
create index if not exists cabal_edits_player on public.cabal_edits(player_id,id);
create index if not exists cabal_edits_character on public.cabal_edits(character_id,id);
create index if not exists cabal_edits_session on public.cabal_edits(session_id,id);
alter table public.cabal_edits enable row level security;
revoke all on public.cabal_edits from public,anon,authenticated;
grant select,delete on public.cabal_edits to authenticated;
grant insert(session_id,character_id,player_id,source_id,patch) on public.cabal_edits to authenticated;
drop policy if exists cabal_edits_read on public.cabal_edits;
create policy cabal_edits_read on public.cabal_edits for select to authenticated
  using (player_id=auth.uid() or public.is_session_dm(session_id));
drop policy if exists cabal_edits_dm_add on public.cabal_edits;
create policy cabal_edits_dm_add on public.cabal_edits for insert to authenticated
  with check (public.is_session_dm(session_id) and exists(select from public.characters c
    where c.id=character_id and c.session_id=cabal_edits.session_id and c.player_id=cabal_edits.player_id
      and c.source_char_id=source_id));
drop policy if exists cabal_edits_player_done on public.cabal_edits;
create policy cabal_edits_player_done on public.cabal_edits for delete to authenticated
  using (player_id=auth.uid());

-- What the DM shows to players. Anything without a row here is hidden, new entries included.
-- item is the id of a member or connection in that character's chart, '' for the character,
-- or '>' and a member's id for the line from the character to someone in their chart.
create table if not exists public.map_shown (
  session_id uuid not null references public.game_sessions on delete cascade,
  character_id uuid not null references public.characters on delete cascade,
  source_id text not null,
  item text not null check (length(item)<=200),
  primary key (character_id,source_id,item)
);
create index if not exists map_shown_session on public.map_shown(session_id);
alter table public.map_shown enable row level security;
revoke all on public.map_shown from public,anon,authenticated;
grant select,insert,delete on public.map_shown to authenticated;
drop policy if exists map_shown_dm on public.map_shown;
create policy map_shown_dm on public.map_shown for all to authenticated
  using (public.is_session_dm(session_id))
  with check (public.is_session_dm(session_id) and exists(select from public.characters c
    where c.id=character_id and c.session_id=map_shown.session_id));

-- The map as players see it. Hidden people and connections never leave the database, and
-- ids are scrambled so that nobody can tell whose chart an entry comes from.
create or replace function public.relationship_map(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  result jsonb;
begin
  if not (public.is_session_member(p_session) or public.is_session_dm(p_session)) then
    raise exception 'You are not in this chronicle';
  end if;
  with owned as (
    select c.id,coalesce(c.source_char_id,'') source_id,c.name,c.sheet#>>'{identity,name}' own_name,
      case when jsonb_typeof(c.sheet#>'{page4,cabal,members}')='array' then c.sheet#>'{page4,cabal,members}' else '[]' end members,
      case when jsonb_typeof(c.sheet#>'{page4,cabal,links}')='array' then c.sheet#>'{page4,cabal,links}' else '[]' end links
    from public.characters c where c.session_id=p_session
  ), shown as (
    select o.id,s.item from owned o join public.map_shown s on s.character_id=o.id and s.source_id=o.source_id
  ), people as (
    select o.id owner,'' item,coalesce(nullif(btrim(o.own_name),''),o.name) name,true pc
      from owned o join shown s on s.id=o.id and s.item=''
    union all
    select o.id,m->>'id',m->>'name',false from owned o cross join lateral jsonb_array_elements(o.members) m
      join shown s on s.id=o.id and s.item=m->>'id' where m->>'id'<>'' and btrim(m->>'name')<>''
  ), lines as (
    select o.id owner,l->>'id' item,l->>'from' a,l->>'to' b,l->>'label' label
      from owned o cross join lateral jsonb_array_elements(o.links) l join shown s on s.id=o.id and s.item=l->>'id'
    union all
    select s.id,s.item,'',substr(s.item,2),'' from shown s where s.item like '>%'
  )
  select jsonb_build_object(
    'people',(select coalesce(jsonb_agg(jsonb_build_object('id',md5(owner||'/'||item),'name',name,'pc',pc) order by md5(owner||'/'||item)),'[]') from people),
    'links',(select coalesce(jsonb_agg(jsonb_build_object('id',md5(l.owner||'/-/'||l.item),'from',md5(l.owner||'/'||l.a),
      'to',md5(l.owner||'/'||l.b),'label',coalesce(l.label,'')) order by md5(l.owner||'/-/'||l.item)),'[]') from lines l
      where exists(select from people p where p.owner=l.owner and p.item=l.a)
        and exists(select from people p where p.owner=l.owner and p.item=l.b))
  ) into result;
  return result;
end $$;
revoke all on function public.relationship_map(uuid) from public,anon;
grant execute on function public.relationship_map(uuid) to authenticated;

do $$ begin
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='cabal_edits') then
    alter publication supabase_realtime add table public.cabal_edits;
  end if;
end $$;
commit;
