// The numbers that change during play, and changes to them that can travel from the DM to
// the player's phone. Keep src/tracks identical in the player and DM apps.
//
// Values: { health: [0, 1, ...], willpower: 4, ... }. A box track counts what is available.
// A change holds only what changed, { health: { 1: 2 }, willpower: 3 }, so whatever the
// player marks elsewhere meanwhile is kept, and taking it in twice changes nothing.
const human = ['Bruised', 'Hurt −1', 'Injured −1', 'Wounded −2', 'Mauled −2', 'Crippled −5', 'Incapacitated'];
const beyond = ['Broken/Scorched', 'Crushed/Burned', 'Dismembered/Incinerated', 'Pulverized/Cremated', 'Dust/Ash'];
const health = (names, marks, label = 'Health') => ({ label, names, marks });
const boxes = (label, rating, field) => ({ label, rating, field });
const count = (label) => ({ label, max: 10 });

const three = ['unmarked', 'bashing', 'lethal', 'aggravated'], two = ['unmarked', 'wounded', 'aggravated'];
const editions = {
  'mage-ascension-2e': {
    health: health(human, ['unmarked', 'temporary', 'permanent']), willpower: boxes('Willpower', 'willpower', 'willBoxes'),
    quintessence: count('Quintessence'), paradox: count('Paradox'),
  },
  'mummy-the-resurrection': {
    health: health([...human, ...beyond], three), willpower: boxes('Willpower', 'willpower', 'willBoxes'), sekhem: boxes('Sekhem', 'sekhem', 'sekhemBoxes'),
  },
  'werewolf-the-apocalypse-2e': {
    health: health(human, three), rage: boxes('Rage', 'rage', 'rageBoxes'), gnosis: boxes('Gnosis', 'gnosis', 'gnosisBoxes'),
    willpower: boxes('Willpower', 'willpower', 'willpowerBoxes'),
  },
  'changeling-the-dreaming-2e': {
    health: health(human, two), chimerical: health(human, two, 'Chimerical health'), glamour: boxes('Glamour', 'glamour', 'glamourBoxes'),
    willpower: boxes('Willpower', 'willpower', 'willpowerBoxes'), temporaryBanality: count('Temporary Banality'),
  },
};
// The tracks of an edition, or none for a sheet that can only be looked at.
export const tracksOf = (edition) => (Object.hasOwn(editions, edition) ? editions[edition] : {});

const whole = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
const clamp = (n, max) => Math.min(max, Math.max(0, n));

// The health levels in the order they are lost: [place in the list, name]. A changeling's
// extra Bruised levels are stored after the printed ones and come first.
export function levelsOf(sheet, track) {
  const extra = Array.from({ length: sheet.extraBruised || 0 }, (_, i) => [track.names.length + i, 'Extra Bruised']);
  return [...extra, ...track.names.map((name, i) => [i, name])];
}

const top = (sheet, track) => track.max ?? sheet[track.rating];
const available = (sheet, track) => sheet[track.rating] - sheet[track.field].slice(0, sheet[track.rating]).filter((v) => v === 2).length;
export const limitOf = (edition, sheet, key) => top(sheet, tracksOf(edition)[key]);

export function readTracks(edition, sheet) {
  return Object.fromEntries(Object.entries(tracksOf(edition)).map(([key, track]) =>
    [key, track.names ? sheet[key].slice() : track.field ? available(sheet, track) : sheet[key]]));
}

export function diffValues(before, after) {
  const patch = {};
  for (const [key, now] of Object.entries(after)) {
    if (!Array.isArray(now)) { if (now !== before[key]) patch[key] = now; continue; }
    const changed = now.flatMap((v, i) => (v === before[key]?.[i] ? [] : [[i, v]]));
    if (changed.length) patch[key] = Object.fromEntries(changed);
  }
  return patch;
}

export const isEmptyChange = (patch) => !Object.keys(patch).length;

export function joinChanges(first, second) {
  const joined = { ...first };
  for (const [key, v] of Object.entries(second)) joined[key] = v && typeof v === 'object' ? { ...first[key], ...v } : v;
  return joined;
}

export function applyToValues(values, patch) {
  const next = { ...values };
  for (const [key, v] of Object.entries(patch)) {
    if (Array.isArray(next[key])) next[key] = next[key].map((old, i) => v?.[i] ?? old);
    else if (key in next) next[key] = v;
  }
  return next;
}

// Spends from the end and gives back from the start, as players tick them.
function setAvailable(list, rating, target) {
  const next = list.map((v, i) => (i < rating && v !== 2 ? 1 : v));
  let left = next.slice(0, rating).filter((v) => v === 1).length;
  for (; left > target; left--) next[next.slice(0, rating).lastIndexOf(1)] = 2;
  for (; left < target; left++) next[next.indexOf(2)] = 1;
  return next;
}

// The 2nd Edition combat page keeps the kind of every wound beside the marks.
function withWounds(sheet, marks) {
  const { combat } = sheet;
  if (!combat) return { ...sheet, health: marks };
  const wounds = marks.map((v, i) => (v ? combat.wounds?.[i] || 'Normal' : ''));
  return { ...sheet, health: marks, combat: { ...combat, wounds, dead: combat.dead && marks.every(Boolean),
    treated: Math.min(combat.treated, marks.findLastIndex(Boolean) + 1) } };
}

// Puts a change onto a sheet. Anything unknown or out of range is left out.
export function applyChange(edition, sheet, patch) {
  let next = sheet;
  for (const [key, track] of Object.entries(tracksOf(edition))) {
    if (!patch || typeof patch !== 'object' || !Object.hasOwn(patch, key)) continue;
    const value = patch[key];
    if (track.names) {
      const marks = next[key].map((old, i) => (whole(value?.[i], track.marks.length - 1) ? value[i] : old));
      next = key === 'health' ? withWounds(next, marks) : { ...next, [key]: marks };
    } else if (Number.isInteger(value)) {
      const target = clamp(value, top(next, track));
      next = { ...next, ...(track.field ? { [track.field]: setAvailable(next[track.field], next[track.rating], target) } : { [key]: target }) };
    }
  }
  return next;
}

// One more or one less level of damage, or undefined when there is none to change.
export function hurt(marks, levels) {
  const free = levels.find(([i]) => !marks[i]);
  return free && marks.map((v, i) => (i === free[0] ? 1 : v));
}
export function mend(marks, levels) {
  const last = levels.findLast(([i]) => marks[i]);
  return last && marks.map((v, i) => (i === last[0] ? 0 : v));
}
export const condition = (marks, levels) => levels.findLast(([i]) => marks[i])?.[1] || 'Unhurt';

// What a change comes to in words, for the player's phone.
export function describeChange(edition, sheet, patch) {
  const now = readTracks(edition, sheet);
  return Object.entries(tracksOf(edition)).filter(([key]) => Object.hasOwn(patch, key))
    .map(([key, track]) => track.label + ': ' + (track.names ? condition(now[key], levelsOf(sheet, track)) : now[key])).join(' · ');
}
