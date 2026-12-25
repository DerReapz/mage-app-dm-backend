# Google Maps and Street View

The Map tab can also open Google's own map, with Street View. It is optional: without a Google key there is no button for it, and everything else works as before. **Bring all here** opens the same place, or the same spot in Street View, for everyone who has the Map tab open; each person can look around from there. The background lock covers it. Drawings and markers are live for everyone, in the same colors as on the satellite map, and markers also show in Street View.

They are kept apart from the satellite map's drawings, because [Google's terms](https://cloud.google.com/maps-platform/terms) (3.2.3 e) do not allow its map beside, or linked to, another company's map. The terms (3.2.3 c) also forbid tracing its roads and buildings.

## Setup

1. Run `migrations/028_google_map.sql` in the SQL Editor (after 009), then `migrations/029_google_sync.sql` (after 024) for the shared place and the drawings. Both are safe to re-run. If 024 is ever run again, run 029 after it.
2. Create a project in the [Google Cloud console](https://console.cloud.google.com/) and link a billing account to it. Google asks for a payment card. Only the owner of Mage needs this.
3. Enable two services for the project: [Maps JavaScript API](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com) for the map and Street View, and [Geocoding API](https://console.cloud.google.com/apis/library/geocoding-backend.googleapis.com) for finding places by name.
4. Under [Keys & Credentials](https://console.cloud.google.com/google/maps-apis/credentials), choose **Create credentials → API key**. Restrict it to those two services under **API restrictions**, and under **Application restrictions → Websites** add:
   - `https://localhost/*` (the Android apps)
   - `https://derreapz.github.io/*` (the web app)
5. Run `select set_google_key('the key');` in the SQL Editor. Changes at Google can take a few minutes to work.

`select set_google_key();` removes the key, and the button with it.

## Costs

[Google gives](https://developers.google.com/maps/billing-and-pricing/pricing) 10,000 maps, 5,000 Street Views and 10,000 searches a month free, and charges the card above that. Mage counts them for everyone together and stops at 4,500 openings and 9,000 searches until the next month. One opening is one map and one Street View, and lasts until the app is closed.

The count only covers Mage. Someone in a chronicle could copy the key out of the app and use it elsewhere, so keep the restrictions on it and set a [budget alert](https://console.cloud.google.com/billing/budgets). An alert sends a mail; it does not stop the use. The free amounts are shared by all projects on the same billing account.

To see this month's count: `select * from google_use order by month desc;`

## How it works

- `google_map(session)` says whether there is a key. `google_map(session,'open')` and `'search'` count one and give the key, only to people in the chronicle.
- `battlemaps.google` is where everyone was last brought. Phones use it for 30 days.
- `google_strokes` holds the drawings as `[lat, lng]` points. One point is a marker.
- `src/google/` must stay identical in the player and DM apps.
- `tests/google.sql` checks the rules in a disposable, empty database.
