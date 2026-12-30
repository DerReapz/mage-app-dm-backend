// What is written about the people on the charts: a biography, and a log of interactions
// and events. A player's own are on their sheet, in `notes` beside the chart's members and
// connections: [{ name, bio, log: [{ id, at, text }] }]. They belong to a name, as people do
// on the relationship map. Keep src/cabal identical in the player and DM apps.
export const nameKey = name => String(name || '').trim().toLowerCase();
export const longestBio = 8000, longestEntry = 4000;
const blank = { bio: '', log: [] };
const text = (value, longest) => typeof value === 'string' ? value.slice(0, longest) : '';

export function listNotes(chart) {
  const found = new Map();
  for (const note of Array.isArray(chart?.notes) ? chart.notes : []) {
    const key = nameKey(note?.name);
    if (typeof note?.name !== 'string' || !key || found.has(key)) continue;
    found.set(key, { name: note.name.trim(), bio: text(note.bio, longestBio), log: (Array.isArray(note.log) ? note.log : [])
      .filter(e => typeof e?.id === 'string' && typeof e.text === 'string')
      .map(e => ({ id: e.id, at: text(e.at, 40), text: text(e.text, longestEntry) })) });
  }
  return [...found.values()];
}

export function notesOn(chart, name) {
  const { bio, log } = listNotes(chart).find(n => nameKey(n.name) === nameKey(name)) || blank;
  return { bio, log };
}

export function changeNotes(chart, name, fn) {
  const all = listNotes(chart), i = all.findIndex(n => nameKey(n.name) === nameKey(name));
  const { bio, log } = fn(i < 0 ? blank : { bio: all[i].bio, log: all[i].log });
  const next = { name: i < 0 ? name.trim() : all[i].name, bio, log };
  if (i < 0) all.push(next); else all[i] = next;
  return { ...chart, notes: all.filter(n => n.bio.trim() || n.log.length) };
}

export const joinNotes = (a, b) => ({ bio: [...new Set([a.bio, b.bio])].filter(t => t.trim()).join('\n\n').slice(0, longestBio),
  log: [...a.log, ...b.log.filter(e => !a.log.some(x => x.id === e.id))] });

// When someone on the chart gets another name, what is written about them follows.
export function followNames(chart, before) {
  const now = new Set(chart.members.map(m => nameKey(m.name)));
  const names = new Map((Array.isArray(before) ? before : []).map(m => [m?.id, m?.name]));
  for (const { id, name } of chart.members) {
    const old = names.get(id), notes = old && !now.has(nameKey(old)) && listNotes(chart).some(n => nameKey(n.name) === nameKey(old));
    if (!notes) continue;
    const moving = notesOn(chart, old);
    chart = changeNotes(changeNotes(chart, old, () => blank), name, there => joinNotes(there, moving));
  }
  return chart;
}

const asText = note => JSON.stringify(note ? [note.name, note.bio, note.log] : null);
const byKey = chart => new Map(listNotes(chart).map(n => [nameKey(n.name), n]));
export function sameNotes(a, b) {
  const old = byKey(a), now = byKey(b);
  return old.size === now.size && [...now].every(([key, note]) => asText(note) === asText(old.get(key)));
}

// Brings what changed between two saved charts into one with unsaved edits.
export function adoptNotes(chart, before, after) {
  if (sameNotes(before, after)) return chart;
  const old = byKey(before), now = byKey(after), all = byKey(chart);
  for (const key of new Set([...old.keys(), ...now.keys()])) {
    if (asText(old.get(key)) === asText(now.get(key))) continue;
    if (now.has(key)) all.set(key, now.get(key)); else all.delete(key);
  }
  return { ...chart, notes: [...all.values()] };
}
