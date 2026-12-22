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
  who uuid;
  peer uuid;
  offer uuid;
  rev uuid;
  payload jsonb;
  base jsonb := '{"gearCarried":["5 × Potion","Key"],"equipmentOwned":["Potion"]}';
begin
  foreach who in array array[a,b] loop
    perform set_config('request.jwt.claim.sub',who::text,true);
    payload := jsonb_build_object('player_id',who,'char_id','mage','name','QA',
      'sheet',base,'client_updated_at',now(),'edition_id','mage-ascension-2e','schema_version',1);
    rev := public.save_vault_character(payload,null);
    perform public.save_vault_character(payload || '{"name":"Edited"}'::jsonb,rev);
    begin
      perform public.save_vault_character(payload,rev);
      raise exception 'Stale vault accepted';
    exception when others then if sqlerrm <> 'Vault conflict' then raise; end if; end;
    if (select count(*) from public.player_characters) <> 1 then raise exception 'Vault isolation'; end if;
    begin
      update public.player_characters set name='Legacy';
      raise exception 'Direct update allowed';
    exception when insufficient_privilege then null; end;
    insert into public.characters(session_id,player_id,name,sheet,source_char_id,edition_id,schema_version)
      values (current_setting('qa.session')::uuid,who,'QA',base,'mage','mage-ascension-2e',1) returning id into peer;
    begin
      update public.characters set sheet='{}' where id=peer;
      raise exception 'Legacy session write accepted';
    exception when others then if sqlerrm not like 'Shared character changed%' then raise; end if; end;
  end loop;
  perform set_config('request.jwt.claim.sub',a::text,true);
  offer := public.offer_inventory('mage',peer,'gearCarried',0,'5 × Potion',3);
  if (select sheet#>>'{gearCarried,0}' from public.player_characters) is distinct from '5 × Potion' then raise exception 'Early debit'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  if public.resolve_inventory(offer,'accept') is distinct from 'accepted' then raise exception 'Acceptance'; end if;
  perform public.resolve_inventory(offer,'accept');
  if (select sheet#>>'{equipmentOwned,0}' from public.player_characters) is distinct from '4 × Potion' then raise exception 'Credit'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if (select sheet#>>'{gearCarried,0}' from public.player_characters) is distinct from '2 × Potion' then raise exception 'Debit'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('qa.dm'),true);
  if exists(select from public.player_characters) or (select count(*) from public.characters) <> 2
    then raise exception 'DM visibility'; end if;
end$$;
rollback;
select 'PASS' as hosted_smoke, count(*) as remaining_profiles from public.profiles;
