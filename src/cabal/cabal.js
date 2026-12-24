// Members and connections of a Cabal chart, and changes to them that can travel
// between the player's phone and the DM's. Keep src/cabal identical in the player
// and DM apps.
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

export const minZoom = .25;

// The zoom at which this many members fit side by side. Six fit at full size.
export function fitZoom(count) {
  return Math.min(1, Math.max(minZoom, Math.sqrt(6 / Math.max(1, count))));
}

export function clampZoom(zoom) {
  return Math.min(1, Math.max(minZoom, zoom));
}

export function freePosition(members) {
  if (members.length < 6) {
    const angle = members.length * 2.4;
    return { x: 50 + 44 * Math.cos(angle), y: 50 + 44 * Math.sin(angle) };
  }
  // A larger chart fills up from its widest gap.
  let best, widest = -1;
  for (let y = 5; y <= 95; y += 5) for (let x = 5; x <= 95; x += 5) {
    const gap = Math.min(...members.map(m => Math.hypot(m.x - x, m.y - y)));
    if (gap > widest) { widest = gap; best = { x, y }; }
  }
  return best;
}

const memberFields = ['name', 'x', 'y'], linkFields = ['from', 'to', 'label'];
const known = list => new Map((Array.isArray(list) ? list : []).filter(item => typeof item?.id === 'string').map(item => [item.id, item]));

function changes(before, after, fields) {
  const old = known(before), found = {};
  for (const item of after) {
    const was = old.get(item.id);
    old.delete(item.id);
    const changed = fields.filter(key => !was || was[key] !== item[key]);
    if (changed.length) found[item.id] = Object.fromEntries(changed.map(key => [key, item[key]]));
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
    typeof m.name === 'string' && m.name.trim() && m.name.length <= 80 && Number.isFinite(m.x) && Number.isFinite(m.y))
    .map(m => m.x < 0 || m.x > 100 || m.y < 0 || m.y > 100 ? { ...m, ...position(m.x, m.y) } : m);
  const present = new Set(members.map(m => m.id));
  const links = [];
  for (const l of patched(chart?.links, patch?.links, linkFields, l =>
    typeof l.label === 'string' && typeof l.from === 'string' && typeof l.to === 'string')) {
    if (present.has(l.from) && present.has(l.to) && !connected(links, l.from, l.to)) links.push(l);
  }
  return { ...chart, members, links };
}

export const sameChart = (a, b) => isEmptyPatch(diffChart(a || emptyChart, b || emptyChart));
