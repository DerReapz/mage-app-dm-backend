-- Requires 013. Both profiles store inventory as ordered text rows.
begin;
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
    and a.edition_id in ('mage-ascension-unconfirmed','mage-ascension-2e') and b.edition_id in ('mage-ascension-unconfirmed','mage-ascension-2e')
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
      and a.edition_id in ('mage-ascension-unconfirmed','mage-ascension-2e') and b.edition_id in ('mage-ascension-unconfirmed','mage-ascension-2e')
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
