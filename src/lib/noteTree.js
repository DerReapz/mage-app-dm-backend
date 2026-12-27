// Notes as a tree. Rows are { subject, kind, title, parent, position, removed }, and
// `parent` is the subject of the folder or note it is under, or null at the top level.
// Keep this file identical in the player and DM apps.

const order = (a, b) => a.position - b.position || (a.subject < b.subject ? -1 : 1);

// Rows whose parent is missing or removed come to the top level, and so do rows that two
// devices put into each other, so that nothing is ever out of reach.
export function arrange(rows) {
  const byId = new Map(rows.filter((r) => !r.removed).map((r) => [r.subject, { ...r, parent: r.parent ?? null, children: [] }]));
  const above = (row) => (row.parent === null ? null : byId.get(row.parent) || null);
  const loops = (row) => {
    const seen = new Set();
    for (let up = above(row); up && !seen.has(up); up = above(up)) { if (up === row) return true; seen.add(up); }
    return false;
  };
  const top = [], looping = new Set([...byId.values()].filter(loops));
  for (const row of byId.values()) {
    const up = looping.has(row) ? null : above(row);
    (up ? up.children : top).push(row);
  }
  for (const row of byId.values()) { row.children.sort(order); for (const child of row.children) child.parent = row.subject; }
  for (const row of top) row.parent = null;
  return top.sort(order);
}

// Every row from top to bottom, with how deep it is.
export const flatten = (tree, depth = 0) => tree.flatMap((row) => [{ ...row, depth }, ...flatten(row.children, depth + 1)]);

// Whether `subject` is `inside` or somewhere in it.
export function within(tree, inside, subject) {
  const row = flatten(tree).find((r) => r.subject === inside);
  return !!row && flatten([row]).some((r) => r.subject === subject);
}

// What changes when a row goes into `parent`, in front of the row `before` or at the end.
// Usually only that row, unless there is no number left between its neighbours.
export function move(tree, subject, parent, before = null) {
  if (parent !== null && within(tree, subject, parent)) return {};
  const all = flatten(tree), siblings = (parent === null ? tree : all.find((r) => r.subject === parent)?.children || []).filter((r) => r.subject !== subject);
  const found = siblings.findIndex((r) => r.subject === before), at = found < 0 ? siblings.length : found;
  const low = siblings[at - 1]?.position, high = siblings[at]?.position;
  const position = low === undefined ? (high === undefined ? 0 : high - 1) : high === undefined ? low + 1 : (low + high) / 2;
  if ((low === undefined || low < position) && (high === undefined || position < high)) return { [subject]: { parent, position } };
  const line = siblings.map((r) => r.subject);
  line.splice(at, 0, subject);
  return Object.fromEntries(line.map((id, i) => [id, { parent, position: i }]));
}
