// The order of a fight. Everyone in it is { id, name, initiative, out }, where initiative is null
// until the DM has entered one, and `out` is someone who is defeated.
export const START = { round: 1, turn: null };

// "Thug" becomes "Thug 2" beside another one, and a copy of "Thug 2" becomes "Thug 3".
export function nextName(name, names) {
  const base = name.trim().replace(/ \d+$/, '');
  const numbers = names.map((n) => n.trim()).filter((n) => n === base || (n.startsWith(base + ' ') && /^\d+$/.test(n.slice(base.length + 1))))
    .map((n) => Number(n.slice(base.length + 1)) || 1);
  return numbers.length ? `${base} ${Math.max(...numbers) + 1}` : name.trim();
}

// Highest first, and those without an initiative last.
export const inOrder = (everyone) => everyone.slice().sort((a, b) =>
  (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity) || a.name.localeCompare(b.name, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1));

// Whose turn can come. Until somebody has an initiative, everybody's can.
export function acting(everyone) {
  const able = inOrder(everyone).filter((e) => !e.out), placed = able.filter((e) => e.initiative !== null);
  return placed.length ? placed : able;
}

// The next turn, or with way = -1 the one before. A new round begins after the last one.
export function step(everyone, { round, turn }, way = 1) {
  const line = acting(everyone);
  if (!line.length) return { round, turn: null };
  let at = line.findIndex((e) => e.id === turn);
  if (at < 0) {
    // Nobody's turn yet, or they are out. Then it goes on from the place they had.
    const all = inOrder(everyone), gone = all.findIndex((e) => e.id === turn);
    if (gone < 0) return way < 0 ? { round, turn: null } : { round, turn: line[0].id };
    const after = line.findIndex((e) => all.indexOf(e) > gone);
    at = (after < 0 ? line.length : after) - (way > 0 ? 1 : 0);
  }
  const next = at + way;
  if (next >= line.length) return { round: round + 1, turn: line[0].id };
  if (next < 0) return round > 1 ? { round: round - 1, turn: line.at(-1).id } : { round, turn: null };
  return { round, turn: line[next].id };
}

// The parts of the list. Until the fight starts everyone keeps their place, so that nothing moves while the
// DM enters initiatives. After that it is the turn order, with those who get no turn below it.
export function groups(everyone, started) {
  const inFight = everyone.filter((e) => !e.out), out = inOrder(everyone).filter((e) => e.out);
  if (!started) return { turns: inFight, waiting: [], out };
  const turns = acting(everyone);
  return { turns, waiting: inOrder(inFight).filter((e) => !turns.includes(e)), out };
}

// What the players may see of a fight: who acts in which order, by name, and nothing else about anybody.
export const shown = (everyone, { round, turn }) => (turn ? { round, turn, line: acting(everyone).map(({ id, name, player }) => ({ id, name, ...(player && { player: player.player_id }) })) }
  : { round: 1, turn: null, line: [] });
