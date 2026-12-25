// The satellite view of the Map tab, without the screen: colors, ink and places.
// Keep this folder identical in the player and DM apps.
import { lootMissing } from '../lib/loot.js';

// One color per person, chosen to stand out on woods, water and roofs. The database hands
// out the numbers: 0 is the DM. After these come colors made up from the number.
const INKS = ['#ffd23f', '#ff4b4b', '#35e0ff', '#ff5ce1', '#a4ff3d', '#ff9130', '#b18cff', '#ffffff',
  '#4f8bff', '#3dffb5', '#ffb3c7', '#c98a4b'];
export const NO_INK = '#9a9a9a'; // the ink of a deleted account
export const inkColor = (slot) => !Number.isInteger(slot) ? NO_INK
  : INKS[slot] || `hsl(${Math.round(slot * 137.508) % 360} 95% ${slot % 2 ? 62 : 76}%)`;

// A line grows and shrinks with the map, but never so thin that it is lost.
export const inkWidth = (thickness, drawnAt, zoom) =>
  Math.min(60, Math.max(2, thickness * 2 ** (zoom - drawnAt)));

// Esri has no close-up pictures of many places. The nearest wider picture is used there:
// left, top and size say which part of it to enlarge. Null when there is none at all.
// `missing` remembers what Esri does not have, so that it is asked for only once.
export async function nearestPicture({ x, y, z }, load, missing) {
  const failed = [];
  for (let up = 0; up <= Math.min(z, 8); up++) {
    const parts = 2 ** up, at = { x: Math.floor(x / parts), y: Math.floor(y / parts), z: z - up };
    const name = `${at.z}/${at.y}/${at.x}`;
    if (missing.has(name)) continue;
    let picture;
    try { picture = await load(at); } catch { failed.push(name); continue; }
    // Only now is it certain that the key and the connection work.
    failed.forEach((n) => missing.add(n));
    return { picture, left: (x % parts) / parts, top: (y % parts) / parts, size: 1 / parts };
  }
  return null;
}

const place = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90;
export const readable = (stroke) => Array.isArray(stroke?.points) && stroke.points.length > 0 && stroke.points.every(place);

// Six decimals are 10 centimeters. The database refuses endless lines.
export function tidyPoints(points, most = 4000) {
  let kept = points;
  while (kept.length > most) kept = kept.filter((_, i) => i % 2 === 0 || i === kept.length - 1);
  return kept.map((p) => p.map((n) => Number(n.toFixed(6))));
}

// Reads "41.88, -87.63", "41.88° N, 87.63° W" or a Google Maps address.
export function parsePlace(text) {
  const at = /@(-?[\d.]+),(-?[\d.]+)(?:,([\d.]+)z)?/.exec(text);
  const plain = at || /^[\s(]*(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?[\s)]*$/i.exec(text);
  if (!plain) return null;
  const lat = at ? Number(at[1]) : Number(plain[1]) * (/s/i.test(plain[2]) ? -1 : 1);
  const lng = at ? Number(at[2]) : Number(plain[3]) * (/w/i.test(plain[4]) ? -1 : 1);
  if (!(Math.abs(lat) <= 85 && Math.abs(lng) <= 180)) return null;
  return { lat, lng, zoom: Math.min(20, Math.max(2, Number(at?.[3]) || 16)) };
}

// ── Places by name, from Esri's World Geocoding Service ──
const SEARCH = 'https://geocode-api.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates';
const plainText = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

async function lookUp(text, near, key, get) {
  const query = new URLSearchParams({ f: 'json', singleLine: text.slice(0, 200), maxLocations: 6, outFields: 'Addr_type', token: key });
  if (near) query.set('location', `${near.lng},${near.lat}`);
  let reply;
  try { reply = await (await get(`${SEARCH}?${query}`)).json(); } catch { throw new Error('No answer from the place search. Check your connection.'); }
  // 498 and 499 are about the key itself, 403 about what it may do.
  if ([401, 403, 498, 499].includes(reply.error?.code)) throw new Error('Searching by name is not switched on for the Esri key, or its free searches are used up. Coordinates still work.');
  if (reply.error) throw new Error(reply.error.message || 'The place search did not work.');
  return (reply.candidates || []).filter((c) => Number.isFinite(c.location?.x) && Number.isFinite(c.location?.y) && Math.abs(c.location.y) <= 85)
    .map((c) => ({ name: c.address, lat: c.location.y, lng: c.location.x, score: c.score, area: c.attributes?.Addr_type === 'Locality', extent: c.extent }));
}

// Finds places, best first. People mix up the areas around a place ("Chatham, London, Essex"
// is in Kent), so without a good match the first name is searched near the others.
export async function findPlaces(text, near, key, get = (url) => fetch(url)) {
  const [first, ...around] = text.split(',').map((part) => part.trim()).filter(Boolean);
  if (!first) return [];
  const named = (p) => ` ${plainText(p.name)} `.includes(` ${plainText(first)} `);
  let found = await lookUp(text, near, key, get);
  if (around.length && !(found[0]?.score >= 90 && named(found[0]))) {
    const [area] = await lookUp(around.join(', '), null, key, get);
    const closer = await lookUp(first, area || near, key, get);
    // Without a house number, a town comes before a street of the same name.
    const rank = (p) => (named(p) ? 0 : 2) + (/\d/.test(text) || p.area ? 0 : 1);
    found = [...found, ...closer].sort((a, b) => rank(a) - rank(b));
  }
  const names = new Set();
  return found.filter((p) => !names.has(p.name) && names.add(p.name)).slice(0, 5);
}

// The key and who draws in which color, or null before database update 024.
export async function readSatellite(client, sessionId) {
  const { data, error } = await client.rpc('satellite_map', { p_session: sessionId });
  if (lootMissing(error)) return null;
  if (error) throw error;
  return { key: data.key || null, people: data.people || [] };
}

export const STROKE = 'id, created_by, thickness, zoom, points';

// The server sends at most 1,000 rows at a time.
export async function readStrokes(client, sessionId, table = 'satellite_strokes') {
  const rows = [];
  for (;;) {
    const query = client.from(table).select(STROKE).eq('session_id', sessionId).order('id').limit(1000);
    const { data, error } = await (rows.length ? query.gt('id', rows.at(-1).id) : query);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

// Where the view opens when it is switched on: at the newest ink, or the whole world.
export async function firstView(client, sessionId) {
  const { data } = await client.from('satellite_strokes').select(STROKE)
    .eq('session_id', sessionId).order('created_at', { ascending: false }).limit(1);
  const last = data?.[0];
  return readable(last) ? { lat: last.points[0][0], lng: last.points[0][1], zoom: last.zoom } : { lat: 25, lng: 0, zoom: 2 };
}
