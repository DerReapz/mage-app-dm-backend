# Command centre

The Command tab is the first screen of a chronicle in the DM app: every player at a glance, with their sheet, details, history, relationships and the DM's notes, and quick changes to health, other tracks and XP. A DM can also let the app open there (kept on that device).

## Setup

Run `migrations/032_command_centre.sql` in the SQL Editor (after 016). It is safe to re-run. Without it the screen works, but health cannot be changed and notes cannot be written.

Then run `migrations/033_note_folders.sql` for the folders of the notes. Also safe to re-run. Without it, notes are saved but folders and titles stay on the device.

Then run `migrations/035_player_notes.sql` for the players' notebooks, which came with version 2.4.25. Also safe to re-run, and older apps keep working alongside it. Without it, players' notes stay on their device and cannot be shared, and this screen says that the update is missing.

This read-only query shows what is in place:

```sql
select to_regclass('public.sheet_edits') is not null as has_032,
       to_regclass('public.dm_note_tree') is not null as has_033,
       to_regprocedure('public.shared_notes(uuid,uuid)') is not null as has_035;
```

## How it works

- **Health and other tracks:** a change waits in `sheet_edits` until the player's app takes it in, as chart changes do in `cabal_edits`. Only the player's app writes the sheet. The DM sees the new value at once, with a note while it waits. The player sees what was changed.
- Which tracks an edition has is in `src/tracks/tracks.js`, identical in both apps. The older Mage profile has none.
- **XP** goes through `send_rewards`, as on the Rewards tab, and arrives at once.
- **Notes** are in `dm_notes`. Only the chronicle's DM can read them. They are in the chronicle's backup.
- **Folders** (`dm_note_tree`) hold the title, folder and place of each note. A row there and its text in `dm_notes` share a `subject`: `''` for the chronicle, the character's own id, or `note:…` and `folder:…` for what the DM made. A folder can have text of its own, and a note can have notes under it, so both nest the same way. Rows are dragged with the mouse, or by touch after holding; "Indent", "Outdent" and "Under" below the note do the same without dragging.
- Notes belong to the chronicle and so to the account the DM signs in with. Changes are kept on the device at once, sent within seconds, and both sides are compared every 5 minutes while the chronicle is open (`src/lib/notebook.js`). If two devices write the same note, both texts stay. For titles and folders the last change counts.
- Deleting a note or folder hides it (`removed`). It can be restored from the list, and what was in a folder moves up.
- **Players' notebooks** (`player_notes`, `player_note_tree`) work the same way, but belong to the player's account and not to a chronicle. Only the player can read and write these tables.
- **Shared by the player**, below the DM's own note about a player, lists what that player lets the DM read. The player chooses it for each note in Mage Player (`share_note`) and can take it back. `shared_notes` returns these notes to the DM of that chronicle only. Sharing ends when the player leaves the chronicle or deletes the note. The list is read again every 30 seconds.
- The code of the notes is identical in both apps: `src/lib/notebook.js`, `note.js` and `noteTree.js` with their tests, `src/lib/notebookFake.js`, and in `src/notes/` `Notes.jsx`, `useRowDrag.js`, `pixels.js` and `notes.css`.
- `tests/command-centre.sql`, `tests/note-folders.sql` and `tests/player-notes.sql` check the rules in a disposable, empty database.
