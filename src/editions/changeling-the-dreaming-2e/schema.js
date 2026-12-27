// Changeling: The Dreaming, 2nd Edition. Creation pp. 118-170, Arts pp. 171-189, and the
// two-page color sheet at the back of the rulebook. Names stay in the sheet's printed order.
import { boxes, fields, lines, rated, sheetValidator } from '../sheetSchema.js';

export const ID='changeling-the-dreaming-2e';
export const attributes={
  Physical:['Strength','Dexterity','Stamina'],
  Social:['Charisma','Manipulation','Appearance'],
  Mental:['Perception','Intelligence','Wits'],
};
export const abilities={
  Talents:['Alertness','Athletics','Brawl','Dodge','Empathy','Intimidation','Kenning','Persuasion','Streetwise','Subterfuge'],
  Skills:['Crafts','Drive','Etiquette','Firearms','Leadership','Melee','Performance','Security','Stealth','Survival'],
  Knowledges:['Computer','Enigmas','Gremayre','Investigation','Law','Linguistics','Lore','Medicine','Politics','Science'],
};
export const seemings={
  Childling:{glamour:5,willpower:1,banality:1},
  Wilder:{glamour:4,willpower:2,banality:3},
  Grump:{glamour:3,willpower:5,banality:5},
};
// `bonus` may lift an Attribute above five. `never` lists Abilities that cannot botch.
export const kiths={
  Boggan:{page:88,affinity:'Actor',birthrights:['Craftwork','Social Dynamics'],frailty:'Call of the Needy',never:['Crafts']},
  Eshu:{page:90,affinity:'Scene',birthrights:['Spirit Pathways','Talecraft'],frailty:'Recklessness',never:['Performance','Empathy']},
  Nocker:{page:92,affinity:'Prop',birthrights:['Forge Chimera','Fix-It'],frailty:'Flaws'},
  Pooka:{page:94,affinity:'Nature',birthrights:['Shapechanging','Confidant'],frailty:'Lies',never:['Empathy','Subterfuge']},
  Redcap:{page:96,affinity:'Nature',birthrights:['Dark Appetite','Bully Browbeat'],frailty:'Bad Attitude'},
  Satyr:{page:98,affinity:'Fae',birthrights:['Gift of Pan','Physical Prowess'],frailty:"Passion's Curse",never:['Athletics'],bonus:()=>({Stamina:1})},
  Sidhe:{page:100,birthrights:['Awe and Beauty','Noble Bearing'],frailty:"Banality's Curse",never:['Etiquette'],bonus:()=>({Appearance:2})},
  Sluagh:{page:102,affinity:'Prop',birthrights:['Squirm','Sharpened Senses'],frailty:'Curse of Silence',never:['Stealth','Alertness']},
  Troll:{page:104,affinity:'Fae',birthrights:["Titan's Power",'Stubbornness'],frailty:'Bond of Duty',never:['Athletics','Alertness'],
    bonus:seeming=>({Wilder:{Strength:1},Grump:{Strength:2}}[seeming]??{}),bruised:{Wilder:1,Grump:2}},
};
// The book describes the first five. The others are only pictured (pp. 111-112).
export const houses={
  Dougal:{page:106},Eiluned:{page:107},Fiona:{page:108},Gwydion:{page:109},Liam:{page:110,banality:1},
  Ailil:{},Balor:{},Leanhaun:{},Scathach:{},
};
export const legacies={
  Seelie:['Bumpkin','Courtier','Crafter','Dandy','Hermit','Orchid','Paladin','Panderer','Regent','Sage','Saint','Squire','Troubadour','Wayfarer'],
  Unseelie:['Beast','Fatalist','Fool','Grotesque','Knave','Outlaw','Pandora','Peacock','Rake','Riddler','Ringleader','Rogue','Savage','Wretch'],
};
export const choices={court:Object.keys(legacies),seelieLegacy:legacies.Seelie,unseelieLegacy:legacies.Unseelie,
  house:[...Object.keys(houses),'Unaffiliated'],seeming:Object.keys(seemings),kith:Object.keys(kiths)};
export const thresholds={
  Musing:['Inspire Creativity','Create Hope','Create Love','Create Calm','Foster Trust','Helping Those in Need','Foster Dreams'],
  Ravaging:['Exhaust Creativity','Destroy Hope','Destroy Love','Create Anger','Break Trust','Exploit Dependence','Destroy Illusions'],
};
// Chimera is bought apart for companions and for items, up to five each (p. 146).
export const backgrounds=['Chimera (Companion)','Chimera (Item)','Contacts','Dreamers','Holdings','Mentor','Remembrance','Resources','Retinue','Title','Treasures'];
export const realms=['Actor','Fae','Nature','Prop','Scene','Time'];
export const health=[['Bruised',0],['Hurt',-1],['Injured',-1],['Wounded',-2],['Mauled',-2],['Crippled',-5],['Incapacitated',null]];
export const maxBruised=3;
export const damageTracks=[['health','Real'],['chimerical','Chimerical']];

export const bonus=({kith,seeming})=>kiths[kith]?.bonus?.(seeming)??{};
export const attributeCap=(identity,name)=>5+(bonus(identity)[name]??0);

export const identity=['name','player','chronicle','court','seelieLegacy','unseelieLegacy','house','seeming','kith','motley'];
export const identityNames={seelieLegacy:'Seelie Legacy',unseelieLegacy:'Unseelie Legacy'};
export const tracks=['glamour','willpower'];
// How many lines the printed sheet has room for.
export const ratedLines=6, traitLines=8;
export const page2=['mortalName','faerieName','profession','companions','mortalLook','changelingLook','quirks','goals','mortalLife','changelingLife','oathcircle','notes'];

export function blank() {
  const attrs=Object.values(attributes).flat(), skills=Object.values(abilities).flat();
  return {
    identity:fields(identity), attributes:fields(attrs,1), abilities:fields(skills,0),
    specialities:fields([...attrs,...skills]), backgrounds:rated(5), arts:rated(5), realms:fields(realms,0),
    glamour:4, glamourBoxes:boxes(4), willpower:2, willpowerBoxes:boxes(2), banality:3, temporaryBanality:0,
    // The seven printed levels, then the extra Bruised ones.
    extraBruised:0, health:Array(health.length+maxBruised).fill(0), chimerical:Array(health.length+maxBruised).fill(0),
    otherTraits:lines(traitLines), threshold:'', birthrights:'', experience:'',
    page2:fields(page2), gearCarried:lines(5), equipmentOwned:lines(5),
    page3Notes:fields(['contacts','dreamers','mentor','remembrance','resources','retinue','title','otherName','other',
      'treasures','vehicles','holdingLocation','holdingDescription']),
    trueAge:'', apparentAge:'', dob:'', appearance:'',
    page4:{...fields(['chrysalis','history','hair','eyes','race','nationality','height','weight','sex']),
      cabal:{members:[],links:[]},sketch:''},
  };
}

export function range([key]) {
  if (key==='attributes') return [0,7];
  if (key==='extraBruised') return [0,maxBruised];
  if (['health','chimerical'].includes(key) || key.endsWith('Boxes')) return [0,2];
  return [0,[...tracks,'banality','temporaryBanality'].includes(key) ? 10 : 5];
}
export const validate=sheetValidator(blank,range,['backgrounds','arts','otherTraits','gearCarried','equipmentOwned']);
