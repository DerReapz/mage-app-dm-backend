# Characters tab implementation plan

**Goal:** a grid of every player's first sheet page, with a full-screen view that swipes through the pages.

**Spec:** `docs/superpowers/specs/2027-01-02-characters-tab-design.md`

**Architecture:** `SessionDetailScreen` owns the sorted players and the one set of track editors, for both Command and Characters. `src/characters/` draws the pages with each edition's own `paint` on a canvas over the page picture.

## Constraints

- Files that are identical in the player app stay untouched: `src/editions/**` (except `SheetShell.jsx`, `InventoryOffers.jsx`), `src/tracks/**`, `src/lib/backButton.js`, `src/dice/Roller.jsx`.
- Page artwork loads only when a page is shown, as in `EnemySheet.jsx`.
- Controls are at least 44 px high.

## Review focus

1. A sheet that `paint` cannot draw: text instead of a broken app.
2. A lost connection while a sheet is open: the sheet stays open with what it had.
3. The player leaves the chronicle while their sheet is open: back to the grid.
4. Turning the phone: the page stays the same.
5. One player saves: only that player's pages are drawn again.

## Tasks

- [ ] **1. Rules** in `src/characters/characters.js`, tested in `characters.test.js`: `byName(rows)`, `keepSame(before, after)`, `withValues(row, values)`, `pools(row, values)`.
- [ ] **2. One source of truth** in `SessionDetailScreen.jsx`: sorted players and `useTracks` move here from `CommandCentre.jsx`. Reload on SUBSCRIBED, and keep the rows when a reload fails.
- [ ] **3. Pages and grid**: `SheetPage.jsx`, `Characters.jsx`, `characters.css`.
- [ ] **4. Open sheet**: `SheetViewer.jsx`. `useOverPage` in `src/lib/overPage.js` is shared with `EnemySheet.jsx`. `App.jsx` no longer has a sheet page of its own.
- [ ] **5. Browser check** with real touch on phone, tablet and landscape, then independent review.
