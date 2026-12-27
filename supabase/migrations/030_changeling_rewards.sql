-- Requires 023. Lets Changeling: The Dreaming characters receive DM rewards, join the shared
-- loot window and trade items. Replaces one function only: no table or character changes.
-- Mage, Mummy and Werewolf characters are treated as before, also if 027 was not run. Safe to re-run.
begin;
do $$ begin
  if to_regprocedure('public.reward_editions()') is null then raise exception 'Run database update 023 first.'; end if;
end $$;

-- The editions that can be rewarded. The DM app also asks for this list, and
-- trade_editions() adds the older Mage profile to it.
create or replace function public.reward_editions() returns text[]
language sql immutable set search_path='' as $$
  select array['mage-ascension-2e','mummy-the-resurrection','werewolf-the-apocalypse-2e','changeling-the-dreaming-2e']
$$;
revoke all on function public.reward_editions() from public,anon;
grant execute on function public.reward_editions() to authenticated;
notify pgrst, 'reload schema';
commit;
