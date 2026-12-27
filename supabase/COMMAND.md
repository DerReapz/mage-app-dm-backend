# Command centre

The Command tab is the first screen of a chronicle in the DM app: every player at a glance, with their sheet, details, history, relationships and the DM's notes, and quick changes to health, other tracks and XP. A DM can also let the app open there (kept on that device).

## Setup

Run `migrations/032_command_centre.sql` in the SQL Editor (after 016). It is safe to re-run. Without it the screen works, but health cannot be changed and notes cannot be written.

Then run `migrations/033_note_folders.sql` for the folders of the notes. Also safe to re-run. Without it, notes are saved but folders and titles stay on the device.

## How it works

- **Health and other tracks:** a change waits in `sheet_edits` until the player's app takes it in, as chart changes do in `cabal_edits`. Only the player's app writes the sheet. The DM sees the new value at once, with a note while it waits. The player sees what was changed.
- Which tracks an edition has is in `src/tracks/tracks.js`, identical in both apps. The older Mage profile has none.
- **XP** goes through `send_rewards`, as on the Rewards tab, and arrives at once.
- **Notes** are in `dm_notes`. Only the chronicle's DM can read them. They are in the chronicle's backup.
- **Folders** (`dm_note_tree`) hold the title, folder and place of each note. A row there and its text in `dm_notes` share a `subject`: `''` for the chronicle, the character's own id, or `note:…` and `folder:…` for what the DM made. A folder can have text of its own, and a note can have notes under it, so both nest the same way. Rows are dragged with the mouse, or by touch after holding; "Indent", "Outdent" and "Under" below the note do the same without dragging.
- Notes belong to the chronicle and so to the account the DM signs in with. Changes are kept on the device at once, sent within seconds, and both sides are compared every 5 minutes while the chronicle is open (`src/lib/dmNotebook.js`). If two devices write the same note, both texts stay. For titles and folders the last change counts.
- Deleting a note or folder hides it (`removed`). It can be restored from the list, and what was in a folder moves up.
- `tests/command-centre.sql` and `tests/note-folders.sql` check the rules in a disposable, empty database.
