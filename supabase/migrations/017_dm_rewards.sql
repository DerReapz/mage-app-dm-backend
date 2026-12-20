-- Requires 016. Only linked Second Edition v1 sheets have the XP ledger.
begin;
create table if not exists public.dm_rewards (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  request_id uuid not null,
  recipient uuid not null references public.profiles on delete cascade,
  character_id uuid not null, source_id text not null, character_name text not null,
  campaign text not null, kind text not null check(kind in ('xp','item')),
  quantity integer not null check(quantity between 1 and 999999),
  item text not null, note text not null,
  status text not null check(status in ('awarded','pending','accepted','declined','stale')),
  created_at timestamptz not null default now(), resolved_at timestamptz, seen_at timestamptz,
  unique(session_id,request_id,recipient)
);
create index if not exists rewards_inbox on public.dm_rewards(recipient,created_at) where seen_at is null;
create index if not exists rewards_history on public.dm_rewards(session_id,created_at);
alter table public.dm_rewards enable row level security;
revoke all on public.dm_rewards from public,anon,authenticated;
grant select on public.dm_rewards to authenticated;
drop policy if exists read_rewards on public.dm_rewards;
create policy read_rewards on public.dm_rewards for select to authenticated
  using (recipient=auth.uid() or public.is_session_dm(session_id));

-- p_targets maps shared row UUIDs to the exact selected source IDs.
create or replace function public.send_rewards(p_session uuid,p_request uuid,p_targets jsonb,
  p_kind text,p_quantity integer,p_item text,p_note text)
returns integer language plpgsql security definer set search_path='' as $$
declare
  campaign_name text;
  c public.characters;
  v public.player_characters;
  r public.dm_rewards;
  n integer := 0;
  previous jsonb;
  entry jsonb;
  ledger jsonb;
begin
  select name into campaign_name from public.game_sessions
    where id=p_session and dm_id=auth.uid() for update;
  if not found then raise exception 'Only the chronicle DM can award rewards'; end if;
  p_note := btrim(coalesce(p_note,''));
  p_item := btrim(coalesce(p_item,''));
  if p_request is null or jsonb_typeof(p_targets) is distinct from 'object' or p_targets='{}'
    or p_kind is null or p_kind not in ('xp','item') or p_quantity is null or p_quantity not between 1 and 999999
    or length(p_note)>500 or length(p_item)>160 or p_item ~ '[[:cntrl:]]|^[0-9]+ × '
    or (p_kind='xp' and (p_item<>'' or p_note='')) or (p_kind='item' and p_item='')
    then raise exception 'Check recipients, reward and amount'; end if;
  select jsonb_object_agg(character_id::text,source_id),count(*) into previous,n
    from public.dm_rewards where session_id=p_session and request_id=p_request;
  if n>0 then
    if previous<>p_targets or exists(select from public.dm_rewards where session_id=p_session
      and request_id=p_request and (kind,quantity,item,note)<>(p_kind,p_quantity,p_item,p_note))
      then raise exception 'Request ID already used'; end if;
    return n;
  end if;
  -- Same lock order as inventory transfers. Recheck links after locking.
  perform 1 from public.session_members m join public.characters x using(session_id,player_id)
    where m.session_id=p_session and p_targets ? x.id::text order by m.player_id for share of m;
  perform 1 from public.player_characters a join public.characters x
    on a.player_id=x.player_id and a.char_id=x.source_char_id
    where x.session_id=p_session and p_targets ? x.id::text order by a.player_id for update of a;
  for c in select x.* from public.characters x join public.session_members m using(session_id,player_id)
    where x.session_id=p_session and x.edition_id='mage-ascension-2e' and x.schema_version=1
      and p_targets->(x.id::text)=to_jsonb(x.source_char_id)
    order by x.player_id for update of x loop
    select * into v from public.player_characters where player_id=c.player_id and char_id=c.source_char_id
      and deleted_at is null and edition_id=c.edition_id and schema_version=1 for update;
    if not found then raise exception 'Sync the selected characters before awarding'; end if;
    insert into public.dm_rewards(session_id,request_id,recipient,character_id,source_id,character_name,
      campaign,kind,quantity,item,note,status,resolved_at)
      values(p_session,p_request,c.player_id,c.id,c.source_char_id,c.name,campaign_name,p_kind,p_quantity,
        p_item,p_note,case when p_kind='xp' then 'awarded' else 'pending' end,
        case when p_kind='xp' then now() end) returning * into r;
    if p_kind='xp' then
      ledger := coalesce(v.sheet->'xpLog','[]');
      if jsonb_typeof(ledger)<>'array' or ledger<>coalesce(c.sheet->'xpLog','[]')
        then raise exception 'Sync XP history before awarding'; end if;
      if (select coalesce(sum((e->>'change')::numeric),0) from jsonb_array_elements(ledger) e)
        +p_quantity > 9007199254740991 then raise exception 'XP balance too large'; end if;
      entry := jsonb_build_object('change',p_quantity,'description','DM award','note',p_note,
        'date',r.created_at,'rewardId',r.id);
      update public.player_characters set sheet=jsonb_set(sheet,'{xpLog}',ledger||entry),
        client_updated_at=greatest(clock_timestamp(),client_updated_at+interval '1 millisecond')
        where player_id=c.player_id and char_id=c.source_char_id;
      update public.characters set sheet=jsonb_set(sheet,'{xpLog}',ledger||entry) where id=c.id;
    elsif jsonb_typeof(v.sheet->'equipmentOwned') is distinct from 'array' then
      raise exception 'Check the selected inventories';
    end if;
    n := n+1;
  end loop;
  if n<>(select count(*) from jsonb_object_keys(p_targets)) then
    raise exception 'Roster changed. Check the selected characters and try again.';
  end if;
  return n;
end $$;

create or replace function public.respond_reward(p_id uuid,p_action text)
returns text language plpgsql security definer set search_path='' as $$
declare
  r public.dm_rewards;
  v public.player_characters;
  c public.characters;
  owned jsonb;
  pos integer;
  line text;
  state text;
begin
  select * into r from public.dm_rewards where id=p_id and recipient=auth.uid() for update;
  if not found or p_action is null or (r.kind='xp' and p_action<>'seen')
    or (r.kind='item' and p_action not in ('accept','decline')) then raise exception 'Invalid reward response'; end if;
  if r.seen_at is not null then return r.status; end if;
  state := case when r.kind='xp' then 'awarded' when p_action='decline' then 'declined' else 'stale' end;
  if p_action='accept' then
    perform 1 from public.session_members where session_id=r.session_id and player_id=r.recipient for share;
    if found then
      select * into v from public.player_characters where player_id=r.recipient and char_id=r.source_id
        and deleted_at is null and edition_id='mage-ascension-2e' and schema_version=1 for update;
      select * into c from public.characters where session_id=r.session_id and id=r.character_id
        and player_id=r.recipient and source_char_id=r.source_id and edition_id='mage-ascension-2e'
        and schema_version=1 for update;
      if c.id is not null and v.player_id is not null then
        owned := v.sheet->'equipmentOwned';
        if jsonb_typeof(owned) is distinct from 'array' or owned is distinct from c.sheet->'equipmentOwned'
          then raise exception 'Sync Equipment (Owned) and try again'; end if;
        select ord-1 into pos from jsonb_array_elements_text(owned) with ordinality t(val,ord)
          where val='' order by ord limit 1;
        line := case when r.quantity=1 then r.item else r.quantity||' × '||r.item end;
        owned := jsonb_set(owned,array[coalesce(pos,jsonb_array_length(owned))::text],to_jsonb(line));
        update public.player_characters set sheet=sheet||jsonb_build_object('equipmentOwned',owned,'inventoryRevision',r.id),
          client_updated_at=greatest(clock_timestamp(),client_updated_at+interval '1 millisecond')
          where player_id=r.recipient and char_id=r.source_id;
        update public.characters set sheet=sheet||jsonb_build_object('equipmentOwned',owned,'inventoryRevision',r.id)
          where id=c.id;
        state := 'accepted';
      end if;
    end if;
  end if;
  update public.dm_rewards set status=state,seen_at=now(),resolved_at=coalesce(resolved_at,now()) where id=r.id;
  return state;
end $$;
revoke all on function public.send_rewards(uuid,uuid,jsonb,text,integer,text,text),public.respond_reward(uuid,text) from public,anon;
grant execute on function public.send_rewards(uuid,uuid,jsonb,text,integer,text,text),public.respond_reward(uuid,text) to authenticated;
commit;
