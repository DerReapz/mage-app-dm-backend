// Where the boxes of a chart float. Places are in pixels at 100% zoom, around a middle
// of 0,0 and without an edge. Keep src/cabal identical in the player and DM apps.
const buffer = 28;
export const widest = 200;
export const shortLabel = label => label.length > 24 ? label.slice(0, 23) + '…' : label;

// The size of a box that is not on the screen to be measured.
export const boxSize = name => ({ w: Math.min(widest, 26 + 8.5 * name.length), h: 44 });

const pairKey = (a, b) => a < b ? a + '\n' + b : b + '\n' + a;
// Connected people stay far enough apart for the words on their line to be read.
export function roomFor(edges) {
  const rooms = new Map();
  for (const e of edges) if (e.label) rooms.set(pairKey(e.from, e.to), { x: 7.5 * shortLabel(e.label).length + 24, y: 42 });
  return rooms;
}

// Moves boxes ({ id, x, y, w, h }) that are too close a `share` of the way apart. The
// `held` box stays where it is. Returns the farthest that any box still had to go.
export function repel(boxes, rooms, share = 1, held) {
  let most = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const dx = b.x - a.x, dy = b.y - a.y;
    const wide = (a.w + b.w) / 2, tall = (a.h + b.h) / 2;
    if (Math.abs(dx) >= wide + widest || Math.abs(dy) >= tall + 42) continue;
    const room = rooms.get(pairKey(a.id, b.id));
    const x = wide + Math.max(buffer, room?.x || 0), y = tall + (room?.y || buffer);
    const gone = Math.max(Math.abs(dx) / x, Math.abs(dy) / y);
    if (gone >= 1) continue;
    most = Math.max(most, Math.min(x - Math.abs(dx), y - Math.abs(dy)));
    // They part along the line between them, less sideways because boxes are wide and phones
    // are tall. In the same place, each pair has its own way.
    const by = gone > .02 ? (1 / gone - 1) * share : 0;
    const px = (by ? dx * by : Math.cos(i + j * 2.4) * x * share) / 2, py = by ? dy * by : Math.sin(i + j * 2.4) * y * share;
    if (a.id === held) { b.x += px; b.y += py; }
    else if (b.id === held) { a.x -= px; a.y -= py; }
    else { a.x -= px / 2; a.y -= py / 2; b.x += px / 2; b.y += py / 2; }
  }
  return most;
}

export function separate(boxes, rooms) {
  for (let round = 0; round < 500 && repel(boxes, rooms) > .5; round++);
  return boxes;
}

// The free place nearest to the middle of these boxes.
export function freeSpot(boxes, name) {
  if (!boxes.length) return { x: 0, y: 0 };
  const size = boxSize(name);
  const middle = axis => boxes.reduce((sum, b) => sum + b[axis], 0) / boxes.length;
  const x = middle('x'), y = middle('y');
  for (let i = 0; ; i++) {
    const spot = { x: x + 16 * Math.sqrt(i) * Math.cos(i * 2.4), y: y + 16 * Math.sqrt(i) * Math.sin(i * 2.4) };
    if (boxes.every(b => Math.abs(b.x - spot.x) >= (b.w + size.w) / 2 + buffer || Math.abs(b.y - spot.y) >= (b.h + size.h) / 2 + buffer)) return spot;
  }
}

// The view ({ x, y, z }: where 0,0 is in the frame, and the zoom) that shows every box.
export function fitView(boxes, width, height) {
  if (!boxes.length) return { x: width / 2, y: height / 2, z: 1 };
  const left = Math.min(...boxes.map(b => b.x - b.w / 2)), right = Math.max(...boxes.map(b => b.x + b.w / 2));
  const top = Math.min(...boxes.map(b => b.y - b.h / 2)), bottom = Math.max(...boxes.map(b => b.y + b.h / 2));
  const z = Math.max(.02, Math.min(1, (width - 32) / (right - left), (height - 32) / (bottom - top)));
  return { x: width / 2 - (left + right) / 2 * z, y: height / 2 - (top + bottom) / 2 * z, z };
}

// Zooms so that what is under the point x,y of the frame stays under it.
export function zoomAt(view, z, x, y) {
  const by = z / view.z;
  return { x: x - (x - view.x) * by, y: y - (y - view.y) * by, z };
}
