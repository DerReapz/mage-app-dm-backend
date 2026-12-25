// The Google Maps view of the Map tab, without the screen: the key, the places and the script.
// Keep this folder identical in the player and DM apps.
import { lootMissing } from '../lib/loot.js';

// Whether there is a key. With use 'open' or 'search' the database counts it, because Google
// charges above a monthly number, and answers { key } or { full: true }.
export async function googleMap(client, sessionId, use) {
  const { data, error } = await client.rpc('google_map', use ? { p_session: sessionId, p_use: use } : { p_session: sessionId });
  if (lootMissing(error)) return { ready: false }; // before database update 028
  if (error) throw error;
  return data;
}

// Google's script can be loaded only once, so a new key needs a restart of the app.
let script;
export function loadGoogle(key, page = window) {
  script ||= new Promise((done, failed) => {
    const tag = page.document.createElement('script');
    page.mageGoogleReady = () => done(page.google.maps);
    tag.onerror = () => { script = null; tag.remove(); failed(new Error('Google Maps did not load. Check your connection, and whether something blocks Google.')); };
    tag.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key, v: 'quarterly', loading: 'async', callback: 'mageGoogleReady' })}`;
    page.document.head.append(tag);
  });
  return script;
}

const START = { lat: 25, lng: 0, zoom: 2 };
const PLACE = 'mage-google-place';
const number = (n, most) => Number.isFinite(n) && Math.abs(n) <= most;

// Each phone opens Google Maps where it was left.
export function lastPlace(store = window.localStorage) {
  try {
    const { lat, lng, zoom } = JSON.parse(store.getItem(PLACE));
    return number(lat, 90) && number(lng, 180) && number(zoom, 22) ? { lat, lng, zoom } : START;
  } catch { return START; }
}
export function keepPlace({ lat, lng, zoom }, store = window.localStorage) {
  try { store.setItem(PLACE, JSON.stringify({ lat, lng, zoom })); } catch { /* storage is full or off */ }
}

// How far from a tap to look for a street, in meters: about a fingertip on the screen.
export const tapReach = (lat, zoom) =>
  Math.round(Math.min(100000, Math.max(30, 28 * 156543 * Math.cos(lat * Math.PI / 180) / 2 ** zoom)));

// Where everyone was last brought, or null. Google does not allow keeping its places for long.
export const sharedPlace = (home, now = Date.now()) =>
  home && number(home.lat, 90) && number(home.lng, 180) && number(home.zoom, 24) && now - home.at < 30 * 864e5 ? home : null;

// ── Between the screen and the Earth. view: { lat, lng, zoom, width, height } of a map that
// is not turned or tilted. Points on the screen are [x, y] from its top left corner. ──
const world = (lat, lng, zoom) => {
  const s = Math.sin(lat * Math.PI / 180), size = 256 * 2 ** zoom;
  return [(lng + 180) / 360 * size, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size];
};
export function toScreen([lat, lng], view) {
  const at = world(lat, lng, view.zoom), middle = world(view.lat, view.lng, view.zoom), size = 256 * 2 ** view.zoom;
  // The nearest way around the Earth.
  const x = at[0] - middle[0], around = x - size * Math.round(x / size);
  return [around + view.width / 2, at[1] - middle[1] + view.height / 2];
}
export function toEarth([x, y], view) {
  const middle = world(view.lat, view.lng, view.zoom), size = 256 * 2 ** view.zoom;
  const lng = (middle[0] + x - view.width / 2) / size * 360 - 180;
  const north = Math.PI * (1 - 2 * (middle[1] + y - view.height / 2) / size);
  return [Math.atan(Math.sinh(north)) * 180 / Math.PI, lng - 360 * Math.round(lng / 360)];
}

// Whether a drawing passes within `reach` of a point on the screen. A marker stands above its place.
export function touches(points, p, reach, view) {
  const line = points.map((at) => toScreen(at, view));
  if (line.length === 1) return Math.hypot(line[0][0] - p[0], line[0][1] - 14 - p[1]) <= Math.max(reach, 20);
  return line.some((to, i) => {
    if (!i) return false;
    const [ax, ay] = line[i - 1], dx = to[0] - ax, dy = to[1] - ay;
    const part = Math.min(1, Math.max(0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + part * dx - p[0], ay + part * dy - p[1]) <= reach;
  });
}

export const pinPicture = (color) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36"><path d="M14 35C10 26 2 21 2 13a12 12 0 0 1 24 0c0 8-8 13-12 22z" fill="${color}" stroke="#111" stroke-width="2"/><circle cx="14" cy="13" r="4.5" fill="#111"/></svg>`)}`;
