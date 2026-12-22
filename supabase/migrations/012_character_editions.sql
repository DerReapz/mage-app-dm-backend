-- No backfill. NULL represents a legacy writer with unknown metadata.
-- Keep sheet JSON, existing keys, RLS and realtime publication unchanged.
begin;

alter table public.characters
  add column if not exists edition_id text check (edition_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column if not exists schema_version bigint check (schema_version between 1 and 9007199254740991),
  add column if not exists source_char_id text;

alter table public.player_characters
  add column if not exists edition_id text check (edition_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column if not exists schema_version bigint check (schema_version between 1 and 9007199254740991);

commit;
