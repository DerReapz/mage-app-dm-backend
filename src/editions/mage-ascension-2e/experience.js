import { willpowerBoxes } from './willpower.js';
import { attributes, abilities, spheres, traditions, validate } from './schema.js';

// WW4300 pp. 139, 227–228. Always price one dot from the current rating.
export const groups = {
  Attributes: Object.values(attributes).flat(),
  ...abilities,
  Spheres: spheres,
  Advantages: ['Arete', 'Willpower'],
};

export function balance(sheet) {
  return (sheet.xpLog ?? []).reduce((sum, item) => sum + item.change, 0);
}

function traitInfo(sheet, name) {
  const group = Object.keys(groups).find(key => groups[key].includes(name));
  if (!group) throw new Error('Choose a trait that can be raised with XP.');
  const section = group === 'Advantages' ? name.toLowerCase()
    : group === 'Attributes' || group === 'Spheres' ? group.toLowerCase() : 'abilities';
  const from = group === 'Advantages' ? sheet[section] : sheet[section][name];
  const specialty = group === 'Spheres' && traditions[sheet.identity.tradition] === name;
  const factor = { Attributes:4, Talents:2, Skills:2, Knowledges:1,
    Spheres:specialty ? 7 : 8, Advantages:name === 'Arete' ? 8 : 1 }[group];
  const base = from ? from * factor : group === 'Spheres' ? 10 : 3;
  return { name, group, section, from, to:from + 1, base, specialty };
}

export function studyLimit(sheet, source) {
  if (source === 'Instruction') return 5; // The teacher rolls their rating.
  if (!['Mentor','Library'].includes(source)) return 0;
  return Math.max(0, ...sheet.backgrounds
    .filter(row => row.name.trim().toLowerCase() === source.toLowerCase())
    .map(row => row.value));
}

export function quote(sheet, name, options = {}) {
  const trait = traitInfo(sheet, name);
  const { section, from, to, base } = trait;
  const { source = '', successes = 0, trained, studyConfirmed, seeking } = options;
  const errors = [];
  const studyEligible = section === 'abilities' || section === 'spheres';
  if (to > (trait.group === 'Advantages' ? 10 : 5)) errors.push('Already at maximum.');
  if (section === 'spheres' && to > sheet.arete) errors.push('Raise Arete before buying this Sphere rank.');
  if (name === 'Arete' && !['Seeking and Epiphany','Storyteller waiver'].includes(seeking)) {
    errors.push('Confirm the Seeking outcome or Storyteller waiver.');
  }
  if (studyEligible && trained !== true) errors.push('Confirm the required learning or study.');
  let saved = 0;
  if (source || successes !== 0) {
    const limit = studyLimit(sheet, source);
    if (!studyEligible || !limit || !Number.isInteger(successes) || successes < 0 || successes > limit) {
      errors.push('Check the study source and its roll.');
    } else if (studyConfirmed !== true) {
      errors.push('Confirm the study conditions.');
    } else {
      saved = Math.min(successes, base - 1);
    }
  }
  const cost = base - saved;
  if (balance(sheet) < cost) errors.push('Not enough XP.');
  return { ...trait, studyEligible, saved, cost, errors };
}

// Append to an optional history. Never interpret legacy free text as currency.
function append(sheet, change, description, note = '') {
  const item = { date:new Date().toISOString(), change, description, note:note.trim() };
  const next = { ...sheet, xpLog:[...(sheet.xpLog ?? []), item] };
  const check = validate(next);
  if (!check.valid) throw new Error(check.errors[0]);
  return next;
}

export function award(sheet, amount, note) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Enter a positive whole XP award.');
  return append(sheet, amount, 'XP award', note);
}

export function advance(sheet, name, options = {}) {
  const { section, group, from, to, saved, cost, errors } = quote(sheet, name, options);
  if (errors.length) throw new Error(errors.join(' '));
  const next = { ...sheet };
  if (group === 'Advantages') next[section] = to;
  else next[section] = { ...sheet[section], [name]:to };
  if (name === 'Willpower') {
    next.willBoxes = willpowerBoxes(sheet, to);
  }
  const detail = name === 'Arete' ? ' · ' + options.seeking :
    options.source ? ' · ' + options.source + ' saved ' + saved + ' XP' : '';
  return append(next, -cost, name + ' ' + from + ' → ' + to + detail, options.note);
}
