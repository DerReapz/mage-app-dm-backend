-- Requires 009. Adds an optional Google Maps view, with Street View, to the Map tab. Safe to
-- re-run. Nothing changes in the apps until the owner sets a Google key, once, in the SQL
-- Editor: select set_google_key('...');
-- Google charges above a monthly number of openings and searches, so they are counted here
-- and stop before that number is reached.
begin;

-- The key is kept here and not in the apps, whose code is public. Only people in a
-- chronicle receive it, and only when they open Google Maps.
create table if not exists public.google_key (
  one boolean primary key default true check (one),
  key text not null
);
alter table public.google_key enable row level security;
revoke all on public.google_key from public,anon,authenticated;

create table if not exists public.google_use (
  month date not null,
  kind text not null check (kind in ('open','search')),
  used integer not null,
  primary key (month,kind)
);
alter table public.google_use enable row level security;
revoke all on public.google_use from public,anon,authenticated;

-- Without p_use it only says whether there is a key. With 'open' or 'search' it counts one
-- and gives the key, or says that this month's are used up. An opening is one map and one
-- Street View. Google gives 10,000 maps, 5,000 Street Views and 10,000 searches a month free.
create or replace function public.google_map(p_session uuid, p_use text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  secret text;
  most integer := case p_use when 'open' then 4500 when 'search' then 9000 end;
begin
  if not (public.is_session_member(p_session) or public.is_session_dm(p_session)) then
    raise exception 'You are not in this chronicle';
  end if;
  select k.key into secret from public.google_key k;
  if secret is null then return '{"ready":false}'; end if;
  if p_use is null then return '{"ready":true}'; end if;
  if most is null then raise exception 'Unknown use'; end if;
  -- Google's months begin at midnight in California.
  insert into public.google_use as u values(date_trunc('month',now() at time zone 'America/Los_Angeles')::date,p_use,1)
    on conflict (month,kind) do update set used=u.used+1 where u.used<most;
  if not found then return '{"ready":true,"full":true}'; end if;
  return jsonb_build_object('ready',true,'key',secret);
end $$;
revoke all on function public.google_map(uuid,text) from public,anon;
grant execute on function public.google_map(uuid,text) to authenticated;

-- For the owner, in the SQL Editor. Without a key it removes the one in use.
create or replace function public.set_google_key(p_key text default null)
returns text language plpgsql set search_path='' as $$
begin
  p_key := btrim(p_key);
  if p_key is null then delete from public.google_key where one; return 'Google Maps is off.'; end if;
  if p_key !~ '^[A-Za-z0-9_.-]{30,200}$' then raise exception 'That does not look like a Google key. Copy the whole key, without spaces.'; end if;
  insert into public.google_key(key) values(p_key) on conflict (one) do update set key=excluded.key;
  return 'The key is saved. Close and open the app to use it.';
end $$;
revoke all on function public.set_google_key(text) from public,anon,authenticated;
commit;
