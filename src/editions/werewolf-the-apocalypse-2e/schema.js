// Werewolf: The Apocalypse, 2nd Edition. Creation pp. 76-113, forms pp. 216-218, and the
// two-page interactive sheet. Names stay in the sheet's printed order.
import { boxes, fields, lines, rated, sheetValidator } from '../sheetSchema.js';

export const ID='werewolf-the-apocalypse-2e';
export const attributes={
  Physical:['Strength','Dexterity','Stamina'],
  Social:['Charisma','Manipulation','Appearance'],
  Mental:['Perception','Intelligence','Wits'],
};
export const abilities={
  Talents:['Alertness','Athletics','Brawl','Dodge','Empathy','Expression','Intimidation','Primal-Urge','Streetwise','Subterfuge'],
  Skills:['Animal Ken','Drive','Etiquette','Firearms','Melee','Leadership','Performance','Repair','Stealth','Survival'],
  Knowledges:['Computer','Enigmas','Investigation','Law','Linguistics','Medicine','Occult','Politics','Rituals','Science'],
};
export const breeds={
  Homid:{title:'Ape',gnosis:1,page:85,note:'Born to human kin, and raised among people.'},
  Metis:{title:'Mule',gnosis:3,page:86,note:'Child of two Garou, born with a deformity.'},
  Lupus:{title:'Feral',gnosis:5,page:87,note:'Born to wolves. A few human Abilities can only be bought with freebies.'},
};
// The first dots of a wolf-born character may not go here (p. 87).
export const strange=['Drive','Etiquette','Firearms','Computer','Law','Linguistics','Medicine','Politics','Science'];
export const deformities=['Hunchback','Malformed Limbs','Oversized Limbs','Madness','Hairless','Human Face','No Claws','Cleft Lip','Musk','Malformed Tail'];
export const renown=['Glory','Honor','Wisdom'];
// Starting Rage and Renown, then the Renown for Ranks one to five (p. 195). A Ragabash
// may divide the total freely.
export const auspices={
  Ragabash:{title:'New Moon · Trickster',rage:1,any:[3,7,12,17,24],page:87},
  Theurge:{title:'Crescent Moon · Seer',rage:2,ranks:[[0,0,3],[1,0,5],[2,1,7],[4,2,9],[5,3,10]],page:88},
  Philodox:{title:'Half Moon · Mediator',rage:3,ranks:[[0,3,0],[1,5,1],[3,7,4],[3,9,7],[4,10,9]],page:89},
  Galliard:{title:'Gibbous Moon · Moon Dancer',rage:4,ranks:[[2,0,1],[4,0,3],[6,1,5],[8,2,6],[10,3,8]],page:90},
  Ahroun:{title:'Full Moon · Warrior',rage:5,ranks:[[2,1,0],[5,3,1],[7,5,1],[9,7,2],[10,8,3]],page:91},
};
export const ranks=['Cliath','Fostern','Adren','Athro','Elder'];
// Starting Willpower, and the Backgrounds the tribe cannot take (pp. 91-102).
export const tribes={
  'Black Furies':{willpower:3}, 'Bone Gnawers':{willpower:4,without:['Past Life','Pure Breed','Resources']},
  'Children of Gaia':{willpower:4}, Fianna:{willpower:3}, 'Get of Fenris':{willpower:3,without:['Contacts','Mentor']},
  'Glass Walkers':{willpower:3,without:['Mentor','Past Life','Pure Breed']},
  'Red Talons':{willpower:3,without:['Allies','Contacts','Resources'],breed:'Lupus'},
  'Shadow Lords':{willpower:3,without:['Allies','Mentor']}, 'Silent Striders':{willpower:3,without:['Past Life','Resources']},
  'Silver Fangs':{willpower:3,least:['Pure Breed',3]}, Stargazers:{willpower:5,without:['Allies','Fetish','Resources']},
  Uktena:{willpower:3}, Wendigo:{willpower:4,without:['Contacts','Resources']},
};
export const choices={breed:Object.keys(breeds),auspice:Object.keys(auspices),tribe:Object.keys(tribes)};
export const backgrounds=['Allies','Contacts','Fetish','Kinfolk','Mentor','Past Life','Pure Breed','Resources','Rites','Totem'];
export const health=[['Bruised',0],['Hurt',-1],['Injured',-1],['Wounded',-2],['Mauled',-2],['Crippled',-5],['Incapacitated',null]];
// What each form changes. The difficulty is that of taking the form.
export const forms={
  Homid:{change:{},difficulty:6},
  Glabro:{change:{Strength:2,Stamina:2,Appearance:-1,Manipulation:-1},difficulty:7},
  Crinos:{change:{Strength:4,Dexterity:1,Stamina:3,Manipulation:-3},difficulty:6,note:'Appearance 0. Incites the Delirium in humans.'},
  Hispo:{change:{Strength:3,Dexterity:2,Stamina:3,Manipulation:-3},difficulty:7,note:'One more die of bite damage.'},
  Lupus:{change:{Strength:1,Dexterity:2,Stamina:2,Manipulation:-3},difficulty:6,note:'Perception difficulties are two lower.'},
};
export const inForm=(sheet,form)=>Object.entries(forms[form].change).map(([name,n])=>[name,Math.max(0,sheet.attributes[name]+n)]);
export const identity=['name','player','chronicle','breed','auspice','tribe','packName','packTotem','concept'];
export const identityNames={packName:'Pack name',packTotem:'Pack totem'};
export const tables={
  fetishes:[6,['Item','Level','Gnosis','Power']],
  weapons:[6,['Weapon','Difficulty','Damage','Range','Rate','Ammo','Conceal']],
};
// How many lines the printed sheet has.
export const giftLines=10, riteLines=18;
export const tracks=['rage','gnosis','willpower'];

export function blank() {
  const attrs=Object.values(attributes).flat(), skills=Object.values(abilities).flat();
  return {
    identity:fields(identity), attributes:fields(attrs,1), abilities:fields(skills,0),
    specialities:fields([...attrs,...skills]), backgrounds:rated(5), gifts:lines(giftLines),
    renown:fields(renown,0), temporary:fields(renown,0), rank:1,
    rage:1, rageBoxes:boxes(1), gnosis:1, gnosisBoxes:boxes(1), willpower:3, willpowerBoxes:boxes(3),
    health:Array(health.length).fill(0), experience:'',
    otherTraits:rated(14), rites:lines(riteLines), battleScars:'', deformity:'', armor:'',
    ...Object.fromEntries(Object.entries(tables).map(([key,[n,cols]])=>[key,Array.from({length:n},()=>fields(cols))])),
    gearCarried:lines(5), equipmentOwned:lines(5),
    page3Notes:fields(['allies','contacts','kinfolk','mentor','pastLife','resources','totem','otherName','other',
      'talens','vehicles','caernLocation','caernDescription']),
    trueAge:'', apparentAge:'', dob:'', appearance:'',
    page4:{...fields(['firstChange','history','hair','eyes','race','nationality','height','weight','sex']),
      cabal:{members:[],links:[]},sketch:''},
  };
}

export function range([key]) {
  if (key==='rank') return [1,5];
  if (key==='health') return [0,3];
  if (key.endsWith('Boxes')) return [0,2];
  return [0,tracks.includes(key) || key==='renown' || key==='temporary' ? 10 : 5];
}
export const validate=sheetValidator(blank,range,['gifts','rites','gearCarried','equipmentOwned']);

// What rank n of an auspice asks for, in words, or '' where the book names nothing.
export function renownFor(auspice,n) {
  const row=auspices[auspice];
  if (!row || n<1 || n>5) return '';
  if (row.any) return row.any[n-1]+' Renown in any combination';
  return renown.map((name,i)=>row.ranks[n-1][i] && name+' '+row.ranks[n-1][i]).filter(Boolean).join(', ');
}
export function reaches(sheet,n) {
  const row=auspices[sheet.identity.auspice];
  if (!row || n<1 || n>5) return false;
  const have=renown.map(name=>sheet.renown[name]);
  return row.any ? have.reduce((a,b)=>a+b)>=row.any[n-1] : row.ranks[n-1].every((need,i)=>have[i]>=need);
}
