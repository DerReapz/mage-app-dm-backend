// Mummy: The Resurrection, character creation chart p. 56, chapter three pp. 57-71, and the
// four-page interactive sheet. Names stay in the sheet's printed order.
import { boxes, fields, lines, rated, sheetValidator } from '../sheetSchema.js';

export const ID='mummy-the-resurrection';
export const attributes={
  Physical:['Strength','Dexterity','Stamina'],
  Social:['Charisma','Manipulation','Appearance'],
  Mental:['Perception','Intelligence','Wits'],
};
export const abilities={
  Talents:['Alertness','Athletics','Awareness','Brawl','Dodge','Empathy','Expression','Intimidation','Intuition','Leadership','Streetwise','Subterfuge'],
  Skills:['Animal Ken','Crafts','Drive','Etiquette','Firearms','Melee','Meditation','Performance','Security','Stealth','Survival','Technology'],
  Knowledges:['Academics','Bureaucracy','Computer','Cosmology','Enigmas','Investigation','Law','Linguistics','Medicine','Occult','Research','Science'],
};
// In the rulebook, but without a line of their own on the sheet. They print under Other Traits.
export const extraAbilities={
  Talents:['Carousing','Seduction'],
  Skills:['Divination','Hypnosis','Riding','Traps'],
  Knowledges:['History','Poisons','Thanatology'],
};
export const allAbilities=Object.fromEntries(Object.entries(abilities).map(([group,names])=>[group,[...names,...extraAbilities[group]]]));
// The sheet's order, which differs from the rulebook's.
export const hekau=['Amulets','Alchemy','Celestial','Effigy','Necromancy','Nomenclature'];
// Name → title, the part of the soul that was replaced, and the favored Hekau path.
export const amenti={
  'Kher-minu':{title:'Tomb Watcher',soul:'ka',path:'Amulets',page:39,
    gift:'Balance dice of free defence in every turn they are attacked.',
    burden:'A Willpower roll before doing anything that could hurt them, usually difficulty 7.'},
  'Khri-habi':{title:'Scroll-bearer',soul:'ba',path:'Alchemy',page:41,
    gift:'Balance dice of healing each day. A success mends two bashing levels or one lethal.',
    burden:'+2 difficulty on Perception and Wits rolls, and −2 initiative.'},
  Mesektet:{title:'Night Sun',soul:'sahu',path:'Celestial',page:43,
    gift:'Balance dice each day to re-roll a task just attempted. The new result stands.',
    burden:'Two dice fewer in every pool between sunset and sunrise.'},
  Sakhmu:{title:'Spirit Scepter',soul:'khu',path:'Effigy',page:45,without:['Arcane'],
    gift:'May re-roll Awareness and artistic rolls with Balance dice. The new result stands.',
    burden:'+2 difficulty to hide or stay unnoticed, and others find them more easily.'},
  Sefekhi:{title:'Unbandaged One',soul:'khaibit',path:'Necromancy',page:47,without:['Sterile/Impotent'],
    gift:'Balance dice each day to re-roll Stamina and resistance rolls. The new result stands.',
    burden:'+2 difficulty on Social rolls other than Intimidation.'},
  'Udja-sen':{title:'Judged One',soul:'',path:'',page:49,without:['Vessel'],
    gift:'Gains Balance extra Sekhem when replenishing, and may give away as much once a day.',
    burden:'One level of bashing damage, without soak, for each Sekhem spent.'},
};
export const natures='Architect|Autocrat|Bon Vivant|Bravo|Capitalist|Caregiver|Celebrant|Chameleon|Child|Competitor|Conformist|Conniver|Curmudgeon|Deviant|Director|Enigma|Fanatic|Gallant|Idealist|Judge|Loner|Martyr|Masochist|Monster|Pedagogue|Penitent|Perfectionist|Rebel|Rogue|Sadist|Scientist|Sociopath|Soldier|Survivor|Thrill-Seeker|Traditionalist|Trickster|Visionary'.split('|');
export const choices={nature:natures,demeanor:natures,amenti:Object.keys(amenti)};
export const mortalBackgrounds=['Allies','Contacts','Fame','Influence','Resources'];
export const backgrounds=[...mortalBackgrounds,'Arcane','Ba','Companion','Ka','Legacy','Memory','Status','Tomb','Vessel'];
// Points, and the price for an Amenti who pays less.
export const merits={
  'Fascinating Gaze':[2],'Gift of Thoth':[5],'High Pain Tolerance':[3,{Sefekhi:1}],'Immune to Disease':[3],
  'Immune to Poisons':[3],'Noble Bearing':[1],"Osiris' Gift":[1],Seductive:[1],
};
export const flaws={
  Anachronism:[5],Flashbacks:[2],'Lesser Resurrection':[3],Lifeblood:[5,{'Udja-sen':2}],'Probationary Member':[3],
  "Ra's Rest":[3,{Mesektet:1}],'Slow Healing':[3],'Sterile/Impotent':[1],"Soul's Reflection":[1],'Touch of Death':[4],
};
export const health=[['Bruised',0],['Hurt',-1],['Injured',-1],['Wounded',-2],['Mauled',-2],['Crippled',-5],['Incapacitated',null],
  ['Broken/Scorched',null],['Crushed/Burned',null],['Dismembered/Incinerated',null],['Pulverized/Cremated',null],['Dust/Ash',null]];
export const identity=['name','player','chronicle','nature','demeanor','concept','amenti','hamartia','inheritance'];
export const tables={
  merits:[7,['Merit','Type','Cost']], flaws:[7,['Flaw','Type','Bonus']],
  spells:[32,['Name','Level']],
  weapons:[6,['Weapon','Difficulty','Damage','Range','Rate','Clip','Conceal']],
};
export const quickSpells=6;

export function blank() {
  const attrs=Object.values(attributes).flat(), skills=Object.values(allAbilities).flat();
  return {
    identity:fields(identity), attributes:fields(attrs,1), abilities:fields(skills,0),
    specialities:fields([...attrs,...skills]), hekau:fields(hekau,0),
    backgrounds:rated(6), otherTraits:rated(15), spellNotes:lines(quickSpells),
    balance:1, willpower:5, willBoxes:boxes(5), sekhem:1, sekhemBoxes:boxes(1),
    health:Array(health.length).fill(0), experience:'',
    ...Object.fromEntries(Object.entries(tables).map(([key,[n,cols]])=>[key,Array.from({length:n},()=>fields(cols))])),
    armor:fields(['class','rating','penalty','description']),
    gearCarried:lines(5), equipmentOwned:lines(5),
    page3Notes:fields(['allies','contacts','fame','otherName','other','influence','resources','status','otherName2','other2',
      'vessels','vehicles','tombLocation','tombDescription']),
    trueAge:'', apparentAge:'', dob:'', appearance:'',
    page4:{...fields(['history','hair','eyes','race','nationality','height','weight','sex']),
      cabal:{members:[],links:[]},sketch:''},
  };
}

export function range(path) {
  switch (path[0]) {
    // Attributes may pass five once Balance does, and be lost to the judges (p. 142).
    case 'attributes': return [0,10];
    case 'balance': return [1,10];
    // Each attempt to return from death costs a permanent point of one of these (p. 138).
    case 'willpower': case 'sekhem': return [0,10];
    case 'willBoxes': case 'sekhemBoxes': return [0,2];
    case 'health': return [0,3];
    default: return [0,5];
  }
}
export const validate=sheetValidator(blank,range,['equipmentOwned','gearCarried','spells']);
