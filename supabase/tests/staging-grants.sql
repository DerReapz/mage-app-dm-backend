-- Fresh staging projects with automatic API grants disabled.
-- Apply after schema.sql and before migrations 013–016. RLS remains in force.
grant usage on schema public to authenticated;
grant select on public.player_characters to authenticated;
grant select,insert,update,delete on public.profiles,public.game_sessions,
  public.session_members,public.characters,public.story_log,public.story_pages,
  public.battlemaps,public.battlemap_strokes,public.battlemap_tokens,
  public.battlemap_library to authenticated;
