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
