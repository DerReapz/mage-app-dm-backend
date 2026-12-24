-- Requires 019. Only DMs that the project's owner has approved may start a recording,
-- because every recording uses the owner's OpenAI credit. Players need no approval.
-- Changes nothing else, and no app needs an update for it. Safe to re-run.
-- See supabase/TRANSCRIPTS.md for how to approve someone.
begin;

-- Whoever has recorded before is approved. Running this again changes nobody.
do $$ begin
  if to_regclass('public.recording_dms') is null then
    create table public.recording_dms (dm_id uuid primary key references auth.users on delete cascade);
    insert into public.recording_dms
      select distinct s.dm_id from public.transcripts t join public.game_sessions s on s.id=t.session_id;
  end if;
end $$;
alter table public.recording_dms enable row level security;
revoke all on public.recording_dms from public,anon,authenticated;

-- On the table instead of in start_transcript, so that running 019 again keeps it.
create or replace function public.check_recording_dm() returns trigger
language plpgsql set search_path='' as $$
begin
  if not exists(select from public.game_sessions s join public.recording_dms r using(dm_id) where s.id=new.session_id) then
    raise exception 'Recording isn''t switched on for your account yet. Ask the maker of Mage to add you.';
  end if;
  return new;
end $$;
create or replace trigger check_recording_dm before insert on public.transcripts
  for each row execute function public.check_recording_dm();

-- For the owner, in the SQL Editor. Always returns everyone who is approved.
create or replace function public.allow_recording(p_email text default null,p_allowed boolean default true)
returns table(email text,name text) language plpgsql set search_path='' as $$
declare
  u uuid;
begin
  if p_email is not null then
    select a.id into u from auth.users a where lower(a.email)=lower(btrim(p_email));
    if not found then
      raise exception 'No Mage account uses %. Check the spelling, or ask them to sign up first.',btrim(p_email);
    end if;
    if p_allowed then insert into public.recording_dms values(u) on conflict do nothing;
    else delete from public.recording_dms r where r.dm_id=u; end if;
  end if;
  return query select a.email::text,f.handle from public.recording_dms r join auth.users a on a.id=r.dm_id
    left join public.profiles f on f.id=r.dm_id order by 1;
end $$;
revoke all on function public.check_recording_dm(),public.allow_recording(text,boolean) from public,anon,authenticated;
commit;

select * from public.allow_recording();
