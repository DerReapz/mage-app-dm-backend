# Characters tab: every sheet side by side

**Why:** the DM wants to track all players' character sheets on screen at once.

**Approved** on a clickable mockup on 2 January 2027, with a sideways swipe going to the next page.

## What the DM sees

- **Grid.** The first printed page of each character under a header with name, player, health, Willpower and the edition's other pools. Two across on a phone, three from 600 px, four from 1100 px. Sorted by name, so nothing moves when a player saves.
- **Open sheet.** Fills the screen. The header has the name, health, player, group and rating, Sheets I to IV, the chart button and a small X. Below it are the names of all players.
- **Swiping sideways** goes through the pages of one player. A name opens that player at the same page.
- **Double tap** zooms in on that spot, and again zooms out. A swipe past the edge of a zoomed page goes on to the next.
- **X, Android's Back button and Escape** return to the grid.
- Text that does not fit on the printed pages follows Sheet IV as one more page.
- Characters without printed pages (the older Mage profile, unknown or damaged sheets) get a text tile and open as text, as before.

## Rules

- View only. Health is still changed in Command. Changes that wait for the player's app already show here.
- The look comes from the app: theme colours, Cinzel and EB Garamond, the printed pages that enemies use.
- No database change and no new dependency.
- Not included: editing, pinch zoom, a mark on tiles that have just changed.

## Approaches

1. **The printed pages drawn by each edition's `paint`, view only (picked).** They look the same as in Mage Player, and the drawing code exists.
2. The full sheet that enemies use, `SheetShell`. It is made for editing, so each tap would open a form that must not save.
3. Smaller versions of today's text page. Nothing new to draw, but it is not the sheet that the players see.
