-- Read-only, after migration 016. Only catalogue data is inspected.
-- Verify the intended staging project independently before testing writes.
with required_rpc(signature) as (values
  ('public.save_vault_character(jsonb,uuid)'),
  ('public.delete_vault_character(uuid,text,uuid)'),
  ('public.offer_inventory(text,uuid,text,integer,text,integer)'),
  ('public.resolve_inventory(uuid,text)'),
  ('public.inventory_peers(text)')
), required_trigger(tab, trigger_name) as (values
  ('player_characters','rotate_vault_revision'),
  ('player_characters','inventory_revision_guard'),
  ('characters','session_revision_guard')
), checks as (
  select signature as check_name, coalesce(
    has_function_privilege('authenticated',to_regprocedure(signature),'execute')
    and not has_function_privilege('anon',to_regprocedure(signature),'execute'),false) as passed
  from required_rpc
  union all
  select trigger_name, exists (select 1 from pg_trigger t
    where t.tgrelid=to_regclass('public.'||tab) and t.tgname=trigger_name and t.tgenabled in ('O','A'))
    from required_trigger
  union all
  select 'RLS and read access on all three tables', count(*)=3 from pg_class c
    where c.relnamespace='public'::regnamespace and c.relname in ('characters','player_characters','inventory_offers')
    and c.relrowsecurity and has_table_privilege('authenticated',c.oid,'select')
  union all
  select 'No direct vault writes',count(*)=0 from pg_class c
    cross join (values ('authenticated'),('anon')) roles(role_name)
    where c.oid=to_regclass('public.player_characters')
      and has_table_privilege(role_name,c.oid,'insert,update,delete,truncate')
  union all
  select 'Realtime membership', count(distinct tablename)=2 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename in ('player_characters','characters')
  union all
  select 'Revision fields',count(*)=3 from information_schema.columns
    where table_schema='public' and data_type='uuid' and (table_name,column_name,is_nullable) in (
      ('player_characters','vault_revision','NO'),('characters','session_revision','NO'),
      ('characters','expected_session_revision','YES'))
)
select check_name,passed from checks order by passed,check_name;
