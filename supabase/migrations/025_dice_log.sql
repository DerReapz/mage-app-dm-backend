-- Requires 003. Adds the Dice Log: every roll a player makes on the sheet they share with a
-- chronicle, for its DM to read. Safe to re-run. Nothing that exists is changed, and older
-- apps keep working without it.
begin;

do $$ begin
  if exists(select from information_schema.columns where table_schema='public' and table_name='dice_rolls' and column_name='is_public') then
    raise exception 'Nothing to do: the Dice Log is in place, with the newer update 026.';
  end if;
end $$;

-- A roll has Paradox dice, in `paradox`, and other dice, in `dice`. Each holds a throw and then the re-rolls of its 10s, such as [[10,7,1],[4]].
-- Every re-roll has one die for each 10 in the one before it.
create or replace function public.dice_are_real(p_rolls jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
  roll jsonb;
  tens integer;
  place bigint;
begin
  if p_rolls is null or jsonb_typeof(p_rolls)<>'array' or jsonb_array_length(p_rolls) not between 1 and 50 then return false; end if;
  for roll,place in select r.value,r.ordinality from jsonb_array_elements(p_rolls) with ordinality r order by r.ordinality loop
    if jsonb_typeof(roll)<>'array' then return false; end if;
    if jsonb_array_length(roll)>20 or (place>1 and (tens=0 or jsonb_array_length(roll)<>tens)) then return false; end if;
    if exists(select from jsonb_array_elements(roll) d where d.value::text !~ '^([1-9]|10)$') then return false; end if;
    select count(*) into tens from jsonb_array_elements(roll) d where d.value::text='10';
  end loop;
  return true;
end $$;
revoke all on function public.dice_are_real(jsonb) from public,anon,authenticated;

-- The names are kept as they were, so the log still reads right after someone leaves.
create table if not exists public.dice_rolls (
  id uuid primary key,
  session_id uuid not null references public.game_sessions on delete cascade,
  player_id uuid references public.profiles on delete set null,
  player_name text not null,
  character_name text,
  difficulty integer not null check (difficulty between 2 and 10),
  dice jsonb not null,
  paradox jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists dice_rolls_session on public.dice_rolls(session_id,created_at desc,id);
alter table public.dice_rolls enable row level security;
revoke all on public.dice_rolls from public,anon,authenticated;
grant select on public.dice_rolls to authenticated;
drop policy if exists dice_rolls_dm_read on public.dice_rolls;
create policy dice_rolls_dm_read on public.dice_rolls for select to authenticated
  using (public.is_session_dm(session_id));

-- The player app sends a roll, and sends it again under the same ID when its 10s are re-rolled.
-- What is in the log, dice or difficulty, can never change. The database says who
-- rolled. The newest 1,000 rolls of a chronicle are kept.
create or replace function public.log_roll(p_id uuid,p_session uuid,p_difficulty integer,p_dice jsonb,p_paradox jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid();
  before public.dice_rolls;
begin
  if me is null or not (public.is_session_member(p_session) or public.is_session_dm(p_session)) then
    raise exception 'You are not in this chronicle';
  end if;
  if not public.dice_are_real(p_dice) or not public.dice_are_real(p_paradox)
     or jsonb_array_length(p_dice->0)+jsonb_array_length(p_paradox->0) not between 1 and 20 then
    raise exception 'That is not a roll';
  end if;
  insert into public.dice_rolls(id,session_id,player_id,player_name,character_name,difficulty,dice,paradox)
    values(p_id,p_session,me,coalesce((select p.handle from public.profiles p where p.id=me),'Player'),
      (select c.name from public.characters c where c.session_id=p_session and c.player_id=me limit 1),
      p_difficulty,p_dice,p_paradox)
    on conflict (id) do nothing;
  if found then
    delete from public.dice_rolls r where r.session_id=p_session and r.id in
      (select o.id from public.dice_rolls o where o.session_id=p_session order by o.created_at desc,o.id offset 1000);
    return;
  end if;
  select * into before from public.dice_rolls r where r.id=p_id and r.player_id=me and r.session_id=p_session for update;
  if not found or p_difficulty is distinct from before.difficulty
     or exists(select from jsonb_array_elements(before.dice) with ordinality o where p_dice->(o.ordinality::int-1) is distinct from o.value)
     or exists(select from jsonb_array_elements(before.paradox) with ordinality o where p_paradox->(o.ordinality::int-1) is distinct from o.value) then
    raise exception 'A roll in the log cannot be changed';
  end if;
  update public.dice_rolls r set dice=p_dice,paradox=p_paradox where r.id=p_id;
end $$;
revoke all on function public.log_roll(uuid,uuid,integer,jsonb,jsonb) from public,anon;
grant execute on function public.log_roll(uuid,uuid,integer,jsonb,jsonb) to authenticated;

do $$ begin
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='dice_rolls') then
    alter publication supabase_realtime add table public.dice_rolls;
  end if;
end $$;
commit;
