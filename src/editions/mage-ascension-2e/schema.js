import { validCombat } from './combat.js';
// Character creation chart pp. 138–139, chapter six pp. 86–87 and the
// campaign's four-page interactive sheet. Keep all names in printed order.
export const ID = 'mage-ascension-2e';
export const attributes = {
  Physical: ['Strength','Dexterity','Stamina'],
  Social: ['Charisma','Manipulation','Appearance'],
  Mental: ['Perception','Intelligence','Wits'],
};
export const abilities = {
  Talents: ['Alertness','Athletics','Awareness','Brawl','Dodge','Expression','Instruction','Intuition','Intimidation','Streetwise','Subterfuge'],
  Skills: ['Do','Drive','Etiquette','Firearms','Leadership','Meditation','Melee','Research','Stealth','Survival','Technology'],
  Knowledges: ['Computer','Cosmology','Culture','Enigmas','Investigation','Law','Linguistics','Lore','Medicine','Occult','Science'],
};
export const spheres = ['Correspondence','Entropy','Forces','Life','Matter','Mind','Prime','Spirit','Time'];
export const traditions = {
  'Akashic Brotherhood':'Mind', 'Celestial Chorus':'Prime', 'Cult of Ecstasy':'Time',
  Dreamspeakers:'Spirit', Euthanatos:'Entropy', 'Order of Hermes':'Forces',
  'Sons of Ether':'Matter', Verbena:'Life', 'Virtual Adepts':'Correspondence',
  'Hollow Ones':'', Orphan:'',
};
export const archetypes = 'Architect|Avant-Garde|Bon Vivant|Bravo|Caregiver|Conformist|Conniver|Critic|Curmudgeon|Deviant|Director|Fanatic|Jester|Judge|Loner|Martyr|Rebel|Survivor|Traditionalist|Visionary'.split('|');
export const choices = {
  nature: archetypes, demeanor: archetypes, essence:['Dynamic','Pattern','Primordial','Questing'],
  tradition:Object.keys(traditions),
};
export const backgrounds = ['Allies','Arcane','Avatar','Chantry','Contacts','Destiny','Dream','Familiar','Influence','Library','Mentor','Node','Resources','Sanctum','Status','Talisman'];
export const health = ['Bruised  0','Hurt  −1','Injured  −1','Wounded  −2','Mauled  −2','Crippled  −5','Incapacitated'];
export const identity = ['name','player','chronicle','nature','demeanor','essence','tradition','mentor','cabal','concept'];
export const tables = {
  merits: [7,['Merit','Type','Cost']], flaws:[7,['Flaw','Type','Bonus']],
  talismans:[5,['Name','Level','Arete','Quintessence','Appearance']],
  weapons:[7,['Weapon','Difficulty','Damage','Range','Rate','Clip','Conceal']],
};
const fields = (keys, initial='') => Object.fromEntries(keys.map(name => [name,initial]));
const lines = n => Array(n).fill('');
const rows = () => Array.from({length:6}, () => ({name:'',value:0}));
export function blank() {
  const attrs = Object.values(attributes).flat(), skills = Object.values(abilities).flat();
  return {
    identity:fields(identity), attributes:fields(attrs,1), abilities:fields(skills,0),
    specialities:fields([...attrs,...skills]), spheres:fields(spheres,0), foci:fields(spheres),
    backgrounds:rows(), otherTraits:rows(), arete:1, willpower:5,
    willBoxes:Array.from({length:10},(_,i)=> i<5 ? 1 : 0),
    quintessence:0, paradox:0, health:Array(7).fill(0), experience:'',
    ...Object.fromEntries(Object.entries(tables).map(([k,[n,cols]]) =>
      [k,Array.from({length:n},()=>fields(cols))])),
    effects:lines(15), rotes:lines(15), armor:'', gearCarried:lines(6), equipmentOwned:lines(6),
    page3Notes:fields(['acolytes','awakenedAllies','sleeperAllies','awakenedContacts','sleeperContacts',
      'familiar','influence','mentor','nodes','resources','foci','style','chantryLocation','chantryDescription']),
    trueAge:'', apparentAge:'', dob:'', awakening:'', appearance:'',
    page4:{...fields(['awakeningStory','goals','hair','eyes','race','nationality','height','weight','sex','avatarDescription']),
      seekings:[],quiets:[],cabal:{members:[],links:[]},sketch:''},
  };
}

// Sheet III's own list. It is absent from older characters, so it stays out of
// blank() and is only saved once a row is edited.
export function talismanRows(sheet) {
  const [size,cols]=tables.talismans, saved=sheet.inventoryTalismans || [];
  return [...saved,...Array.from({length:Math.max(0,size-saved.length)},()=>fields(cols))];
}

export function range(path) {
  switch (path[0]) {
    case 'attributes': return [1,5];
    case 'arete': case 'willpower': return [1,10];
    case 'health': case 'willBoxes': return [0,2];
    case 'quintessence': case 'paradox': return [0,10];
    default: return [0,5];
  }
}
export function validate(sheet) {
  const errors = [];
  function check(value, template, path) {
    const key = path.join('.');
    if (Array.isArray(template)) {
      const expandable = ['equipmentOwned','gearCarried'].includes(key);
      if (!Array.isArray(value) || (template.length && !expandable && value.length!==template.length)) {
        errors.push('Check rows in ' + key); return;
      }
      if (template.length) value.forEach((v,i)=>check(v,template[0],[...path,String(i)]));
      return;
    }
    if (typeof template==='object') {
      if (!value || typeof value!=='object' || Array.isArray(value)) { errors.push('Missing ' + key); return; }
      for (const [k,v] of Object.entries(template)) check(value[k], v, [...path,k]);
    } else if (typeof template==='number') {
      const [min,max] = range(path);
      if (!Number.isInteger(value) || value<min || value>max) errors.push(key+' must be '+min+'–'+max);
    } else if (typeof value!=='string') errors.push('Expected text in '+key);
  }
  check(sheet,blank(),[]);
  if (!errors.length) {
    const {cabal,seekings,quiets} = sheet.page4;
    if (sheet.conversionNotes!==undefined && typeof sheet.conversionNotes!=="string") errors.push("Invalid conversion notes");
    if (sheet.inventoryTalismans!==undefined && !(Array.isArray(sheet.inventoryTalismans) &&
      sheet.inventoryTalismans.every(row=>tables.talismans[1].every(k=>typeof row?.[k]==='string')))) errors.push('Invalid inventory talismans');
    if (sheet.combat!==undefined && !validCombat(sheet)) errors.push("Invalid combat track");
    const strings = (item,keys)=>keys.every(k=>typeof item?.[k]==='string');
    const unique = list=>new Set(list.map(row=>row?.id)).size===list.length;
    if (sheet.xpLog !== undefined) {
      let balance = 0;
      if (!Array.isArray(sheet.xpLog) || sheet.xpLog.some(entry => {
        if (!strings(entry,['date','description','note']) || !Number.isSafeInteger(entry.change) || !entry.change) return true;
        balance += entry.change;
        return balance < 0 || !Number.isSafeInteger(balance);
      })) errors.push('Invalid XP history');
    }
    for (const list of [seekings,quiets]) {
      if (!unique(list) || list.some(row=>!strings(row,['id','date','text']))) errors.push('Invalid journal entry');
    }
    if (!unique(cabal.members) || !unique(cabal.links) ||
      cabal.members.some(m=>!strings(m,['id','name']) || ![m.x,m.y].every(n=>Number.isFinite(n)&&n>=0&&n<=100)) ||
      cabal.links.some(l=>!strings(l,['id','from','to','label']) || ![l.from,l.to].every(id=>cabal.members.some(m=>m.id===id)))) {
      errors.push('Invalid cabal chart');
    }
  }
  return { valid:!errors.length, errors, warnings:[] };
}
