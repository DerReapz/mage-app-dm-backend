-- Apply after 012. No rewrite of existing characters or inventory rows.
begin;
create table if not exists public.inventory_offers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions on delete cascade,
  campaign text not null,
  sender uuid not null references public.profiles on delete cascade,
  recipient uuid not null references public.profiles on delete cascade,
  from_char text not null, to_char text not null,
  from_name text not null, to_name text not null,
  bag text not null check (bag in ('gearCarried','equipmentOwned')),
  slot integer not null check (slot >= 0),
  original text not null, item text not null,
  quantity integer not null check (quantity between 1 and 999999),
  available integer not null check (available >= quantity),
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled','stale')),
  created_at timestamptz not null default now(), resolved_at timestamptz,
  check (sender <> recipient)
);
create unique index if not exists one_pending_per_slot on public.inventory_offers(sender,from_char,bag,slot) where status='pending';
create index if not exists inventory_inbox on public.inventory_offers(recipient,status,created_at);
alter table public.inventory_offers enable row level security;
revoke all on public.inventory_offers from anon, authenticated, public;
grant select on public.inventory_offers to authenticated;
drop policy if exists read_transfers on public.inventory_offers;
create policy read_transfers on public.inventory_offers for select to authenticated
  using (auth.uid() in (sender, recipient) or public.is_session_dm(session_id));

-- Never let an older, whole-sheet backup silently undo an accepted transfer.
create or replace function public.guard_inventory_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.sheet ? 'inventoryRevision'
     and old.sheet->'inventoryRevision' is distinct from new.sheet->'inventoryRevision'
     and current_user in ('authenticated','anon') then
    raise exception 'Inventory changed. Review the cloud copy before saving.';
  end if;
  return new;
end $$;
drop trigger if exists inventory_revision_guard on public.player_characters;
create trigger inventory_revision_guard before update of sheet on public.player_characters
  for each row execute function public.guard_inventory_revision();

-- Only disclose campaign names and the public names/row IDs of eligible peers.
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
    and a.edition_id='mage-ascension-unconfirmed' and b.edition_id=a.edition_id
    and a.schema_version=1 and b.schema_version=1
  order by g.name,b.name
$$;

create or replace function public.offer_inventory(p_char text,p_peer uuid,p_bag text,p_slot integer,p_expected text,p_quantity integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  a public.characters; b public.characters; raw text; label text; n integer:=1; result uuid;
begin
  if p_bag is null or p_bag not in ('gearCarried','equipmentOwned') or p_slot is null or p_slot<0
     or p_quantity is null or p_quantity<1 or not exists(select from public.inventory_peers(p_char) where peer=p_peer)
  then raise exception 'Choose a linked character in the same campaign.'; end if;
  select * into strict b from public.characters where id=p_peer;
  select * into strict a from public.characters where player_id=auth.uid() and session_id=b.session_id and source_char_id=p_char;
  select v.sheet->p_bag->>p_slot into raw from public.player_characters v
    where v.player_id=a.player_id and v.char_id=p_char and v.deleted_at is null
      and jsonb_typeof(v.sheet->p_bag)='array' and jsonb_typeof(v.sheet->p_bag->p_slot)='string'
    for update;
  if raw is null or raw is distinct from p_expected or raw !~ '[^[:space:]]' or length(raw)>1024
     or a.sheet->p_bag->>p_slot is distinct from raw then
    raise exception 'Item changed or still syncing. Check your backup and campaign link.';
  end if;
  label:=raw;
  if raw ~ '^[1-9][0-9]{0,5} × .' then
    n:=split_part(raw,' ',1)::integer;
    label:=regexp_replace(raw,'^[0-9]+ × ','');
  end if;
  if p_quantity>n or label !~ '[^[:space:]]' or label ~ '^[1-9][0-9]{0,5} × ' then
    raise exception 'Check the item name and quantity.';
  end if;
  insert into public.inventory_offers(session_id,campaign,sender,recipient,from_char,to_char,from_name,to_name,bag,slot,original,item,quantity,available)
    values(a.session_id,(select name from public.game_sessions where id=a.session_id),a.player_id,b.player_id,p_char,b.source_char_id,
           a.name,b.name,p_bag,p_slot,raw,label,p_quantity,n) returning id into result;
  return result;
exception when unique_violation then raise exception 'An offer for this row is already pending.';
end $$;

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
           and c.edition_id='mage-ascension-unconfirmed' and c.schema_version=1
           and case when c.player_id=o.sender then c.sheet->o.bag=a.sheet->o.bag
                    else c.sheet->'equipmentOwned'=b.sheet->'equipmentOwned' end)=2
      and a.edition_id='mage-ascension-unconfirmed' and b.edition_id=a.edition_id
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
revoke all on function public.inventory_peers(text), public.offer_inventory(text,uuid,text,integer,text,integer), public.resolve_inventory(uuid,text) from public,anon;
grant execute on function public.inventory_peers(text), public.offer_inventory(text,uuid,text,integer,text,integer), public.resolve_inventory(uuid,text) to authenticated;
commit;
