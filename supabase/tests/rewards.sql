-- Disposable, empty staging only. Run the entire script in one connection.
begin;
do $$
declare
  dm uuid := gen_random_uuid();
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
begin
  if exists(select from public.profiles) then raise exception 'Requires empty staging'; end if;
  insert into auth.users(id) values (dm),(a),(b);
  insert into public.profiles(id,handle) values (dm,'QA DM'),(a,'QA A'),(b,'QA B');
  insert into public.game_sessions(id,dm_id,name) values (s,dm,'QA');
  insert into public.session_members(session_id,player_id) values (s,a),(s,b);
  perform set_config('qa.dm',dm::text,true),set_config('qa.a',a::text,true),
          set_config('qa.b',b::text,true),set_config('qa.session',s::text,true);
end$$;
set local role authenticated;
do $$
declare
  a uuid := current_setting('qa.a')::uuid;
  b uuid := current_setting('qa.b')::uuid;
  dm uuid := current_setting('qa.dm')::uuid;
  s uuid := current_setting('qa.session')::uuid;
  k uuid := gen_random_uuid();
  who uuid;
  target uuid;
  targets jsonb := '{}';
  one_target jsonb;
  gift uuid;
  other_gift uuid;
  receipt uuid;
  original uuid;
  base jsonb := '{"equipmentOwned":["Key",""],"xpLog":[{"date":"2026-01-01","change":2,"description":"Start","note":""}]}';
begin
  if has_function_privilege('anon','public.send_rewards(uuid,uuid,jsonb,text,integer,text,text)','execute')
    or has_function_privilege('anon','public.respond_reward(uuid,text)','execute')
    or has_table_privilege('authenticated','public.dm_rewards','insert,update,delete') then raise exception 'Grants'; end if;
  foreach who in array array[a,b] loop
    perform set_config('request.jwt.claim.sub',who::text,true);
    original := public.save_vault_character(jsonb_build_object('player_id',who,'char_id','mage','name','QA',
      'sheet',base||'{"private":"hidden"}'::jsonb,'client_updated_at',now(),'edition_id','mage-ascension-2e','schema_version',1),null);
    insert into public.characters(session_id,player_id,name,sheet,source_char_id,edition_id,schema_version)
      values (s,who,'QA',base,'mage','mage-ascension-2e',1) returning id into target;
    targets := targets||jsonb_build_object(target,'mage');
    if who=a then one_target:=targets; end if;
  end loop;
  begin
    perform public.send_rewards(s,k,targets,'xp',3,'','test');
    raise exception 'Player was allowed to award';
  exception when others then if sqlerrm not like 'Only the chronicle DM%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',dm::text,true);
  begin
    perform public.send_rewards(s,k,targets||jsonb_build_object(gen_random_uuid(),'ghost'),'xp',3,'','test');
    raise exception 'Bad batch accepted';
  exception when others then if sqlerrm not like 'Roster changed%' then raise; end if; end;
  if exists(select from public.dm_rewards) or exists(select from public.characters where sheet<>base)
    then raise exception 'Partial commit'; end if;
  begin
    perform public.send_rewards(s,k,targets,'xp',-1,'','test');
    raise exception 'Negative award';
  exception when others then if sqlerrm not like 'Check recipients%' then raise; end if; end;
  perform public.send_rewards(s,k,targets,'xp',3,'','test');
  perform public.send_rewards(s,k,targets,'xp',3,'','test');
  begin
    perform public.send_rewards(s,k,targets,'xp',4,'','test');
    raise exception 'Changed retry';
  exception when others then if sqlerrm <> 'Request ID already used' then raise; end if; end;
  if (select count(*) from public.characters where jsonb_array_length(sheet->'xpLog')=2
    and sheet#>>'{xpLog,1,change}'='3' and not sheet ? 'private')<>2 then raise exception 'Shared XP'; end if;
  perform public.send_rewards(s,gen_random_uuid(),one_target,'xp',1,'','bonus');
  perform public.send_rewards(s,gen_random_uuid(),targets,'item',2,'Lamp','Brass');
  if (select count(*) from public.dm_rewards)<>5 then raise exception 'History'; end if;
  select id into gift from public.dm_rewards where recipient=a and kind='item';
  select id into other_gift from public.dm_rewards where recipient=b and kind='item';
  perform set_config('request.jwt.claim.sub',b::text,true);
  if (select count(*) from public.dm_rewards)<>2 or not exists(select from public.player_characters
    where vault_revision<>original and sheet->'equipmentOwned'=base->'equipmentOwned'
      and sheet#>>'{xpLog,1,change}'='3') then raise exception 'Inbox or vault'; end if;
  begin
    perform public.respond_reward(gift,'accept');
    raise exception 'Wrong recipient allowed';
  exception when others then if sqlerrm <> 'Invalid reward response' then raise; end if; end;
  perform public.respond_reward(other_gift,'decline');
  if public.respond_reward(other_gift,'accept')<>'declined' or
    (select sheet->'equipmentOwned' from public.player_characters)<>base->'equipmentOwned' then raise exception 'Decline'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  select id into receipt from public.dm_rewards where kind='xp' and quantity=3;
  perform public.respond_reward(receipt,'seen');
  perform public.respond_reward(gift,'accept');
  perform public.respond_reward(gift,'accept');
  if not exists(select from public.player_characters where sheet->'equipmentOwned'='["Key","2 × Lamp"]'::jsonb
    and sheet->>'inventoryRevision'=gift::text and sheet->>'private'='hidden' and jsonb_array_length(sheet->'xpLog')=3)
    or (select count(*) from public.dm_rewards where seen_at is null)<>1 then raise exception 'Duplicate or wrong award'; end if;
  perform set_config('request.jwt.claim.sub',dm::text,true);
  if not exists(select from public.characters where player_id=a and sheet->'equipmentOwned'='["Key","2 × Lamp"]'::jsonb
    and not sheet ? 'private') then raise exception 'Shared item'; end if;
  perform public.send_rewards(s,gen_random_uuid(),one_target,'item',1,'Old','');
  select id into gift from public.dm_rewards where item='Old';
  perform set_config('request.jwt.claim.sub',a::text,true);
  update public.characters set source_char_id='replacement',expected_session_revision=session_revision where player_id=a;
  if public.respond_reward(gift,'accept')<>'stale' then raise exception 'Relinked character credited'; end if;
end$$;
rollback;
select 'PASS' as reward_checks,count(*) as remaining_rewards from public.dm_rewards;
