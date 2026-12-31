# Command centre

The Command tab is the first screen of a chronicle in the DM app: every player at a glance, with their sheet, details, history, relationships and the DM's notes, and quick changes to health, other tracks and XP. A DM can also let the app open there (kept on that device).

## Setup

Run `migrations/032_command_centre.sql` in the SQL Editor (after 016). It is safe to re-run. Without it the screen works, but health cannot be changed and notes cannot be written.

Then run `migrations/033_note_folders.sql` for the folders of the notes. Also safe to re-run. Without it, notes are saved but folders and titles stay on the device.

Then run `migrations/035_player_notes.sql` for the players' notebooks, which came with version 2.4.25. Also safe to re-run, and older apps keep working alongside it. Without it, players' notes stay on their device and cannot be shared, and this screen says that the update is missing.

Then run `migrations/036_enemies.sql` for enemies and fights, which came with version 2.4.26. Also safe to re-run. Without it, enemies stay on the device, and this screen says that the update is missing.

Then run `migrations/037_fight_turns.sql` for the turn order that players see, which came with version 2.4.27. Also safe to re-run, and older apps keep working alongside it. Without it, the fight works as before, players see no turn order, and this screen says that the update is missing.

Then run `migrations/038_people_notes.sql` for biographies and logs on the Cabal charts and the relationship map, which came with version 2.4.28. Also safe to re-run, and older apps keep working alongside it. Without it, players can write on their own sheet, but nobody sees each other's words, and the DM is told that the update is missing.

Then run `migrations/039_roll_names.sql` to see in the Dice Log what each roll was for, which came with version 2.4.30. Also safe to re-run, and older apps keep working alongside it. Without it, rolls arrive without a name. Run it again if you ever run 026 again.

This read-only query shows what is in place:

```sql
select to_regclass('public.sheet_edits') is not null as has_032,
       to_regclass('public.dm_note_tree') is not null as has_033,
       to_regprocedure('public.shared_notes(uuid,uuid)') is not null as has_035,
       to_regclass('public.dm_enemies') is not null as has_036,
       to_regclass('public.fight_turns') is not null as has_037,
       to_regprocedure('public.people_notes(uuid)') is not null as has_038,
       to_regprocedure('public.log_roll(uuid,uuid,integer,jsonb,jsonb,boolean,text)') is not null as has_039;
```

## How it works

- **Health and other tracks:** a change waits in `sheet_edits` until the player's app takes it in, as chart changes do in `cabal_edits`. Only the player's app writes the sheet. The DM sees the new value at once, with a note while it waits. The player sees what was changed.
- **Combat** (`src/enemies/`) has the DM's enemy library and the fight of this chronicle. Players see the names in turn order and whose turn it is. Health, stats and initiative numbers of enemies are only for the DM.
  - Both are rows of `dm_enemies`. In the library `session_id` is empty, and all chronicles of the DM share it. "Add to fight" makes a copy with the chronicle's id, so damage never reaches the library.
  - `dm_combats` holds the round, whose turn it is and the players' initiative. An enemy's own is in its `fight`. The DM enters initiative; the app does not roll it.
  - `fight_turns` holds what the players see: round, whose turn it is, and the names in order. The app writes it whenever that changes. The players of the chronicle can read it, and only its DM can write it.
  - Before Start, the fight is a list for entering initiative. After it, a turn order stays at the top, with one card below for whoever acts or was tapped. A running fight opens with the turn order at the top of the screen, and every turn starts at the top of the card. The player strip is hidden in Combat, and on a wide screen the players beside it scroll on their own. The card's rolls come from `src/combat/pools.js` and open the DM's dice roller filled in. The DM has every action for everyone, and a player only their own and a custom one. The rules are in `docs/character-sheet-editions/COMBAT-POOLS.md` of the player repository, which has the same shared files.
  - `records.js` keeps every change on the device first and sends it within a second. If two devices change the same enemy, the last change counts for the whole sheet. Removed rows are hidden, and deleted after a month.
  - An enemy's sheet is the player app's own sheet. The files in `src/editions/` are the same in both apps, except `SheetShell.jsx` and `InventoryOffers.jsx`. `node scripts/check-editions.mjs <DM checkout>` in the player repository finds differences.
- Which tracks an edition has is in `src/tracks/tracks.js`, identical in both apps. The older Mage profile has none.
- **XP** goes through `send_rewards`, as on the Rewards tab, and arrives at once.
- **Notes** are in `dm_notes`. Only the chronicle's DM can read them. They are in the chronicle's backup.
- **Folders** (`dm_note_tree`) hold the title, folder and place of each note. A row there and its text in `dm_notes` share a `subject`: `''` for the chronicle, the character's own id, or `note:…` and `folder:…` for what the DM made. A folder can have text of its own, and a note can have notes under it, so both nest the same way. Rows are dragged with the mouse, or by touch after holding; "Indent", "Outdent" and "Under" below the note do the same without dragging.
- Notes belong to the chronicle and so to the account the DM signs in with. Changes are kept on the device at once, sent within seconds, and both sides are compared every 5 minutes while the chronicle is open (`src/lib/notebook.js`). If two devices write the same note, both texts stay. For titles and folders the last change counts.
- Deleting a note or folder hides it (`removed`). It can be restored from the list, and what was in a folder moves up.
- **Players' notebooks** (`player_notes`, `player_note_tree`) work the same way, but belong to the player's account and not to a chronicle. Only the player can read and write these tables.
- **Shared by the player**, below the DM's own note about a player, lists what that player lets the DM read. The player chooses it for each note in Mage Player (`share_note`) and can take it back. `shared_notes` returns these notes to the DM of that chronicle only. Sharing ends when the player leaves the chronicle or deletes the note. The list is read again every 30 seconds.
- The code of the notes is identical in both apps: `src/lib/notebook.js`, `note.js` and `noteTree.js` with their tests, `src/lib/notebookFake.js`, and in `src/notes/` `Notes.jsx`, `useRowDrag.js`, `pixels.js` and `notes.css`.
- **Biographies and logs** belong to a name, as people on the relationship map do, so everyone who has Marcus on a chart writes about the same Marcus.
  - A player's words are on their own sheet, in `page4.cabal.notes` (`src/cabal/notes.js`). They work without a chronicle. The DM's are in `dm_people_notes`, which only the DM reads.
  - The DM reads everything and ticks what players see: `shown` for the DM's own, and rows of `map_shown` that start with `!` for the players'. New entries are hidden. `people_notes` returns to a player only what is shown, about people on their chart or on the map they see.
- `tests/command-centre.sql`, `tests/note-folders.sql`, `tests/player-notes.sql`, `tests/enemies.sql` and `tests/fight-turns.sql` check the rules in a disposable, empty database.
