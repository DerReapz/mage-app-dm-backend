-- Requires 017. Adds the DM's reward library and the shared loot window.
-- Only adds to what exists, so apps from 2.2.3 keep working. Safe to re-run.
begin;

-- ── Tables ────────────────────────────────────────────────────────────────
create table if not exists public.reward_library (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  kind text not null, item text not null default '', quantity integer not null default 1,
  note text not null default '', details jsonb not null default '{}',
  starred boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  -- The same limits as sending, so a saved reward can always be sent.
  constraint reward_library_valid check (
    kind in ('item','talisman','xp') and quantity between 1 and 999999
    and length(note)<=500 and note=btrim(note) and length(item)<=160 and item=btrim(item)
    and item !~ '[[:cntrl:]]|^[0-9]+ × ' and jsonb_typeof(details)='object' and length(details::text)<=2000
    and case kind when 'xp' then item='' and note<>'' else item<>'' end
    and (kind<>'talisman' or quantity=1))
);
create index if not exists reward_library_session on public.reward_library(session_id,created_at);
alter table public.reward_library enable row level security;
revoke all on public.reward_library from public,anon,authenticated;
grant select,insert,update,delete on public.reward_library to authenticated;
drop policy if exists reward_library_dm on public.reward_library;
create policy reward_library_dm on public.reward_library for all to authenticated
  using (public.is_session_dm(session_id)) with check (public.is_session_dm(session_id));

-- When each player last had the app open on screen.
create table if not exists public.player_presence (
  player_id uuid primary key references public.profiles on delete cascade,
  seen_at timestamptz not null
);

create table if not exists public.loot_offers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  request_id uuid not null,
  status text not null default 'open' check(status in ('open','delivered','withdrawn')),
  allocation integer not null default 0,  -- goes up whenever the split changes
  revision integer not null default 0,    -- goes up on any change, for live updates
  created_at timestamptz not null default clock_timestamp(), closed_at timestamptz,
  unique(session_id,request_id)
);
create unique index if not exists loot_one_open on public.loot_offers(session_id) where status='open';
create table if not exists public.loot_players (
  offer_id uuid not null references public.loot_offers on delete cascade,
  player_id uuid not null references public.profiles on delete cascade,
  character_id uuid not null, source_id text not null, character_name text not null,
  answer boolean,  -- true confirms the current split, false disagrees with it
  primary key(offer_id,player_id)
);
create index if not exists loot_players_player on public.loot_players(player_id);
create table if not exists public.loot_items (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.loot_offers on delete cascade,
  position integer not null, library_id uuid not null,
  kind text not null, item text not null, quantity integer not null, note text not null,
  details jsonb not null, starred boolean not null,
  holder uuid references public.profiles on delete set null
);
create index if not exists loot_items_offer on public.loot_items(offer_id,position);
alter table public.player_presence enable row level security;
alter table public.loot_offers enable row level security;
alter table public.loot_players enable row level security;
alter table public.loot_items enable row level security;
revoke all on public.player_presence,public.loot_offers,public.loot_players,public.loot_items
  from public,anon,authenticated;

create or replace function public.in_loot(p_offer uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.loot_players where offer_id=p_offer and player_id=auth.uid())
$$;
-- Readable only so that live updates reach the DM and the chosen players.
grant select on public.loot_offers to authenticated;
drop policy if exists loot_offers_read on public.loot_offers;
create policy loot_offers_read on public.loot_offers for select to authenticated
  using (public.is_session_dm(session_id) or public.in_loot(id));
do $$ begin
  alter publication supabase_realtime add table public.loot_offers;
exception when duplicate_object then null;
end $$;

alter table public.dm_rewards add column if not exists details jsonb not null default '{}',
  add column if not exists offer_id uuid;
alter table public.dm_rewards drop constraint if exists dm_rewards_kind_check;
alter table public.dm_rewards add constraint dm_rewards_kind_check check(kind in ('xp','item','talisman'));

-- ── Sending to each player ────────────────────────────────────────────────
-- The body of send_rewards from 017, plus talismans.
create or replace function public.award_rewards(p_session uuid,p_request uuid,p_targets jsonb,
  p_kind text,p_quantity integer,p_item text,p_note text,p_details jsonb)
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
    or p_kind is null or p_kind not in ('xp','item','talisman') or p_quantity is null or p_quantity not between 1 and 999999
    or length(p_note)>500 or length(p_item)>160 or p_item ~ '[[:cntrl:]]|^[0-9]+ × '
    or (p_kind='xp' and (p_item<>'' or p_note='')) or (p_kind<>'xp' and p_item='')
    then raise exception 'Check recipients, reward and amount'; end if;
  select jsonb_object_agg(character_id::text,source_id),count(*) into previous,n
    from public.dm_rewards where session_id=p_session and request_id=p_request;
  if n>0 then
    if previous<>p_targets or exists(select from public.dm_rewards where session_id=p_session
      and request_id=p_request and (kind,quantity,item,note,details)<>(p_kind,p_quantity,p_item,p_note,p_details))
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
      campaign,kind,quantity,item,note,details,status,resolved_at)
      values(p_session,p_request,c.player_id,c.id,c.source_char_id,c.name,campaign_name,p_kind,p_quantity,
        p_item,p_note,p_details,case when p_kind='xp' then 'awarded' else 'pending' end,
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

create or replace function public.send_rewards(p_session uuid,p_request uuid,p_targets jsonb,
  p_kind text,p_quantity integer,p_item text,p_note text)
returns integer language plpgsql security definer set search_path='' as $$
begin
  if p_kind='talisman' then raise exception 'Check recipients, reward and amount'; end if;
  return public.award_rewards(p_session,p_request,p_targets,p_kind,p_quantity,p_item,p_note,'{}');
end $$;

-- Every chosen player gets a copy of every chosen reward. Returns how many rewards were sent.
create or replace function public.send_library(p_session uuid,p_request uuid,p_items uuid[],p_targets jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  pick uuid;
  l public.reward_library;
  one uuid;
begin
  perform 1 from public.game_sessions where id=p_session and dm_id=auth.uid() for update;
  if not found then raise exception 'Only the chronicle DM can award rewards'; end if;
  if p_request is null or coalesce(cardinality(p_items),0) not between 1 and 50
    or (select count(distinct i) from unnest(p_items) i)<>cardinality(p_items)
    then raise exception 'Choose between 1 and 50 rewards'; end if;
  foreach pick in array p_items loop
    -- Each reward has its own request ID, so repeating a delivery finds what was already sent.
    one := md5(p_request::text||pick::text)::uuid;
    if exists(select from public.dm_rewards where session_id=p_session and request_id=one) then continue; end if;
    select * into l from public.reward_library where id=pick and session_id=p_session for update;
    if not found then raise exception 'A chosen reward is no longer in the library'; end if;
    perform public.award_rewards(p_session,one,p_targets,l.kind,l.quantity,l.item,l.note,l.details);
    delete from public.reward_library where id=pick and not starred;
  end loop;
  return cardinality(p_items);
end $$;

-- ── Putting a reward on a sheet ───────────────────────────────────────────
-- The acceptance step of respond_reward from 017, plus talismans. Internal.
create or replace function public.deliver_reward(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  r public.dm_rewards;
  v public.player_characters;
  c public.characters;
  bag text;
  label text;
  held jsonb;
  shared jsonb;
  pos integer;
  line jsonb;
begin
  select * into r from public.dm_rewards where id=p_id for update;
  perform 1 from public.session_members where session_id=r.session_id and player_id=r.recipient for share;
  if not found then return 'stale'; end if;
  select * into v from public.player_characters where player_id=r.recipient and char_id=r.source_id
    and deleted_at is null and edition_id='mage-ascension-2e' and schema_version=1 for update;
  select * into c from public.characters where session_id=r.session_id and id=r.character_id
    and player_id=r.recipient and source_char_id=r.source_id and edition_id='mage-ascension-2e'
    and schema_version=1 for update;
  if c.id is null or v.player_id is null then return 'stale'; end if;
  if r.kind='talisman' then
    bag := 'inventoryTalismans';
    label := 'Talismans';
    -- Sheets have no list until the first talisman is added.
    held := coalesce(v.sheet->bag,'[]');
    shared := coalesce(c.sheet->bag,'[]');
    line := jsonb_build_object('Name',r.item,'Level',coalesce(r.details->>'Level',''),
      'Arete',coalesce(r.details->>'Arete',''),'Quintessence',coalesce(r.details->>'Quintessence',''),
      'Appearance',coalesce(r.details->>'Appearance',''));
  else
    bag := 'equipmentOwned';
    label := 'Equipment (Owned)';
    held := v.sheet->bag;
    shared := c.sheet->bag;
    line := to_jsonb(case when r.quantity=1 then r.item else r.quantity||' × '||r.item end);
  end if;
  if jsonb_typeof(held) is distinct from 'array' or held is distinct from shared
    then raise exception 'Sync % and try again',label; end if;
  select ord-1 into pos from jsonb_array_elements(held) with ordinality t(val,ord)
    where case when r.kind='talisman' then jsonb_typeof(val)='object'
        and not exists(select from jsonb_each_text(val) e where btrim(e.value)<>'')
      else val='""' end
    order by ord limit 1;
  held := jsonb_set(held,array[coalesce(pos,jsonb_array_length(held))::text],line);
  update public.player_characters set sheet=sheet||jsonb_build_object(bag,held,'inventoryRevision',r.id),
    client_updated_at=greatest(clock_timestamp(),client_updated_at+interval '1 millisecond')
    where player_id=r.recipient and char_id=r.source_id;
  update public.characters set sheet=sheet||jsonb_build_object(bag,held,'inventoryRevision',r.id)
    where id=c.id;
  return 'accepted';
end $$;

create or replace function public.respond_reward(p_id uuid,p_action text)
returns text language plpgsql security definer set search_path='' as $$
declare
  r public.dm_rewards;
  state text;
begin
  select * into r from public.dm_rewards where id=p_id and recipient=auth.uid() for update;
  if not found or p_action is null or (r.kind='xp' and p_action<>'seen')
    or (r.kind<>'xp' and p_action not in ('accept','decline') and not (p_action='seen' and r.status='accepted'))
    then raise exception 'Invalid reward response'; end if;
  if r.seen_at is not null then return r.status; end if;
  -- An accepted reward nobody has seen is a receipt from the shared window.
  -- It is already on the sheet, whatever button an older app offers.
  state := case when r.status='accepted' then 'accepted' when r.kind='xp' then 'awarded'
    when p_action='decline' then 'declined' else public.deliver_reward(r.id) end;
  update public.dm_rewards set status=state,seen_at=now(),resolved_at=coalesce(resolved_at,now()) where id=r.id;
  return state;
end $$;

-- ── Shared loot window ────────────────────────────────────────────────────
-- Lock order everywhere below: chronicle, offer, then memberships, vaults and
-- shared characters by player, as in transfers.
create or replace function public.player_active(p_player uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.player_presence where player_id=p_player
    and seen_at>clock_timestamp()-interval '5 minutes')
$$;

create or replace function public.touch_presence() returns void
language sql security definer set search_path='' as $$
  insert into public.player_presence(player_id,seen_at)
    select id,clock_timestamp() from public.profiles where id=auth.uid()
  on conflict(player_id) do update set seen_at=excluded.seen_at
$$;

create or replace function public.loot_player_valid(p_offer uuid,p_player uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.loot_players p join public.loot_offers o on o.id=p.offer_id
    join public.session_members m on m.session_id=o.session_id and m.player_id=p.player_id
    join public.characters x on x.id=p.character_id and x.session_id=o.session_id and x.player_id=p.player_id
      and x.source_char_id=p.source_id and x.edition_id='mage-ascension-2e' and x.schema_version=1
    join public.player_characters v on v.player_id=p.player_id and v.char_id=p.source_id
      and v.deleted_at is null and v.edition_id='mage-ascension-2e' and v.schema_version=1
    where p.offer_id=p_offer and p.player_id=p_player)
$$;

-- Everything has a holder, everyone here confirmed, and nobody disagrees.
create or replace function public.loot_agreed(p_offer uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select from public.loot_items where offer_id=p_offer and holder is null)
    and not exists(select from public.loot_players where offer_id=p_offer and (answer=false
      or (answer is null and public.player_active(player_id))))
    and exists(select from public.loot_players where offer_id=p_offer and answer and public.player_active(player_id))
$$;

create or replace function public.close_loot(p_offer uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  -- Starred rewards never left, and a removed one is not added twice.
  insert into public.reward_library(id,session_id,kind,item,quantity,note,details,starred)
    select i.library_id,o.session_id,i.kind,i.item,i.quantity,i.note,i.details,i.starred
    from public.loot_items i join public.loot_offers o on o.id=i.offer_id where i.offer_id=p_offer
    order by i.position on conflict(id) do nothing;
  update public.loot_offers set status='withdrawn',closed_at=clock_timestamp(),revision=revision+1 where id=p_offer;
end $$;

-- Drops players who left or changed character, then delivers once everyone agrees.
create or replace function public.settle_loot(p_offer uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  o public.loot_offers;
  gone uuid[];
  i record;
  reward uuid;
  campaign_name text;
  state text;
begin
  -- A cheap look first: this runs whenever anyone refreshes the window.
  if not exists(select from public.loot_offers where id=p_offer and status='open') or not (public.loot_agreed(p_offer)
    or exists(select from public.loot_players p where p.offer_id=p_offer and not public.loot_player_valid(p_offer,p.player_id)))
    then return; end if;
  select g.name into campaign_name from public.game_sessions g join public.loot_offers l on l.session_id=g.id
    where l.id=p_offer for key share of g;
  select * into o from public.loot_offers where id=p_offer and status='open' for update;
  if not found then return; end if;
  perform 1 from public.session_members m join public.loot_players p using(player_id)
    where p.offer_id=o.id and m.session_id=o.session_id order by m.player_id for share of m;
  perform 1 from public.player_characters v join public.loot_players p on p.player_id=v.player_id and p.source_id=v.char_id
    where p.offer_id=o.id order by v.player_id for update of v;
  perform 1 from public.characters x join public.loot_players p on p.character_id=x.id
    where p.offer_id=o.id order by x.player_id for update of x;
  select array_agg(player_id) into gone from public.loot_players
    where offer_id=o.id and not public.loot_player_valid(o.id,player_id);
  if gone is not null then
    delete from public.loot_players where offer_id=o.id and player_id=any(gone);
    update public.loot_items set holder=null where offer_id=o.id and holder=any(gone);
    if not exists(select from public.loot_players where offer_id=o.id) then
      perform public.close_loot(o.id);
      return;
    end if;
    update public.loot_players set answer=null where offer_id=o.id;
    update public.loot_offers set allocation=allocation+1,revision=revision+1 where id=o.id;
    return;
  end if;
  if not public.loot_agreed(o.id) then return; end if;
  for i in select t.*,p.character_id,p.source_id,p.character_name from public.loot_items t
    join public.loot_players p on p.offer_id=t.offer_id and p.player_id=t.holder
    where t.offer_id=o.id order by t.position loop
    insert into public.dm_rewards(session_id,request_id,recipient,character_id,source_id,character_name,
      campaign,kind,quantity,item,note,details,status,offer_id)
      values(o.session_id,i.id,i.holder,i.character_id,i.source_id,i.character_name,
        campaign_name,i.kind,i.quantity,i.item,i.note,i.details,'pending',o.id) returning id into reward;
    begin
      state := public.deliver_reward(reward);
      if state='accepted' then
        update public.dm_rewards set status=state,resolved_at=now() where id=reward;
      end if;
    exception when raise_exception then
      -- This player's copies differ. The reward waits in their inbox instead.
      null;
    end;
  end loop;
  update public.loot_offers set status='delivered',closed_at=clock_timestamp(),revision=revision+1 where id=o.id;
end $$;

create or replace function public.loot_view(p_offer uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',o.id,'session_id',o.session_id,'campaign',g.name,'status',o.status,
    'allocation',o.allocation,'revision',o.revision,
    'players',(select coalesce(jsonb_agg(jsonb_build_object('id',p.player_id,'name',p.character_name,
        'handle',f.handle,'active',public.player_active(p.player_id),'answer',p.answer) order by p.player_id),'[]')
      from public.loot_players p join public.profiles f on f.id=p.player_id where p.offer_id=o.id),
    'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'item',i.item,'quantity',i.quantity,
        'note',i.note,'details',i.details,'holder',i.holder) order by i.position),'[]')
      from public.loot_items i where i.offer_id=o.id))
  from public.loot_offers o join public.game_sessions g on g.id=o.session_id where o.id=p_offer
$$;

create or replace function public.open_loot(p_session uuid,p_request uuid,p_items uuid[],p_targets jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  o uuid;
  n integer;
begin
  perform 1 from public.game_sessions where id=p_session and dm_id=auth.uid() for update;
  if not found then raise exception 'Only the chronicle DM can award rewards'; end if;
  select id into o from public.loot_offers where session_id=p_session and request_id=p_request;
  if found then return o; end if;
  if p_request is null or jsonb_typeof(p_targets) is distinct from 'object' or p_targets='{}'
    or coalesce(cardinality(p_items),0) not between 1 and 50
    or (select count(distinct i) from unnest(p_items) i)<>cardinality(p_items)
    then raise exception 'Choose the players and between 1 and 50 rewards'; end if;
  if exists(select from public.loot_offers where session_id=p_session and status='open')
    then raise exception 'Finish or withdraw the open offer first'; end if;
  perform 1 from public.reward_library where session_id=p_session and id=any(p_items) order by id for update;
  get diagnostics n = row_count;
  if n<>cardinality(p_items) then raise exception 'A chosen reward is no longer in the library'; end if;
  if exists(select from public.reward_library where id=any(p_items) and kind='xp')
    then raise exception 'XP can only be sent to each player'; end if;
  insert into public.loot_offers(session_id,request_id) values(p_session,p_request) returning id into o;
  insert into public.loot_players(offer_id,player_id,character_id,source_id,character_name)
    select o,x.player_id,x.id,x.source_char_id,x.name from public.characters x
    where x.session_id=p_session and p_targets->(x.id::text)=to_jsonb(x.source_char_id);
  if (select count(*) from public.loot_players p where p.offer_id=o and public.loot_player_valid(o,p.player_id))
    <>(select count(*) from jsonb_object_keys(p_targets))
    then raise exception 'Roster changed. Check the selected characters and try again.'; end if;
  insert into public.loot_items(offer_id,position,library_id,kind,item,quantity,note,details,starred)
    select o,k.ord,l.id,l.kind,l.item,l.quantity,l.note,l.details,l.starred
    from unnest(p_items) with ordinality k(id,ord) join public.reward_library l on l.id=k.id;
  delete from public.reward_library where id=any(p_items) and not starred;
  return o;
end $$;

-- Locks an open offer for its DM (p_dm) or one of its players.
create or replace function public.lock_loot(p_offer uuid,p_dm boolean) returns public.loot_offers
language plpgsql security definer set search_path='' as $$
declare
  o public.loot_offers;
begin
  if p_dm then
    perform 1 from public.game_sessions g join public.loot_offers l on l.session_id=g.id
      where l.id=p_offer and g.dm_id=auth.uid() for key share of g;
    if not found then raise exception 'Only the chronicle DM can change this offer'; end if;
  else
    perform 1 from public.game_sessions g join public.loot_offers l on l.session_id=g.id
      where l.id=p_offer and public.in_loot(l.id) for key share of g;
    if not found then raise exception 'This offer is not available to you'; end if;
  end if;
  select * into o from public.loot_offers where id=p_offer for update;
  return o;
end $$;

create or replace function public.withdraw_loot(p_offer uuid) returns text
language plpgsql security definer set search_path='' as $$
declare
  o public.loot_offers := public.lock_loot(p_offer,true);
begin
  if o.status<>'open' then return o.status; end if;
  perform public.close_loot(o.id);
  return 'withdrawn';
end $$;

create or replace function public.remove_loot(p_item uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  o public.loot_offers := public.lock_loot((select offer_id from public.loot_items where id=p_item),true);
begin
  if o.status<>'open' then raise exception 'This offer is closed'; end if;
  if (select count(*) from public.loot_items where offer_id=o.id)<=1 then
    perform public.close_loot(o.id);
    return;
  end if;
  insert into public.reward_library(id,session_id,kind,item,quantity,note,details,starred)
    select library_id,o.session_id,kind,item,quantity,note,details,starred from public.loot_items where id=p_item
    on conflict(id) do nothing;
  delete from public.loot_items where id=p_item;
  update public.loot_players set answer=null where offer_id=o.id;
  update public.loot_offers set allocation=allocation+1,revision=revision+1 where id=o.id;
end $$;

-- p_holder is who should have the item, or null to put it back.
create or replace function public.claim_loot(p_item uuid,p_holder uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  o public.loot_offers;
  now_with uuid;
begin
  perform public.touch_presence();
  o := public.lock_loot((select offer_id from public.loot_items where id=p_item),false);
  if o.status<>'open' then raise exception 'This offer is closed'; end if;
  select holder into now_with from public.loot_items where id=p_item;
  if not found then raise exception 'This item was withdrawn'; end if;
  if now_with is not distinct from p_holder then return; end if;
  if now_with is not null and now_with<>auth.uid() and public.player_active(now_with)
    then raise exception '% already has this item',(select character_name from public.loot_players
      where offer_id=o.id and player_id=now_with); end if;
  if p_holder is not null then
    if not exists(select from public.loot_players where offer_id=o.id and player_id=p_holder)
      then raise exception 'That player is not part of this offer'; end if;
    if p_holder<>auth.uid() and public.player_active(p_holder)
      then raise exception 'Players who are here choose for themselves'; end if;
  end if;
  update public.loot_items set holder=p_holder where id=p_item;
  update public.loot_players set answer=null where offer_id=o.id;
  update public.loot_offers set allocation=allocation+1,revision=revision+1 where id=o.id;
end $$;

-- p_allocation is the split the player was looking at.
create or replace function public.answer_loot(p_offer uuid,p_allocation integer,p_agree boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  o public.loot_offers;
begin
  perform public.touch_presence();
  o := public.lock_loot(p_offer,false);
  if o.status<>'open' then raise exception 'This offer is closed'; end if;
  if p_agree is null or o.allocation is distinct from p_allocation
    then raise exception 'The split changed. Check it and answer again.'; end if;
  if p_agree and exists(select from public.loot_items where offer_id=o.id and holder is null)
    then raise exception 'Every item needs a player first'; end if;
  if not p_agree then update public.loot_players set answer=null where offer_id=o.id and answer; end if;
  update public.loot_players set answer=p_agree where offer_id=o.id and player_id=auth.uid();
  update public.loot_offers set revision=revision+1 where id=o.id;
  perform public.settle_loot(o.id);
end $$;

-- The caller's open offers, and any that closed in the last 10 minutes.
create or replace function public.my_loot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  o uuid;
begin
  for o in select l.id from public.loot_offers l join public.loot_players p on p.offer_id=l.id
    where p.player_id=auth.uid() and l.status='open' order by l.id loop
    perform public.settle_loot(o);
  end loop;
  return (select coalesce(jsonb_agg(public.loot_view(l.id) order by l.created_at),'[]')
    from public.loot_offers l join public.loot_players p on p.offer_id=l.id
    where p.player_id=auth.uid() and (l.status='open' or l.closed_at>clock_timestamp()-interval '10 minutes'));
end $$;

-- Who is here, and the open offer or the last one to close.
create or replace function public.dm_loot(p_session uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  o uuid;
begin
  if not public.is_session_dm(p_session) then raise exception 'Only the chronicle DM can see this'; end if;
  select id into o from public.loot_offers where session_id=p_session and status='open';
  if found then perform public.settle_loot(o);
  else select id into o from public.loot_offers where session_id=p_session order by closed_at desc limit 1; end if;
  return jsonb_build_object('offer',public.loot_view(o),
    'active',(select coalesce(jsonb_agg(player_id),'[]') from public.session_members
      where session_id=p_session and public.player_active(player_id)));
end $$;

-- ── Who may call what ─────────────────────────────────────────────────────
revoke all on function public.award_rewards(uuid,uuid,jsonb,text,integer,text,text,jsonb),
  public.deliver_reward(uuid),public.player_active(uuid),public.loot_player_valid(uuid,uuid),
  public.loot_agreed(uuid),public.close_loot(uuid),public.settle_loot(uuid),public.loot_view(uuid),
  public.lock_loot(uuid,boolean) from public,anon,authenticated;
revoke all on function public.send_rewards(uuid,uuid,jsonb,text,integer,text,text),public.respond_reward(uuid,text),
  public.send_library(uuid,uuid,uuid[],jsonb),public.open_loot(uuid,uuid,uuid[],jsonb),
  public.withdraw_loot(uuid),public.remove_loot(uuid),public.claim_loot(uuid,uuid),
  public.answer_loot(uuid,integer,boolean),public.touch_presence(),public.my_loot(),public.dm_loot(uuid),
  public.in_loot(uuid) from public,anon;
grant execute on function public.send_rewards(uuid,uuid,jsonb,text,integer,text,text),public.respond_reward(uuid,text),
  public.send_library(uuid,uuid,uuid[],jsonb),public.open_loot(uuid,uuid,uuid[],jsonb),
  public.withdraw_loot(uuid),public.remove_loot(uuid),public.claim_loot(uuid,uuid),
  public.answer_loot(uuid,integer,boolean),public.touch_presence(),public.my_loot(),public.dm_loot(uuid),
  public.in_loot(uuid) to authenticated;
-- Let the API see the new functions straight away.
notify pgrst, 'reload schema';
commit;
