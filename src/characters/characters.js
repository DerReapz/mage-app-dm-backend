import { describeCharacter } from '../lib/characterEdition.js';
import { applyChange, diffValues, limitOf, readTracks, tracksOf } from '../tracks/tracks.js';

// By name, because the roster itself moves whoever changed last to the front.
export const byName = (rows) => rows.slice().sort((a, b) =>
  String(describeCharacter(a).name).localeCompare(String(describeCharacter(b).name)) || (a.id < b.id ? -1 : 1));

// Every change reads all characters again. Those that are the same stay the same
// object, so that only the sheet of whoever saved is drawn again.
export function keepSame(before, after) {
  const known = new Map(before.map((row) => [row.id, row]));
  return after.map((row) => {
    const old = known.get(row.id);
    return old && JSON.stringify(old) === JSON.stringify(row) ? old : row;
  });
}

// The sheet with the DM's changes that wait for the player's app.
export const withValues = (row, values) => (values
  ? applyChange(row.edition_id, row.sheet, diffValues(readTracks(row.edition_id, row.sheet), values)) : row.sheet);

// The characters are read again at every change, and the answers can arrive in another order.
// One that is older than what is shown is left out.
export function answerOrder() {
  let asked = 0, shown = 0, used = 0;
  return {
    ask: () => ++asked,
    use: (n) => n >= shown && !!(shown = used = n),
    newest: (n) => n === asked,
    busy: () => used < asked,
    forget: () => { shown = asked + 1; }, // whatever was asked until now
  };
}

// What a page has left over, as [field, text]. A damaged sheet can have something else than text there.
export const asText = (left) => left.map(([field, value]) => [field, typeof value === 'string' ? value : JSON.stringify(value) ?? '']);

const short = { willpower: 'Will', quintessence: 'Quint', temporaryBanality: 'Banality' };

// The numbers in the header of a character, as [name, value]. Health is shown in words beside them.
export function pools(row, values) {
  if (!describeCharacter(row).supported) return [];
  const tracks = Object.entries(tracksOf(row.edition_id)).filter(([key, track]) => !track.names && Number.isInteger(row.sheet[track.rating || key]));
  const now = tracks.length ? values || readTracks(row.edition_id, row.sheet) : {};
  return tracks.sort(([a], [b]) => (b === 'willpower') - (a === 'willpower')).map(([key, track]) =>
    [short[key] || track.label, now[key] + (track.field ? '/' + limitOf(row.edition_id, row.sheet, key) : '')]);
}
