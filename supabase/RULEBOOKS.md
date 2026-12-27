# Rulebooks

The Rulebook button at the bottom of every character sheet opens the book of that character's edition. The DM uploads the books in the DM app, below the list of chronicles. Players in any of that DM's chronicles download a book once, and it then opens without a connection.

## Setup

1. Run `migrations/031_rulebooks.sql` in the SQL Editor (after 021). It is safe to re-run.
2. Its last result lists the DMs who may upload. The list is the one for recordings. If someone is missing, run `select * from allow_recording('their email');`.

## How it works

- The bucket `rulebooks` is private. The database gives a file only to its DM and to members of that DM's chronicles. Never make the bucket public, and never put a book into a repository.
- The DM app cuts a PDF into pieces of 8 MB, because Supabase's free plan takes files of up to 50 MB. A row in `rulebooks` describes the book. `publish_rulebook` shows it to the players once every piece has arrived.
- Replacing a book uploads the new one first, then removes the old one. Phones that have the old one offer the new one.
- The free plan holds 1 GB of files and sends 5 GB a month. Every player downloads each book once per phone.
- A phone keeps the books it has after a player leaves the chronicle, or after the DM removes them.
- `tests/rulebooks.sql` checks the rules in a disposable, empty database.
