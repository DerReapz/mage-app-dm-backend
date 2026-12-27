-- Requires 025. Lets the DM roll dice as well, for everyone in the chronicle to see or only
-- for themselves. Safe to re-run. Players' rolls stay between them and their DM, and apps
-- that do not know about this keep working.
begin;

alter table public.dice_rolls add column if not exists is_public boolean not null default false;

-- Members can read what the DM showed them. The DM reads everything, as in 025.
drop policy if exists dice_rolls_public_read on public.dice_rolls;
create policy dice_rolls_public_read on public.dice_rolls for select to authenticated
  using (is_public and public.is_session_member(session_id));

-- As in 025, with p_public. Apps that leave it out roll privately. One function replaces the
-- other, because two that differ only in this could not be told apart.
drop function if exists public.log_roll(uuid,uuid,integer,jsonb,jsonb);
create or replace function public.log_roll(p_id uuid,p_session uuid,p_difficulty integer,p_dice jsonb,p_paradox jsonb,p_public boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid();
  before public.dice_rolls;
begin
  if me is null or not (public.is_session_member(p_session) or public.is_session_dm(p_session)) then
    raise exception 'You are not in this chronicle';
  end if;
  p_public := coalesce(p_public,false);
  if p_public and not public.is_session_dm(p_session) then
    raise exception 'Only the DM can roll for everyone';
  end if;
  if not public.dice_are_real(p_dice) or not public.dice_are_real(p_paradox)
     or jsonb_array_length(p_dice->0)+jsonb_array_length(p_paradox->0) not between 1 and 20 then
    raise exception 'That is not a roll';
  end if;
  insert into public.dice_rolls(id,session_id,player_id,player_name,character_name,difficulty,dice,paradox,is_public)
    values(p_id,p_session,me,coalesce((select p.handle from public.profiles p where p.id=me),'Player'),
      (select c.name from public.characters c where c.session_id=p_session and c.player_id=me limit 1),
      p_difficulty,p_dice,p_paradox,p_public)
    on conflict (id) do nothing;
  if found then
    delete from public.dice_rolls r where r.session_id=p_session and r.id in
      (select o.id from public.dice_rolls o where o.session_id=p_session order by o.created_at desc,o.id offset 1000);
    return;
  end if;
  select * into before from public.dice_rolls r where r.id=p_id and r.player_id=me and r.session_id=p_session for update;
  if not found or p_difficulty is distinct from before.difficulty or p_public<>before.is_public
     or exists(select from jsonb_array_elements(before.dice) with ordinality o where p_dice->(o.ordinality::int-1) is distinct from o.value)
     or exists(select from jsonb_array_elements(before.paradox) with ordinality o where p_paradox->(o.ordinality::int-1) is distinct from o.value) then
    raise exception 'A roll in the log cannot be changed';
  end if;
  update public.dice_rolls r set dice=p_dice,paradox=p_paradox where r.id=p_id;
end $$;
revoke all on function public.log_roll(uuid,uuid,integer,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.log_roll(uuid,uuid,integer,jsonb,jsonb,boolean) to authenticated;
commit;
