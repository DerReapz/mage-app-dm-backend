-- Rules of migration 030: changelings receive rewards, share loot and trade, next to Mage
-- characters, and mummies and werewolves still do too. Disposable, empty database only. Rolls everything back.
\set ON_ERROR_STOP on
begin;
do $$ begin if exists(select from public.profiles) then raise exception 'Requires an empty database'; end if; end $$;
create temp table v(k text primary key,x text); grant all on v to public;
create function pg_temp.me(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub',p::text,true) $$;
create function pg_temp.got(p text) returns text language sql as $$ select x from v where k=p $$;
create function pg_temp.is(what text,got anyelement,want anyelement) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '%: expected %, got %',what,want,got; end if; end $$;
create function pg_temp.fails(q text,want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm not like want then raise exception 'Expected "%", got "%"',want,sqlerrm; end if; return; end;
  raise exception 'Should fail: %',q;
end $$;
\set dm '00000000-0000-4000-8000-00000000000a'
\set ada '00000000-0000-4000-8000-00000000000b'
\set bo '00000000-0000-4000-8000-00000000000c'
\set cy '00000000-0000-4000-8000-00000000000d'
\set s '00000000-0000-4000-8000-0000000000aa'
insert into auth.users(id) values(:'dm'),(:'ada'),(:'bo'),(:'cy');
insert into profiles(id,handle) values(:'dm','Dee'),(:'ada','Ada'),(:'bo','Bo'),(:'cy','Cy');
insert into game_sessions(id,dm_id,name) values(:'s',:'dm','QA');
insert into session_members(session_id,player_id) values(:'s',:'ada'),(:'s',:'bo'),(:'s',:'cy');
-- Ada plays a changeling, Bo a 2nd Edition mage and Cy an edition without rewards.
create temp table cast_of(p uuid,edition text);
insert into cast_of values(:'ada','changeling-the-dreaming-2e'),(:'bo','mage-ascension-2e'),(:'cy','mage-ascension-m20');
insert into player_characters(player_id,char_id,name,sheet,client_updated_at,edition_id,schema_version)
  select p,'one','QA','{"gearCarried":["5 × Oil"],"equipmentOwned":["Key",""],"glamour":4}',now(),edition,1 from cast_of;
insert into characters(session_id,player_id,name,sheet,source_char_id,edition_id,schema_version)
  select :'s',p,'QA','{"gearCarried":["5 × Oil"],"equipmentOwned":["Key",""],"glamour":4}','one',edition,1 from cast_of;
insert into v select 'to',jsonb_object_agg(id,'one')::text from characters where player_id in (:'ada',:'bo');
insert into v select 'all',jsonb_object_agg(id,'one')::text from characters;
insert into v select 'ada',id::text from characters where player_id=:'ada';
insert into v select 'bo',id::text from characters where player_id=:'bo';
insert into v select 'cy',id::text from characters where player_id=:'cy';
create function pg_temp.owned(p uuid) returns jsonb language sql security definer as $$
  select case when v.sheet->'equipmentOwned'=c.sheet->'equipmentOwned' then v.sheet->'equipmentOwned' end
    from public.player_characters v join public.characters c on c.player_id=v.player_id where v.player_id=p $$;

select pg_temp.is('mummies and werewolves stay',reward_editions() @> array['mage-ascension-2e','mummy-the-resurrection','werewolf-the-apocalypse-2e'],true);
select pg_temp.is('older mages trade',trade_editions() @> array['mage-ascension-unconfirmed','changeling-the-dreaming-2e'],true);
select pg_temp.is('anon cannot ask',has_function_privilege('anon','reward_editions()','execute'),false);
select pg_temp.is('players can',has_function_privilege('authenticated','reward_editions()','execute'),true);
select pg_temp.is('internal ones stay internal',has_function_privilege('authenticated','deliver_reward(uuid)','execute')
  or has_function_privilege('authenticated','award_rewards(uuid,uuid,jsonb,text,integer,text,text,jsonb)','execute')
  or has_function_privilege('authenticated','loot_player_valid(uuid,uuid)','execute')
  or has_function_privilege('anon','resolve_inventory(uuid,text)','execute'),false);
set local role authenticated;

-- XP lands on both copies at once.
select pg_temp.me(:'dm');
select pg_temp.is('XP to both',send_rewards(:'s',gen_random_uuid(),pg_temp.got('to')::jsonb,'xp',4,'','Tomb found'),2);
select pg_temp.fails(format('select send_rewards(%L,gen_random_uuid(),%L,''xp'',4,'''',''No'')',:'s',pg_temp.got('all')),'Roster changed%');
reset role;
select pg_temp.is('XP on the changeling',(select (v.sheet#>>'{xpLog,0,change}')||(c.sheet#>>'{xpLog,0,change}') from player_characters v
  join characters c using(player_id) where player_id=:'ada'),'44');
set local role authenticated;

-- An item is added when accepted.
select send_rewards(:'s','00000000-0000-4000-8000-000000000001',pg_temp.got('to')::jsonb,'item',2,'Lamp','');
select pg_temp.me(:'ada');
select pg_temp.is('accept',respond_reward((select id from dm_rewards where kind='item'),'accept'),'accepted');
select pg_temp.is('item owned',pg_temp.owned(:'ada'),'["Key","2 × Lamp"]'::jsonb);

-- A talisman is a line of equipment for a changeling, and keeps its rows for a mage.
select pg_temp.me(:'dm');
insert into reward_library(id,session_id,kind,item,details,starred) values('00000000-0000-4000-8000-000000000002',:'s','talisman','Wand',
  '{"Level":"3","Arete":" ","Quintessence":"15","Appearance":"Ash\nand gold"}',true),
  ('00000000-0000-4000-8000-000000000003',:'s','talisman','Ring','{}',false);
select send_library(:'s',gen_random_uuid(),array['00000000-0000-4000-8000-000000000002']::uuid[],pg_temp.got('to')::jsonb);
select pg_temp.me(:'ada');
select respond_reward((select id from dm_rewards where kind='talisman'),'accept');
select pg_temp.is('talisman line',pg_temp.owned(:'ada'),'["Key","2 × Lamp","Wand (Talisman, Level 3, Quintessence 15, Ash and gold)"]'::jsonb);
select pg_temp.me(:'bo');
select respond_reward((select id from dm_rewards where kind='talisman'),'accept');
select pg_temp.is('mage rows',(select sheet#>>'{inventoryTalismans,0,Name}' from player_characters),'Wand');
select pg_temp.is('mage equipment untouched',pg_temp.owned(:'bo'),'["Key",""]'::jsonb);

-- The shared window takes both, and the changeling can hold the talisman.
select pg_temp.me(:'dm');
select pg_temp.fails(format('select open_loot(%L,gen_random_uuid(),%L,%L)',:'s','{00000000-0000-4000-8000-000000000003}',
  jsonb_build_object(pg_temp.got('cy'),'one')),'%');
insert into v select 'loot',open_loot(:'s',gen_random_uuid(),array['00000000-0000-4000-8000-000000000003']::uuid[],pg_temp.got('to')::jsonb)::text;
select pg_temp.me(:'bo'); select touch_presence();
select pg_temp.me(:'ada'); select touch_presence();
select claim_loot((my_loot()#>>'{0,items,0,id}')::uuid,:'ada');
select answer_loot(pg_temp.got('loot')::uuid,(my_loot()#>>'{0,allocation}')::int,true);
select pg_temp.me(:'bo');
select answer_loot(pg_temp.got('loot')::uuid,(my_loot()#>>'{0,allocation}')::int,true);
select pg_temp.is('delivered',my_loot()#>>'{0,status}','delivered');
select pg_temp.is('loot owned',pg_temp.owned(:'ada')->>3,'Ring (Talisman)');

-- Trades go both ways between a changeling and a mage, and not to other editions.
select pg_temp.me(:'ada');
select pg_temp.is('peers',(select array_agg(peer::text) from inventory_peers('one')),array[pg_temp.got('bo')]);
insert into v select 'offer',offer_inventory('one',pg_temp.got('bo')::uuid,'gearCarried',0,'5 × Oil',2)::text;
select pg_temp.me(:'bo');
select pg_temp.is('mage accepts',resolve_inventory(pg_temp.got('offer')::uuid,'accept'),'accepted');
select pg_temp.is('oil moved',pg_temp.owned(:'bo'),'["Key","2 × Oil"]'::jsonb);
insert into v select 'back',offer_inventory('one',pg_temp.got('ada')::uuid,'equipmentOwned',0,'Key',1)::text;
select pg_temp.me(:'ada');
select pg_temp.is('changeling accepts',resolve_inventory(pg_temp.got('back')::uuid,'accept'),'accepted');
select pg_temp.is('keys merged',pg_temp.owned(:'ada')->>0,'2 × Key');
select pg_temp.is('gear left',(select sheet#>>'{gearCarried,0}' from player_characters),'3 × Oil');

-- A linked character that changes edition no longer matches its reward.
reset role;
alter table characters disable trigger user;
update characters set edition_id='mage-ascension-2e' where player_id=:'ada';
alter table characters enable trigger user;
set local role authenticated;
select pg_temp.me(:'dm');
select pg_temp.fails(format('select send_rewards(%L,gen_random_uuid(),%L,''item'',1,''Coin'','''')',:'s',pg_temp.got('to')),'Sync the selected characters%');
reset role;
rollback;
\echo changeling rewards passed
