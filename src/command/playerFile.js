// What the command centre shows of a character's details and history, for every edition.
// Fields without a name here are still on the full sheet.
const names = {
  name: 'Name', player: 'Player', dob: 'Date of birth', trueAge: 'Age', mortalLook: 'Mortal appearance', changelingLook: 'Fae appearance',
  avatarDescription: 'Avatar', awakeningStory: 'Awakening', awakening: 'Date of Awakening', goals: 'Goals and destiny', distFeatures: 'Distinguishing features',
  history: 'History', firstChange: 'First Change', chrysalis: 'Chrysalis', notes: 'Notes',
};
export const fieldName = (key) => names[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/2$/, ' (second)').toLowerCase().replace(/^./, (c) => c.toUpperCase());

const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const list = (from, keys = Object.keys(from || {})) => keys.map((key) => [fieldName(key), text(from?.[key])]).filter(([, value]) => value);

export function detailsOf(sheet) {
  const { identity, page2, page4 } = sheet;
  return [
    ['Who they are', list(identity)],
    ['Description', [
      ...list(sheet, ['trueAge', 'apparentAge', 'dob', 'appearance', 'distFeatures', 'deformity', 'battleScars']),
      ...list(page4, ['sex', 'race', 'nationality', 'height', 'weight', 'hair', 'eyes', 'avatarDescription']),
      ...list(page2, ['mortalName', 'faerieName', 'profession', 'companions', 'mortalLook', 'changelingLook', 'quirks']),
    ]],
    ['People, places and resources', list(sheet.page3Notes)],
    ['Belongings', [...lines('Carried', sheet.gearCarried), ...lines('Owned', sheet.equipmentOwned), ...list(sheet, ['possessions'])]],
  ].filter(([, rows]) => rows.length);
}
const lines = (name, items) => {
  const filled = Array.isArray(items) ? items.map(text).filter(Boolean) : [];
  return filled.length ? [[name, filled.join('\n')]] : [];
};

export function storyOf(sheet) {
  const { page2, page4 } = sheet;
  return [...list(sheet, ['awakening', 'history', 'notes']),
    ...list(page4, ['awakeningStory', 'firstChange', 'chrysalis', 'history', 'goals']),
    ...list(page2, ['mortalLife', 'changelingLife', 'goals', 'oathcircle', 'notes'])];
}

// Seekings, Quiets, XP and items on one timeline, newest first.
export function timelineOf(sheet, rewards = []) {
  const day = (value) => { const at = new Date(value); return Number.isNaN(at.getTime()) ? 0 : at.getTime(); };
  const rows = (value) => (Array.isArray(value) ? value.filter((e) => e && typeof e === 'object') : []);
  return [
    ...[['Seeking', sheet.page4?.seekings], ['Quiet', sheet.page4?.quiets]].flatMap(([kind, entries]) =>
      rows(entries).map((e) => ({ at: day(e.date), kind, text: text(e.text) }))),
    ...rows(sheet.xpLog).map((e) => ({ at: day(e.date), kind: (e.change > 0 ? '+' : '−') + Math.abs(e.change) + ' XP',
      text: [text(e.description), text(e.note)].filter(Boolean).join(' · ') })),
    // XP is in the character's own history already.
    ...rewards.filter((r) => r.kind !== 'xp').map((r) => ({ at: day(r.created_at), kind: 'Item, ' + r.status,
      text: (r.quantity > 1 ? r.quantity + ' × ' : '') + r.item + (r.note ? ' · ' + r.note : '') })),
  ].sort((a, b) => b.at - a.at);
}
