# Satellite map

The Map tab can show Esri's satellite pictures instead of an uploaded one. Everyone in the chronicle draws on it, each in their own color, and drawings and tokens stay at their place on Earth. Picture maps keep their own ink and tokens.

## Setup

1. Run `migrations/024_satellite_map.sql` in the SQL Editor (after 009). It is safe to re-run.
2. Create a free [ArcGIS Location Platform](https://location.arcgis.com) account. Only the owner of Mage needs one.
3. In **My portal → Content → My content → New item → Developer credentials → API key credentials**, choose **Public application**, no item access, and only two privileges: **Basemap styles service** under Basemaps (`premium:user:basemaps`), and **Geocode (not stored)** under Geocoding (`premium:user:geocode:temporary`) for finding places by name. Choose the latest expiration date, which is one year, and leave the referrers empty: the Android apps have no web address of their own.
4. Copy the key, which Esri shows only once, and run `select set_map_key('the key');` in the SQL Editor.

The key is kept in the database, never in this repository or the apps. Only people in a chronicle receive it. It has to be replaced every year with `set_map_key`; no new app version is needed. `select set_map_key();` turns the satellite map off.

Changing the privileges of a key makes Esri cancel it. Generate a new one under **Settings → Application → API keys** and set that.

Two million map tiles and 20,000 place searches a month are free. A search for an inexact name counts as three. As long as pay-as-you-go is off in the Esri account, which is how it starts, Esri stops answering at the limit instead of charging.

## How it works

- `battlemaps.satellite` is where the view opens for everyone, and empty while a picture is in use. The background lock covers it.
- `satellite_strokes` holds the ink as `[lat, lng]` points. A stroke has no color: `satellite_colors` gives each person a number, and `src/satellite/satellite.js` has a color for each.
- `src/satellite/` must stay identical in the player and DM apps.
- `tests/satellite.sql` checks the rules in a disposable, empty database.
