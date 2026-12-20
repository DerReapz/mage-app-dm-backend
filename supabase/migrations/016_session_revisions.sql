-- Stage after 015. Existing sheet data and RLS policies remain in place.
begin;
alter table public.characters
  add column if not exists session_revision uuid not null default gen_random_uuid(),
  add column if not exists expected_session_revision uuid;

-- A legacy UPSERT omits the edition columns. PostgreSQL then carries the
-- old metadata into NEW. Require proof of a current read whenever either
-- side is tagged. The request field is consumed, never stored or echoed.
create or replace function public.guard_session_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  tagged boolean := num_nonnulls(new.source_char_id,new.edition_id,new.schema_version) > 0;
begin
  if tg_op = 'INSERT' then
    if new.expected_session_revision is not null then
      raise exception 'Use a conditional update for an existing shared character';
    end if;
  else
    if (new.id,new.session_id,new.player_id) is distinct from (old.id,old.session_id,old.player_id) then
      raise exception 'Shared character ownership cannot change';
    end if;
    -- Migration 014 updates inventory under the function owner. It must
    -- invalidate pending device writes without needing a client token.
    if current_user in ('authenticated','anon') and
       (tagged or num_nonnulls(old.source_char_id,old.edition_id,old.schema_version) > 0) then
      if not tagged or new.expected_session_revision is distinct from old.session_revision then
        raise exception 'Shared character changed. Refresh with an updated player before sharing.';
      end if;
    end if;
  end if;
  if tagged and (nullif(btrim(new.source_char_id),'') is null or new.edition_id is null
                 or new.schema_version is null or jsonb_typeof(new.sheet) is distinct from 'object') then
    raise exception 'Shared character requires a source, edition, schema version and sheet';
  end if;
  new.expected_session_revision := null;
  new.session_revision := gen_random_uuid();
  return new;
end $$;

drop trigger if exists session_revision_guard on public.characters;
create trigger session_revision_guard before insert or update on public.characters
  for each row execute function public.guard_session_revision();
commit;
