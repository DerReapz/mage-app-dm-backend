# Reward library and shared loot window

Needs migrations 017 and 018, and version 2.3.0 of both apps. Run them in order in the Supabase SQL Editor. 018 only adds to the database, so 2.2.3 keeps working alongside it and after a rollback. Without 018 the Rewards tab says so, and Quick reward still works.

This read-only query shows what is in place:

```sql
select to_regclass('public.dm_rewards') is not null as has_017,
       to_regprocedure('public.my_loot()') is not null as has_018;
```

## Mummy characters

Migration `023_mummy_rewards.sql` lets Mummy: The Resurrection characters receive rewards, join the shared window and trade items with players of any edition that could trade before. It replaces functions and changes no tables or characters. `reward_editions()` holds the list of editions, and the DM app asks for it, so mummies appear under Recipients once the update is in place. The Mummy sheet has no talisman rows, so a talisman arrives as one line of Equipment (Owned) with its details.

## Werewolf characters

Migration `027_werewolf_rewards.sql` does the same for Werewolf: The Apocalypse, after 023. It only adds the edition to `reward_editions()`. A talisman arrives as one line of Equipment (Owned) here too.

## Changeling characters

Migration `030_changeling_rewards.sql` does the same for Changeling: The Dreaming, after 023. Its list also holds Mummy and Werewolf, so it covers 027 as well. Do not run 027 after it, because that would take Changeling off the list again.

## How it works

- `reward_library` belongs to one chronicle and only its DM can read it. Sending removes a reward unless it is starred.
- **Send to each player** gives every chosen player a copy through `dm_rewards`, as in 017. Items and talismans need Accept.
- **Let players choose** opens one `loot_offers` row per chronicle. Players read and change it only through `my_loot`, `claim_loot` and `answer_loot`.
- A player is "here" if their app was open on screen in the past 5 minutes (`touch_presence`). Only the holder can release an item, except that anyone can speak for an away player.
- Any change to the split raises `allocation` and clears every answer. An answer must name the allocation it was given for.
- The offer is delivered once every reward has a player, everyone here has confirmed, and nobody disagrees. If a player's private and shared sheets differ, their reward waits in their inbox instead.
- Withdrawing or removing a reward puts it back in the library.

## Tests

On a disposable, empty database with every migration applied, run `tests/rewards.sql`, `tests/loot.sql`, `tests/mummy-rewards.sql`, `tests/werewolf-rewards.sql`, `tests/changeling-rewards.sql` and `tests/loot-race.mjs`. Never run them against the live project.
