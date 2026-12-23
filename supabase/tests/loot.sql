-- Disposable, empty staging only. Run the entire script in one connection.
begin;
create schema loot_qa;
create function loot_qa.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true) $$;
-- Runs a statement that must fail, and checks why.
create function loot_qa.refused(q text, why text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm not like why then raise exception 'Expected "%" but got "%" from %',why,sqlerrm,q; end if;
    return;
  end;
  raise exception 'Should have been refused: %',q;
end $$;
create function loot_qa.ok(t boolean, what text) returns void language plpgsql as $$
begin if t is not true then raise exception 'Failed: %',what; end if; end $$;
do $$
declare s uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); u uuid; n text; id uuid; t jsonb := '{}';
  base jsonb := '{"equipmentOwned":["Key",""],"xpLog":[]}';
begin
  if exists(select from public.profiles) then raise exception 'Requires empty staging'; end if;
  foreach n in array array['dm','a','b','c','x'] loop
    u := gen_random_uuid();
    perform set_config('qa.'||n,u::text,true);
    insert into auth.users(id) values (u);
    insert into public.profiles(id,handle) values (u,'QA '||n);
  end loop;
  insert into public.game_sessions(id,dm_id,name) values (s,current_setting('qa.dm')::uuid,'QA'),(s2,current_setting('qa.x')::uuid,'Other');
  foreach n in array array['a','b','c'] loop
    u := current_setting('qa.'||n)::uuid;
    insert into public.session_members(session_id,player_id) values (s,u);
    insert into public.player_characters(player_id,char_id,name,sheet,client_updated_at,edition_id,schema_version)
      values (u,'mage',n,base||'{"private":"hidden"}',now(),'mage-ascension-2e',1);
    insert into public.characters(session_id,player_id,name,sheet,source_char_id,edition_id,schema_version)
      values (s,u,n,base,'mage','mage-ascension-2e',1) returning characters.id into id;
    t := t||jsonb_build_object(id,'mage');
  end loop;
  perform set_config('qa.s',s::text,true),set_config('qa.s2',s2::text,true),set_config('qa.t',t::text,true);
end$$;
grant usage on schema loot_qa to authenticated;
set local role authenticated;
do $$
declare
  dm uuid := current_setting('qa.dm'); a uuid := current_setting('qa.a'); b uuid := current_setting('qa.b');
  c uuid := current_setting('qa.c'); x uuid := current_setting('qa.x'); s uuid := current_setting('qa.s');
  s2 uuid := current_setting('qa.s2'); t jsonb := current_setting('qa.t'); req uuid := gen_random_uuid();
  lamp uuid := gen_random_uuid(); wand uuid := gen_random_uuid(); xp uuid := gen_random_uuid(); coin uuid := gen_random_uuid();
  o uuid; o2 uuid; j jsonb; i_lamp uuid; i_wand uuid; al int; u uuid;
  wand_row jsonb := '{"Name":"Wand","Level":"3","Arete":"2","Quintessence":"15","Appearance":"Ash"}';
begin
  -- Nothing is reachable except through the intended functions.
  perform loot_qa.ok(not has_table_privilege('authenticated','public.loot_items','select,insert,update,delete')
    and not has_table_privilege('authenticated','public.loot_players','select,insert,update,delete')
    and not has_table_privilege('authenticated','public.player_presence','select,insert,update,delete')
    and not has_table_privilege('authenticated','public.loot_offers','insert,update,delete')
    and not has_table_privilege('anon','public.reward_library','select,insert,update,delete')
    and not has_function_privilege('authenticated','public.deliver_reward(uuid)','execute')
    and not has_function_privilege('authenticated','public.settle_loot(uuid)','execute')
    and not has_function_privilege('authenticated','public.award_rewards(uuid,uuid,jsonb,text,integer,text,text,jsonb)','execute')
    and not has_function_privilege('anon','public.my_loot()','execute')
    and not has_function_privilege('anon','public.answer_loot(uuid,integer,boolean)','execute'),'grants');

  -- Library: DM only.
  perform loot_qa.act(dm);
  insert into public.reward_library(id,session_id,kind,item,quantity,note,details,starred) values
    (lamp,s,'item','Lamp',2,'Brass','{}',false),
    (wand,s,'talisman','Wand',1,'','{"Level":"3","Arete":"2","Quintessence":"15","Appearance":"Ash"}',true),
    (xp,s,'xp','',3,'Bravery','{}',false),(coin,s,'item','Coin',1,'','{}',false);
  perform loot_qa.refused(format('insert into public.reward_library(session_id,kind,item,quantity) values (%L,''item'',''3 × Lamp'',1)',s),'%reward_library%');
  perform loot_qa.refused(format('insert into public.reward_library(session_id,kind,item,quantity) values (%L,''item'',''Lamp'',1)',s2),'%row-level security%');
  perform loot_qa.act(a);
  perform loot_qa.ok(not exists(select from public.reward_library),'player reads library');
  perform loot_qa.refused(format('select public.open_loot(%L,%L,%L,%L)',s,req,array[lamp],t),'Only the chronicle DM%');
  perform loot_qa.refused(format('select public.send_library(%L,%L,%L,%L)',s,req,array[lamp],t),'Only the chronicle DM%');
  perform loot_qa.refused(format('select public.dm_loot(%L)',s),'Only the chronicle DM%');

  -- Opening an offer. Starred rewards stay; the rest leave the library.
  perform loot_qa.act(dm);
  perform loot_qa.refused(format('select public.open_loot(%L,%L,%L,%L)',s,req,array[lamp,xp],t),'XP%');
  perform loot_qa.refused(format('select public.open_loot(%L,%L,%L,%L)',s,req,array[lamp,gen_random_uuid()],t),'%library%');
  perform loot_qa.refused(format('select public.open_loot(%L,%L,%L,%L)',s,req,array[lamp],t||jsonb_build_object(gen_random_uuid(),'mage')),'Roster changed%');
  o := public.open_loot(s,req,array[lamp,wand],t);
  perform loot_qa.ok(public.open_loot(s,req,array[lamp,wand],t)=o,'retry returns the same offer');
  perform loot_qa.refused(format('select public.open_loot(%L,%L,%L,%L)',s,gen_random_uuid(),array[coin],t),'%open offer%');
  perform loot_qa.ok((select array_agg(id order by id) from public.reward_library)=(select array_agg(q order by q) from unnest(array[wand,xp,coin]) q),'starred stays, sent leaves');
  j := public.dm_loot(s)->'offer';
  i_lamp := j#>>'{items,0,id}'; i_wand := j#>>'{items,1,id}';
  perform loot_qa.ok(j->>'id'=o::text and jsonb_array_length(j->'players')=3 and j->>'status'='open','dm view');
  perform loot_qa.ok(public.dm_loot(s)->'active'='[]','nobody active yet');

  -- a and b are here, c is away.
  foreach u in array array[a,b] loop perform loot_qa.act(u); perform public.touch_presence(); end loop;
  j := public.my_loot()->0;
  perform loot_qa.ok((select jsonb_object_agg(p->>'name',p->'active') from jsonb_array_elements(j->'players') p)='{"a":true,"b":true,"c":false}','active flags');
  perform loot_qa.act(x);
  perform loot_qa.ok(public.my_loot()='[]' and not exists(select from public.loot_offers),'stranger sees nothing');
  perform loot_qa.refused(format('select public.claim_loot(%L,%L)',i_lamp,x),'%not available%');
  perform loot_qa.refused(format('select public.answer_loot(%L,0,true)',o),'%not available%');
  perform loot_qa.refused(format('select public.withdraw_loot(%L)',o),'Only the chronicle DM%');

  -- Only the holder can release an item; anyone can speak for an away player.
  perform loot_qa.act(a);
  perform loot_qa.refused(format('select public.claim_loot(%L,%L)',i_lamp,b),'%choose for themselves%');
  perform public.claim_loot(i_lamp,a);
  perform loot_qa.refused(format('select public.answer_loot(%L,1,true)',o),'Every item%');
  perform loot_qa.act(b);
  perform loot_qa.refused(format('select public.claim_loot(%L,%L)',i_lamp,b),'%already%');
  perform loot_qa.refused(format('select public.claim_loot(%L,null)',i_lamp),'%already%');
  perform public.claim_loot(i_wand,c);
  perform loot_qa.act(a);
  perform public.claim_loot(i_wand,null);
  perform public.claim_loot(i_wand,c);
  al := (public.my_loot()->0->>'allocation')::int;

  -- Disagreeing clears confirmations and blocks; changing the split clears every answer.
  perform public.answer_loot(o,al,true);
  perform loot_qa.act(b);
  perform public.answer_loot(o,al,false);
  j := public.my_loot()->0;
  perform loot_qa.ok((select jsonb_object_agg(p->>'name',p->'answer') from jsonb_array_elements(j->'players') p)='{"a":null,"b":false,"c":null}' and j->>'status'='open','disagree clears');
  perform loot_qa.act(a);
  perform public.answer_loot(o,al,true);
  perform loot_qa.ok(public.my_loot()#>>'{0,status}'='open','blocked while someone disagrees');
  perform public.claim_loot(i_lamp,null);
  perform public.claim_loot(i_lamp,a);
  perform loot_qa.refused(format('select public.answer_loot(%L,%s,true)',o,al),'The split changed%');
  al := (public.my_loot()->0->>'allocation')::int;
  perform loot_qa.ok(not exists(select from jsonb_array_elements(public.my_loot()#>'{0,players}') p where p->'answer'<>'null'),'change clears answers');
  perform public.answer_loot(o,al,true);
  perform loot_qa.ok(public.my_loot()#>>'{0,status}'='open','waits for b');
  perform loot_qa.act(b);
  perform public.answer_loot(o,al,true);
  perform loot_qa.ok(public.my_loot()#>>'{0,status}'='delivered','delivered');
  perform loot_qa.refused(format('select public.claim_loot(%L,%L)',i_lamp,b),'%closed%');
  perform loot_qa.act(a);
  perform loot_qa.ok((select sheet->'equipmentOwned'='["Key","2 × Lamp"]' and sheet->>'private'='hidden' from public.player_characters),'item in vault');
  perform loot_qa.ok((select count(*)=1 from public.dm_rewards where status='accepted' and seen_at is null and offer_id=o),'receipt');
  -- Reading a receipt never delivers it twice, whichever button an older app offers.
  perform loot_qa.ok(public.respond_reward((select id from public.dm_rewards),'decline')='accepted','receipt keeps status');
  perform loot_qa.ok((select sheet->'equipmentOwned'='["Key","2 × Lamp"]' from public.player_characters)
    and not exists(select from public.dm_rewards where seen_at is null),'receipt read once');
  perform loot_qa.act(c);
  perform loot_qa.ok((select sheet->'inventoryTalismans'=jsonb_build_array(wand_row) and sheet->'equipmentOwned'='["Key",""]' from public.player_characters),'talisman for the away player');
  perform loot_qa.act(dm);
  perform loot_qa.ok((select sheet->'inventoryTalismans'=jsonb_build_array(wand_row) and not sheet ? 'private' from public.characters where player_id=c),'shared copy');

  -- Withdrawing and removing put items back, once.
  o2 := public.open_loot(s,gen_random_uuid(),array[coin,wand],t);
  perform public.remove_loot((public.dm_loot(s)#>>'{offer,items,0,id}')::uuid);
  perform loot_qa.ok(exists(select from public.reward_library where id=coin) and jsonb_array_length(public.dm_loot(s)#>'{offer,items}')=1,'removed item returns');
  perform public.withdraw_loot(o2);
  perform public.withdraw_loot(o2);
  perform loot_qa.ok((select count(*)=1 from public.reward_library where id=wand) and public.dm_loot(s)#>>'{offer,status}'='withdrawn','withdrawn');
  o2 := public.open_loot(s,gen_random_uuid(),array[coin],t);
  perform public.remove_loot((public.dm_loot(s)#>>'{offer,items,0,id}')::uuid);
  perform loot_qa.ok(public.dm_loot(s)#>>'{offer,status}'='withdrawn','last item closes the offer');

  -- Sending copies to each player. Safe to repeat after the row has gone.
  req := gen_random_uuid();
  perform loot_qa.ok(public.send_library(s,req,array[xp,wand,coin],t)=3 and public.send_library(s,req,array[xp,wand,coin],t)=3,'send and retry');
  perform loot_qa.ok((select count(*)=9 from public.dm_rewards where offer_id is null)
    and (select array_agg(id) from public.reward_library)=array[wand],'only the starred reward stays');
  perform loot_qa.act(a);
  perform loot_qa.ok((select sheet#>>'{xpLog,0,change}'='3' from public.player_characters),'xp immediately');
  perform public.respond_reward((select id from public.dm_rewards where kind='talisman'),'accept');
  perform loot_qa.ok((select sheet->'inventoryTalismans'=jsonb_build_array(wand_row) from public.player_characters),'talisman accepted');
  perform loot_qa.act(b);
  perform loot_qa.ok(public.respond_reward((select id from public.dm_rewards where kind='talisman'),'decline')='declined','talisman declined');
end$$;

-- Away players stop holding up the group; leaving frees items; unsynced sheets wait.
reset role;
update public.player_presence set seen_at=now()-interval '6 minutes' where player_id=current_setting('qa.b')::uuid;
insert into public.reward_library(session_id,kind,item,quantity,starred) values (current_setting('qa.s')::uuid,'item','Rope',1,true);
set local role authenticated;
do $$
declare
  dm uuid := current_setting('qa.dm'); a uuid := current_setting('qa.a'); b uuid := current_setting('qa.b');
  c uuid := current_setting('qa.c'); s uuid := current_setting('qa.s'); t jsonb := current_setting('qa.t');
  rope uuid; o uuid; i uuid; j jsonb;
begin
  perform loot_qa.act(dm);
  select id into rope from public.reward_library where item='Rope';
  o := public.open_loot(s,gen_random_uuid(),array[rope],t);
  i := public.dm_loot(s)#>>'{offer,items,0,id}';
  perform loot_qa.act(a);
  perform public.touch_presence();
  perform public.claim_loot(i,c);
  -- c leaves the chronicle, as the player app does it.
  perform loot_qa.act(c);
  delete from public.characters where player_id=c;
  delete from public.session_members where player_id=c;
  perform loot_qa.act(a);
  j := public.my_loot()->-1;
  perform loot_qa.ok(jsonb_array_length(j->'players')=2 and j#>'{items,0,holder}'='null','leaving frees the item');
  perform public.claim_loot(i,a);
  -- The private copy is ahead of the shared one.
  perform loot_qa.act(a);
  update public.characters set sheet=sheet||'{"equipmentOwned":["Old"]}',expected_session_revision=session_revision where player_id=a;
  perform public.answer_loot(o,(public.my_loot()#>>'{-1,allocation}')::int,true);
  perform loot_qa.ok(public.my_loot()#>>'{-1,status}'='delivered','away b does not block');
  perform loot_qa.ok((select status='pending' and seen_at is null from public.dm_rewards where offer_id=o),'waits in the inbox');
  perform loot_qa.refused(format('select public.respond_reward(%L,''accept'')',(select id from public.dm_rewards where offer_id=o)),'Sync Equipment%');
end$$;
rollback;
select 'PASS' as loot_checks,count(*) as remaining from public.loot_offers;
