# Command centre

The Command tab is the first screen of a chronicle in the DM app: every player at a glance, with their sheet, details, history, relationships and the DM's notes, and quick changes to health, other tracks and XP. A DM can also let the app open there (kept on that device).

## Setup

Run `migrations/032_command_centre.sql` in the SQL Editor (after 016). It is safe to re-run. Without it the screen works, but health cannot be changed and notes cannot be written.

## How it works

- **Health and other tracks:** a change waits in `sheet_edits` until the player's app takes it in, as chart changes do in `cabal_edits`. Only the player's app writes the sheet. The DM sees the new value at once, with a note while it waits. The player sees what was changed.
- Which tracks an edition has is in `src/tracks/tracks.js`, identical in both apps. The older Mage profile has none.
- **XP** goes through `send_rewards`, as on the Rewards tab, and arrives at once.
- **Notes** are in `dm_notes`. Only the chronicle's DM can read them. They are in the chronicle's backup.
- `tests/command-centre.sql` checks the rules in a disposable, empty database.
