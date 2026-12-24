-- Requires 018. Lets Mummy: The Resurrection characters receive DM rewards, join the shared
-- loot window and trade items. Replaces functions only: no table or character changes.
-- Mage characters are treated as before. Safe to re-run.
begin;
do $$ begin
  if to_regprocedure('public.deliver_reward(uuid)') is null then raise exception 'Run database update 018 first.'; end if;
end $$;

-- The editions that can be rewarded. The DM app also asks for this list.
create or replace function public.reward_editions() returns text[]
language sql immutable set search_path='' as $$
  select array['mage-ascension-2e','mummy-the-resurrection']
$$;
create or replace function public.trade_editions() returns text[]
language sql immutable set search_path='' as $$
  select public.reward_editions()||'mage-ascension-unconfirmed'::text
$$;

-- ── Offers between players, from 014 ──────────────────────────────────────
create or replace function public.inventory_peers(p_char text)
returns table(peer uuid, campaign text, character_name text, player_handle text)
language sql stable security definer set search_path = '' as $$
  select b.id,g.name,b.name,p.handle from public.characters a
  join public.characters b on a.session_id=b.session_id and a.player_id<>b.player_id
  join public.game_sessions g on g.id=a.session_id
  join public.profiles p on p.id=b.player_id
  join public.session_members ma on ma.session_id=a.session_id and ma.player_id=a.player_id
  join public.session_members mb on mb.session_id=b.session_id and mb.player_id=b.player_id
  where a.player_id=auth.uid() and a.source_char_id=p_char and b.source_char_id is not null
    and a.edition_id=any(public.trade_editions()) and b.edition_id=any(public.trade_editions())
    and a.schema_version=1 and b.schema_version=1
  order by g.name,b.name
$$;

create or replace function public.resolve_inventory(p_id uuid,p_action text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  o public.inventory_offers; a public.player_characters; b public.player_characters;
  state text; incoming jsonb; dest integer; remaining integer; amount integer; line text;
begin
  select * into o from public.inventory_offers where id=p_id for update;
  if not found or auth.uid() is null or p_action is null or
    not ((auth.uid()=o.recipient and p_action in ('accept','decline')) or (auth.uid()=o.sender and p_action='cancel'))
    then raise exception 'This offer is not available to you.'; end if;
  if o.status<>'pending' then return o.status; end if;
  state:=case p_action when 'cancel' then 'cancelled' when 'decline' then 'declined' else 'stale' end;
  if p_action='accept' then
    -- Always lock in player order, including when two players trade in opposite directions.
    perform 1 from public.session_members where session_id=o.session_id and player_id in (o.sender,o.recipient)
      order by player_id for share;
    perform 1 from public.player_characters where (player_id,char_id) in ((o.sender,o.from_char),(o.recipient,o.to_char))
      order by player_id for update;
    perform 1 from public.characters where session_id=o.session_id and player_id in (o.sender,o.recipient)
      order by player_id for update;
    select * into a from public.player_characters where player_id=o.sender and char_id=o.from_char and deleted_at is null;
    select * into b from public.player_characters where player_id=o.recipient and char_id=o.to_char and deleted_at is null;
    if (select count(*) from public.session_members where session_id=o.session_id and player_id in (o.sender,o.recipient))=2
      and (select count(*) from public.characters c where c.session_id=o.session_id
           and (c.player_id,c.source_char_id) in ((o.sender,o.from_char),(o.recipient,o.to_char))
           and c.edition_id=case when c.player_id=o.sender then a.edition_id else b.edition_id end and c.schema_version=1
           and case when c.player_id=o.sender then c.sheet->o.bag=a.sheet->o.bag
                    else c.sheet->'equipmentOwned'=b.sheet->'equipmentOwned' end)=2
      and a.edition_id=any(public.trade_editions()) and b.edition_id=any(public.trade_editions())
      and a.schema_version=1 and b.schema_version=1
      and jsonb_typeof(a.sheet->o.bag)='array' and a.sheet->o.bag->o.slot=to_jsonb(o.original)
      and jsonb_typeof(b.sheet->'equipmentOwned')='array' then
      remaining:=o.available-o.quantity;
      line:=case when remaining=0 then '' when remaining=1 then o.item else remaining||' × '||o.item end;
      a.sheet:=jsonb_set(a.sheet,array[o.bag,o.slot::text],to_jsonb(line));
      incoming:=b.sheet->'equipmentOwned';
      amount:=o.quantity;
      select pos-1, o.quantity + case when val=o.item then 1 else split_part(val,' ',1)::integer end
        into dest,amount from jsonb_array_elements_text(incoming) with ordinality as t(val,pos)
        where val=o.item or (val ~ '^[1-9][0-9]{0,5} × .' and regexp_replace(val,'^[0-9]+ × ','')=o.item)
        order by pos limit 1;
      if dest is null or amount>999999 then
        amount:=o.quantity;
        select pos-1 into dest from jsonb_array_elements(incoming) with ordinality as t(val,pos)
          where val='""'::jsonb order by pos limit 1;
        dest:=coalesce(dest,jsonb_array_length(incoming));
      end if;
      line:=case when amount=1 then o.item else amount||' × '||o.item end;
      b.sheet:=jsonb_set(b.sheet,array['equipmentOwned',dest::text],to_jsonb(line));
      update public.player_characters v set
        sheet=(case when v.player_id=o.sender then a.sheet else b.sheet end)||jsonb_build_object('inventoryRevision',o.id),
        client_updated_at=greatest(clock_timestamp(),v.client_updated_at+interval '1 millisecond')
        where (v.player_id,v.char_id) in ((o.sender,o.from_char),(o.recipient,o.to_char));
      -- Only update the linked inventory column, never publish unrelated private edits.
      update public.characters c set sheet=jsonb_set(c.sheet,array[case when c.player_id=o.sender then o.bag else 'equipmentOwned' end],
        case when c.player_id=o.sender then a.sheet->o.bag else b.sheet->'equipmentOwned' end)
        ||jsonb_build_object('inventoryRevision',o.id)
        where c.session_id=o.session_id and (c.player_id,c.source_char_id) in ((o.sender,o.from_char),(o.recipient,o.to_char));
      state:='accepted';
    end if;
  end if;
  update public.inventory_offers set status=state,resolved_at=clock_timestamp() where id=o.id;
  return state;
end $$;

-- ── DM rewards and the loot window, from 018 ──────────────────────────────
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
    where x.session_id=p_session and x.edition_id=any(public.reward_editions()) and x.schema_version=1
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
  listed boolean;
begin
  select * into r from public.dm_rewards where id=p_id for update;
  perform 1 from public.session_members where session_id=r.session_id and player_id=r.recipient for share;
  if not found then return 'stale'; end if;
  select * into v from public.player_characters where player_id=r.recipient and char_id=r.source_id
    and deleted_at is null and edition_id=any(public.reward_editions()) and schema_version=1 for update;
  select * into c from public.characters where session_id=r.session_id and id=r.character_id
    and player_id=r.recipient and source_char_id=r.source_id and edition_id=v.edition_id
    and schema_version=1 for update;
  if c.id is null or v.player_id is null then return 'stale'; end if;
  listed := r.kind='talisman' and v.edition_id='mage-ascension-2e';
  if listed then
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
    -- Only the 2nd Edition sheet has talisman rows. Elsewhere one is a line of equipment.
    line := to_jsonb(case when r.kind='talisman' then r.item||' ('||concat_ws(', ','Talisman',
        'Level '||nullif(btrim(r.details->>'Level'),''),'Arete '||nullif(btrim(r.details->>'Arete'),''),
        'Quintessence '||nullif(btrim(r.details->>'Quintessence'),''),
        nullif(btrim(regexp_replace(r.details->>'Appearance','[[:space:]]+',' ','g')),''))||')'
      when r.quantity=1 then r.item else r.quantity||' × '||r.item end);
  end if;
  if jsonb_typeof(held) is distinct from 'array' or held is distinct from shared
    then raise exception 'Sync % and try again',label; end if;
  select ord-1 into pos from jsonb_array_elements(held) with ordinality t(val,ord)
    where case when listed then jsonb_typeof(val)='object'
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

create or replace function public.loot_player_valid(p_offer uuid,p_player uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.loot_players p join public.loot_offers o on o.id=p.offer_id
    join public.session_members m on m.session_id=o.session_id and m.player_id=p.player_id
    join public.characters x on x.id=p.character_id and x.session_id=o.session_id and x.player_id=p.player_id
      and x.source_char_id=p.source_id and x.edition_id=any(public.reward_editions()) and x.schema_version=1
    join public.player_characters v on v.player_id=p.player_id and v.char_id=p.source_id
      and v.deleted_at is null and v.edition_id=x.edition_id and v.schema_version=1
    where p.offer_id=p_offer and p.player_id=p_player)
$$;

-- ── Who may call what ─────────────────────────────────────────────────────
revoke all on function public.award_rewards(uuid,uuid,jsonb,text,integer,text,text,jsonb),
  public.deliver_reward(uuid),public.loot_player_valid(uuid,uuid),public.trade_editions() from public,anon,authenticated;
revoke all on function public.inventory_peers(text),public.resolve_inventory(uuid,text),public.reward_editions() from public,anon;
grant execute on function public.inventory_peers(text),public.resolve_inventory(uuid,text),public.reward_editions() to authenticated;
notify pgrst, 'reload schema';
commit;
