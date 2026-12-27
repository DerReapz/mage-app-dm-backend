# Character inventory offers

Apply migrations 012, 013 and 014 in order. If you have already applied 012 and 013, run only `migrations/014_second_edition_inventory.sql` in the Supabase SQL Editor. Migration 014 enables Second Edition trading, and 023 adds Mummy: The Resurrection (after 018), 027 adds Werewolf: The Apocalypse and 030 adds Changeling: The Dreaming (both after 023). Leave the vault RLS policies enabled. No service key is needed in the player app.

Both players sign in, join the same campaign, link their character and finish vault and campaign sync. Both Second Edition and the unconfirmed profile (schema 1) can send and receive Gear and Equipment, including between profiles. A legacy link without a source character ID needs to be republished from the new player app.

1. On Sheet III, set a quantity beside Gear (Carried) or Equipment (Owned). Wait for the backup and linked sheet to sync.
2. Choose Offer, the recipient and the quantity. The sender can cancel a pending offer on Sheet III. One offer per source row can be pending.
3. The recipient can accept, decline, or defer using Later and Review offers. The foreground app checks every 15 seconds and when it returns to the foreground. Offline offers stay pending.
4. Acceptance moves the quantity into Equipment (Owned), merging an exact name match. A stale item, changed link or conflicting inventory invalidates the offer. Review and sync both sheets before making another offer. No inventory is reserved before acceptance.

The shared session and private vault are updated together for the trading campaign. Additional campaigns have independent snapshots. A stale backup with an older inventory revision will be rejected. Preserve local edits before restoring a cloud copy. Older apps can read stack labels but cannot process offers. A string starting with a positive integer followed by “ × ” is interpreted as a stack. Ordinary strings count as one item.

Participants and the campaign DM can read the offer log through the inventory_offers table under row-level security. Only the intended account can accept or decline. The app does not expose a separate DM log screen.

For an isolated database test install @electric-sql/pglite@0.6.3 as a temporary dependency and run `node supabase/tests/inventory-offers.mjs` from the backend repository. No production credentials are used.
