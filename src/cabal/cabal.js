// Members and connections of a Cabal chart, and changes to them that can travel
// between the player's phone and the DM's. Keep src/cabal identical in the player
// and DM apps.
import { followNames } from './notes.js';

export const emptyChart = { members: [], links: [] };

// For the .history-iv element around a chart.
export const chartColours = G => ({ '--accent': G.gold, '--ink': G.text, '--base': G.surface,
  '--line': G.border, '--dim': G.textDim, color: G.text });

export function disconnectMember(chart, id) {
  return {
    ...chart,
    members: chart.members.filter(m => m.id !== id),
    links: chart.links.filter(l => l.from !== id && l.to !== id),
  };
}

export function connected(links, a, b) {
  return a === b || links.some(l => (l.from === a && l.to === b) || (l.from === b && l.to === a));
}

export function position(x, y) {
  return { x: Math.min(100, Math.max(0, x)), y: Math.min(100, Math.max(0, y)) };
}

// A place on the endless web is kept as wx and wy. Beside it stay the x and y, 0 to 100,
// that versions before 2.4.4 and the printed sheet use.
const across = 3, down = 4, far = 1e5;
const tenth = n => Math.round(Math.min(far, Math.max(-far, n)) * 10) / 10 + 0;

export function placeAt({ x, y }) {
  const wx = tenth(x), wy = tenth(y);
  return { ...position(50 + wx / across, 50 + wy / down), wx, wy };
}

export function placeOf(member) {
  const old = position(50 + member.wx / across, 50 + member.wy / down);
  // Where the two disagree, an earlier version moved the member since.
  const pick = (w, was, now, scale) => Number.isFinite(w) && Math.abs(was - now) < .01 ? w : (now - 50) * scale;
  return { x: pick(member.wx, old.x, member.x, across), y: pick(member.wy, old.y, member.y, down) };
}

// Members with an x and y, 0 to 100, for a small drawing of the whole chart.
export function onPaper(members) {
  const places = members.map(placeOf);
  const squeeze = (axis, scale) => {
    const all = places.map(p => p[axis] / scale + 50), low = Math.min(0, ...all), high = Math.max(100, ...all);
    return n => (n / scale + 50 - low) / (high - low) * 100;
  };
  const x = squeeze('x', across), y = squeeze('y', down);
  return members.map((m, i) => ({ ...m, x: x(places[i].x), y: y(places[i].y) }));
}

const memberFields = ['name', 'x', 'y', 'wx', 'wy'], linkFields = ['from', 'to', 'label'];
const known = list => new Map((Array.isArray(list) ? list : []).filter(item => typeof item?.id === 'string').map(item => [item.id, item]));

function changes(before, after, fields) {
  const old = known(before), found = {};
  for (const item of after) {
    const was = old.get(item.id);
    old.delete(item.id);
    const changed = fields.filter(key => item[key] !== undefined && was?.[key] !== item[key]);
    if (changed.length || !was) found[item.id] = Object.fromEntries(changed.map(key => [key, item[key]]));
  }
  for (const id of old.keys()) found[id] = null;
  return found;
}

// What it takes to turn one chart into the other: { members, links }, each by id,
// holding the fields that changed, or null for something removed.
export function diffChart(before, after) {
  return { members: changes(before.members, after.members, memberFields), links: changes(before.links, after.links, linkFields) };
}

export const isEmptyPatch = patch => !Object.keys(patch.members).length && !Object.keys(patch.links).length;

export function joinPatches(first, second) {
  const join = (a, b) => {
    const joined = { ...a };
    for (const [id, item] of Object.entries(b)) joined[id] = item && { ...a[id], ...item };
    return joined;
  };
  return { members: join(first.members, second.members), links: join(first.links, second.links) };
}

function patched(list, patch, fields, valid) {
  const items = known(list);
  for (const [id, change] of Object.entries(patch && typeof patch === 'object' ? patch : {})) {
    if (change === null) { items.delete(id); continue; }
    const was = items.get(id), item = { ...was, id };
    for (const key of fields) if (Object.hasOwn(Object(change), key)) item[key] = change[key];
    // Something moved or renamed here but removed there stays removed.
    if (valid(item)) items.set(id, item);
  }
  return [...items.values()];
}

// Applying the same patch again changes nothing, and fields it does not mention
// keep the other person's changes.
export function applyPatch(chart, patch) {
  const members = patched(chart?.members, patch?.members, memberFields, m =>
    typeof m.name === 'string' && m.name.trim() && m.name.length <= 80 && Number.isFinite(m.x) && Number.isFinite(m.y)
    && [m.wx, m.wy].every(n => n === undefined || Number.isFinite(n)))
    .map(m => m.x < 0 || m.x > 100 || m.y < 0 || m.y > 100 ? { ...m, ...position(m.x, m.y) } : m);
  const present = new Set(members.map(m => m.id));
  const links = [];
  for (const l of patched(chart?.links, patch?.links, linkFields, l =>
    typeof l.label === 'string' && typeof l.from === 'string' && typeof l.to === 'string')) {
    if (present.has(l.from) && present.has(l.to) && !connected(links, l.from, l.to)) links.push(l);
  }
  return followNames({ ...chart, members, links }, chart?.members);
}

export const sameChart = (a, b) => isEmptyPatch(diffChart(a || emptyChart, b || emptyChart));
