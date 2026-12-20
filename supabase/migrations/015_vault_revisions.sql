-- Stage after 014 with revision-aware clients. Legacy direct writes will fail.
begin;
alter table public.player_characters add column if not exists vault_revision uuid
  not null default gen_random_uuid();

-- Rotate on every update, including accepted inventory transfers from 014.
create or replace function public.rotate_vault_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.vault_revision := gen_random_uuid();
  return new;
end $$;
drop trigger if exists rotate_vault_revision on public.player_characters;
create trigger rotate_vault_revision before update on public.player_characters
  for each row execute function public.rotate_vault_revision();

-- Keep reads and Realtime under the existing owner RLS policy. Only these
-- owner-checked functions can write on behalf of browser clients.
revoke insert, update, delete, truncate on public.player_characters from public, anon, authenticated;

create or replace function public.save_vault_character(p_row jsonb, p_expected uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r public.player_characters;
  revision uuid;
begin
  select * into r from jsonb_populate_record(null::public.player_characters, p_row);
  if uid is null or uid is distinct from r.player_id then
    raise exception 'Wrong vault owner' using errcode='42501';
  end if;
  if jsonb_typeof(r.sheet) is distinct from 'object' then raise exception 'Invalid sheet'; end if;
  if p_expected is null then
    insert into public.player_characters
      (player_id,char_id,name,sheet,edition_id,schema_version,created_at,client_updated_at)
    values (uid,r.char_id,r.name,r.sheet,r.edition_id,r.schema_version,coalesce(r.created_at,now()),r.client_updated_at)
    on conflict (player_id,char_id) do nothing returning vault_revision into revision;
  else
    -- A manual backup of a clean sheet should not invalidate another
    -- device's ongoing edits. Still require the exact observed revision.
    select v.vault_revision into revision from public.player_characters v
    where v.player_id=uid and v.char_id=r.char_id and v.vault_revision=p_expected
      and v.deleted_at is null and v.name=r.name and v.sheet=r.sheet
      and v.edition_id is not distinct from r.edition_id
      and v.schema_version is not distinct from r.schema_version
    for update;
    if found then return revision; end if;
    -- Security definer must enforce the 013 inventory guard explicitly.
    update public.player_characters v set name=r.name, sheet=r.sheet,
      edition_id=r.edition_id, schema_version=r.schema_version,
      client_updated_at=r.client_updated_at, deleted_at=null
    where v.player_id=uid and v.char_id=r.char_id and v.vault_revision=p_expected
      and (not (v.sheet ? 'inventoryRevision') or
        v.sheet->'inventoryRevision' = r.sheet->'inventoryRevision')
    returning v.vault_revision into revision;
  end if;
  if revision is null then raise exception 'Vault conflict'; end if;
  return revision;
end $$;

create or replace function public.delete_vault_character(p_owner uuid,p_char text,p_expected uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.player_characters where player_id=auth.uid() and player_id=p_owner
    and char_id=p_char and vault_revision=p_expected;
  if not found then raise exception 'Vault conflict'; end if;
  return true;
end $$;
revoke all on function public.save_vault_character(jsonb,uuid),
  public.delete_vault_character(uuid,text,uuid) from public,anon;
grant execute on function public.save_vault_character(jsonb,uuid),
  public.delete_vault_character(uuid,text,uuid) to authenticated;
commit;
