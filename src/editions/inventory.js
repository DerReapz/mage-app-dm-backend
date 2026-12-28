// Preserve positional slots for PDF rows and older character backups.
export function moveItem(sheet, from, index) {
  if (from !== 'gearCarried' && from !== 'equipmentOwned') return sheet;
  const to = from === 'gearCarried' ? 'equipmentOwned' : 'gearCarried';
  const item = sheet[from][index];
  if (!Number.isInteger(index) || typeof item !== 'string' || !item.trim()) return sheet;

  const source = sheet[from].slice();
  const target = sheet[to].slice();
  const empty = target.findIndex(value => value === '' || value == null);
  target[empty < 0 ? target.length : empty] = item;
  source[index] = '';
  return { ...sheet, [from]: source, [to]: target };
}

// Keep legacy single-item strings readable. Only a leading "N × " denotes a stack.
export function readStack(raw) {
  const match = /^([1-9][0-9]{0,5}) × (.+)$/s.exec(raw);
  return match ? { quantity: Number(match[1]), name: match[2] } : { quantity: 1, name: raw };
}
