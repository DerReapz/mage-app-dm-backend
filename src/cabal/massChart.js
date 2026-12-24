// Joins the Cabal charts of a chronicle into one relationship map. People with the
// same name are one person. Keep src/cabal identical in the player and DM apps.
import { emptyChart } from './cabal.js';
import { boxSize, roomFor, separate } from './web.js';

const nameKey = name => String(name || '').trim().toLowerCase();
export const pcId = character => character.id + '/';

// Lists everyone in every chart, with the choices that decide what players see.
// characters: [{ id, name, chart }], shown: a Set of character.id + '/' + item.
export function gather(characters, shown) {
  const people = [], links = [];
  for (const c of characters) {
    const { members, links: lines } = { ...emptyChart, ...c.chart };
    const visible = item => shown.has(c.id + '/' + item);
    people.push({ id: pcId(c), name: c.name, pc: true, owner: c.id, item: '', shown: visible('') });
    for (const m of members) people.push({ id: c.id + '/' + m.id, name: m.name, owner: c.id, item: m.id, shown: visible(m.id) });
    for (const l of lines) links.push({ id: c.id + '/-/' + l.id, from: c.id + '/' + l.from, to: c.id + '/' + l.to,
      label: l.label, owner: c.id, item: l.id, shown: visible(l.id) && visible(l.from) && visible(l.to) });
    // One line from the character to each group in their chart that they are not part of.
    const own = members.filter(m => nameKey(m.name) === nameKey(c.name)).map(m => m.id);
    const reached = new Set(own);
    const spread = id => {
      const todo = [id];
      while (todo.length) {
        const at = todo.pop();
        for (const l of lines) for (const [a, b] of [[l.from, l.to], [l.to, l.from]]) {
          if (a === at && !reached.has(b)) { reached.add(b); todo.push(b); }
        }
      }
    };
    own.forEach(spread);
    for (const m of members) {
      const item = '>' + m.id;
      if (own.includes(m.id) || (reached.has(m.id) && !visible(item))) continue;
      if (!reached.has(m.id)) { reached.add(m.id); spread(m.id); }
      links.push({ id: c.id + '/-/' + item, from: pcId(c), to: c.id + '/' + m.id, label: '', owner: c.id, item,
        shown: visible(item) && visible('') && visible(m.id) });
    }
  }
  return { people, links };
}

// → { nodes: [{ id, name, pc, shown, parts }], edges: [{ id, from, to, label, shown, parts }] }
export function joinCharts({ people, links }) {
  const nodes = [], home = new Map(), byName = new Map();
  const put = (person, node) => {
    node.parts.push(person);
    node.shown ||= !!person.shown;
    home.set(person.id, node.id);
  };
  const own = new Map();
  for (const person of people.filter(p => p.pc)) {
    const key = nameKey(person.name);
    const node = { id: 'pc:' + person.id, name: person.name, pc: true, shown: false, parts: [] };
    put(person, node);
    nodes.push(node);
    if (person.owner) own.set(person.owner + '/' + key, node);
    // Two characters of the same name stay two people, and nobody else is taken for them.
    byName.set(key, byName.has(key) ? null : node);
  }
  for (const person of people.filter(p => !p.pc)) {
    const key = nameKey(person.name);
    let node = own.get(person.owner + '/' + key) || byName.get(key);
    if (!node) {
      node = byName.get('npc:' + key) || { id: 'npc:' + key, name: person.name.trim(), pc: false, shown: false, parts: [] };
      if (!node.parts.length) nodes.push(node);
      byName.set('npc:' + key, node);
      // Of several spellings, the same one wins on every phone.
      if (person.name.trim() < node.name) node.name = person.name.trim();
    }
    put(person, node);
  }
  const edges = new Map();
  for (const link of links) {
    const [from, to] = [home.get(link.from), home.get(link.to)].sort();
    if (!from || !to || from === to) continue;
    const id = JSON.stringify([from, to, nameKey(link.label)]);
    if (!edges.has(id)) edges.set(id, { id, from, to, label: link.label, shown: false, parts: [] });
    const edge = edges.get(id);
    edge.parts.push(link);
    edge.shown ||= !!link.shown;
  }
  // A plain line adds nothing beside one that says what the two are to each other.
  const named = new Set([...edges.values()].filter(e => e.label).map(e => e.from + '\n' + e.to));
  return { nodes, edges: [...edges.values()].filter(e => e.label || !named.has(e.from + '\n' + e.to)) };
}

// Everything a choice covers. Showing a connection shows the people at both ends.
export function partsOf(choice, { nodes }) {
  const parts = choice.parts.map(p => [p.owner, p.item]);
  if (choice.from) for (const link of choice.parts) {
    for (const node of nodes) for (const p of node.parts) if (p.id === link.from || p.id === link.to) parts.push([p.owner, p.item]);
  }
  return parts;
}

// Places people so that connected ones sit close together. People who were on the map
// before keep their place, so a small change does not shuffle everyone.
export function arrange({ nodes, edges }, before = new Map()) {
  const spots = new Map();
  const pcs = nodes.filter(n => n.pc).length || 1;
  const gap = 150, wide = gap * Math.sqrt(Math.max(4, nodes.length));
  let turn = 0, other = 0;
  const near = new Map(nodes.map(n => [n.id, []]));
  for (const e of edges) { near.get(e.from).push(e.to); near.get(e.to).push(e.from); }
  for (const n of [...nodes].sort((a, b) => b.pc - a.pc)) {
    if (before.has(n.id)) { spots.set(n.id, { ...before.get(n.id) }); continue; }
    const friend = near.get(n.id).map(id => spots.get(id)).find(Boolean);
    const angle = n.pc ? turn++ / pcs * 2 * Math.PI : ++other * 2.4;
    const reach = n.pc ? wide * .4 : friend ? gap : wide * .5;
    const middle = !n.pc && friend || { x: 0, y: 0 };
    spots.set(n.id, { x: middle.x + reach * Math.cos(angle), y: middle.y + reach * Math.sin(angle) });
  }
  const list = nodes.map(n => spots.get(n.id));
  const pull = [...new Set(edges.map(e => e.from + '\n' + e.to))].map(k => k.split('\n').map(id => spots.get(id)));
  // With most people known, only the newcomers look for a place.
  const settled = nodes.filter(n => before.has(n.id)).length > nodes.length / 2;
  const rounds = settled ? 0 : list.length > 150 ? 120 : 300;
  for (let round = 0; round < rounds; round++) {
    const heat = gap / 2 * (1 - round / rounds);
    const force = new Map(list.map(p => [p, { x: -p.x * .03, y: -p.y * .03 }]));
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = a.x - b.x || i - j, dy = a.y - b.y || 1;
      const push = gap * gap / (dx * dx + dy * dy);
      force.get(a).x += dx * push; force.get(a).y += dy * push;
      force.get(b).x -= dx * push; force.get(b).y -= dy * push;
    }
    for (const [a, b] of pull) {
      const dx = a.x - b.x, dy = a.y - b.y, tug = Math.hypot(dx, dy) / gap * .25;
      force.get(a).x -= dx * tug; force.get(a).y -= dy * tug;
      force.get(b).x += dx * tug; force.get(b).y += dy * tug;
    }
    for (const p of list) {
      const f = force.get(p), size = Math.hypot(f.x, f.y) || 1, step = Math.min(size, heat);
      p.x += f.x / size * step;
      p.y += f.y / size * step;
    }
  }
  if (!settled && list.length > 1) for (const [axis, size] of [['x', wide], ['y', wide * 1.3]]) {
    const low = Math.min(...list.map(p => p[axis])), span = Math.max(...list.map(p => p[axis])) - low;
    for (const p of list) p[axis] = span < 1 ? 0 : ((p[axis] - low) / span - .5) * size;
  }
  if (!settled) for (const box of separate(nodes.map(n => ({ id: n.id, ...spots.get(n.id), ...boxSize(n.name) })), roomFor(edges))) {
    spots.set(box.id, { x: box.x, y: box.y });
  }
  return spots;
}
