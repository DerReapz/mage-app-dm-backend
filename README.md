# Mage DM Dashboard

Storyteller-side companion app for the [self-attempt-maging-app](https://github.com/DerReapz/self-attempt-maging-app) player app. Lets a DM view their players' live character sheets over Supabase.

## Architecture

```
┌────────────────┐  push on save  ┌──────────┐  realtime  ┌────────────────┐
│ Player app     │ ─────────────▶ │ Supabase │ ─────────▶ │ DM Dashboard   │
│ (forked)       │                │ Postgres │            │ (this repo)    │
└────────────────┘                └──────────┘            └────────────────┘
```

- **Auth**: email + password via Supabase Auth.
- **Schema**: `profiles`, `game_sessions`, `session_members`, `characters` (see [`supabase/schema.sql`](../supabase/schema.sql)).
- **RLS**: DM only sees their session's characters; players only see their own.
- **Live**: Realtime subscription on `characters` reflects edits within seconds.

## First-time setup

### 1. Supabase project

1. Create a project at https://supabase.com.
2. SQL editor → paste [`supabase/schema.sql`](../supabase/schema.sql) → Run.
   Then run `supabase/migrations/013` to `039` in order. 025 is the Dice Log: the rolls players make on the sheets they share, which only the DM can read. 026 lets the DM roll too, privately or for everyone. 034 makes Mage wait until every player has accepted being recorded, lets only the people in a chronicle list, add or delete its map pictures, and makes joining always take the invite code. Someone who has the exact link of a map picture can still open it. 035 is the players' notebooks: only the player can read them, and the DM of a chronicle only what the player shares. 036 is the DM's enemies and fights, which only that DM can read. 037 shows the players of a chronicle the names in turn order during a fight, and nothing else about it. 038 shares biographies and logs on the charts. 039 keeps in the Dice Log what each roll was for; if 026 is ever run again, run 039 again after it. See [the command centre](supabase/COMMAND.md), [the satellite map](supabase/SATELLITE.md), [Google Maps](supabase/GOOGLE.md), [the reward library](supabase/REWARDS.md) and [automatic transcripts](supabase/TRANSCRIPTS.md) for queries that show which are in place. Transcripts also need a server function and an OpenAI key.
3. Enable **Email** and **Confirm email**, then follow the [email verification and password recovery setup](EMAIL-SETUP.md). Use the same project as the player app.
4. Copy the project URL and the **anon** (publishable) key.

### 2. Local dev

```bash
cp .env.example .env.local
# fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```

### 3. Android APK

There are two apps, which can be installed side by side. Both use the same server, so an account and its chronicles appear in both.

| App name | Branch | Android package | Update tag |
| --- | --- | --- | --- |
| Mage DM (full) | `main` | `com.magesheet.dm` | `mage-dm-public-apk` |
| Mage DM Staging (test) | `staging` | `com.magesheet.dmdashboard.staging` | `mage-dm-staging-apk` |

**Build Android APK** runs when `.github/dm-release` changes on either branch, or by hand. Release to `staging` first by changing that file. Once the test app works, merge `staging` into `main` to release the same code to the full app. Installed apps (2.2.0 and later) find the APK on their update tag through **Update now**, so never delete those tags.

Repo **Settings → Secrets and variables → Actions** must contain:

- `MAGE_STAGING_PUBLISHABLE_KEY`
- `MAGE_SIGNING_KEY`, the permanent signing key shared with the player app. Android refuses updates signed with any other key, so keep a private copy.

Each release also carries the version before it, so a phone can go back without losing data. To move every phone in both apps back to one version, run **Build Android APK** with that version, and **Build APK** in the player repository with the same version, both on `main`. For the test apps, use `staging` in both. Neither is published until both are ready. See "Going back to an earlier version" in the player repository's PLAYER-UPDATES.md.

To build locally instead:

```bash
npm run build
npx cap add android      # only the first time
npx cap sync android
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

## Backup

**BACKUP** beside a chronicle saves everything in it as one ZIP file, in the phone's Documents folder and wherever the share menu sends it:

| In the ZIP | Contents |
| --- | --- |
| `Chronicle.docx` | All chapters in order, the same document as EXPORT |
| `Transcripts` | One Word document per recording |
| `Maps` | Every map picture, from the library and the map in use |
| `backup.json` | Everything as data, also characters, enemies, rewards, drawings, tokens and chapters in the trash |

If a map picture cannot be loaded, the app names it. If anything else cannot be read, no file is saved. Voices that Mage remembers and the players' notebooks belong to the players and are not in it. The apps cannot load a backup back into Mage yet. After a database update that adds a table, add it to `src/lib/backup.js`.

A pull request that changes how files are saved runs the **Backup drill** on an emulated phone: 60 MB arrive complete, and a phone without enough space says so.

## Repo layout

```
src/
  App.jsx                       top-level routing
  lib/supabase.js               Supabase client + ensureProfile helper
  data/defaultSheet.js          schema mirror of the player app
  context/ThemeContext.jsx      "Mage" gold-on-black theme
  components/SharedUI.jsx       Card, Header, Toast, GoldButton
  screens/
    LoginScreen.jsx             sign in / sign up
    SessionsListScreen.jsx      DM's chronicles + create
    SessionDetailScreen.jsx     list of (player, character)
    CharacterSheetView.jsx      read-only sheet render
.github/workflows/build-apk.yml CI build for debug APK
capacitor.config.json           appId, webDir
```

## Status

- [x] Schema & RLS
- [x] DM auth + sessions list + invite codes
- [x] Session detail (player + character list) with live realtime
- [x] Read-only character sheet view
- [ ] Player-app fork: auth, "Join session by invite code", debounced sync-on-save (separate repo)
- [ ] Offline / conflict handling beyond last-write-wins
