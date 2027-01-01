// A sheet that describes its own game. The app needs no rules for it: the sections, their
// traits and the notes from the rulebook are part of the character, so they travel with every
// backup, PDF, vault copy and chronicle. An AI fills it in, so everything here is checked.
import { fields } from '../sheetSchema.js';
import { checkRecords } from '../sheetChecks.js';

export const ID='world-of-darkness';
export const kinds={
  fields:'Short entries', ratings:'Dots', named:'Dots with names of your own', pool:'Points to spend',
  health:'Health levels', list:'Lines', notes:'Longer notes', table:'Table',
};
export const MOST={sections:40,rows:80,items:600,guide:40,columns:8,rating:100,title:80,name:120,text:6000};
export const marks=['unmarked','bashing','lethal','aggravated'];
export const symbols=['□','⧄','☒','✱'];

const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const text=(v,most)=>(typeof v==='string'?v:typeof v==='number' || typeof v==='boolean'?String(v):'').slice(0,most);
const whole=(v,low,high)=>{
  const n=Math.round(Number(typeof v==='string'?v.trim() || NaN:v ?? NaN));
  return Number.isFinite(n)?Math.min(high,Math.max(low,n)):low;
};
const lists=v=>Array.isArray(v)?v:[];

export const emptyRow=section=>section.kind==='table' ? {cells:section.columns.map(()=>'')} : {name:'',value:section.low,used:0,text:''};
// What a mark on a health level or a spent point may reach.
export const usedLimit=(section,row)=>section.kind==='health'?3:section.kind==='pool'?row.value:0;

function row(raw,{kind,low,high,columns}) {
  if (kind==='table') return {cells:columns.map((_,i)=>text(lists(raw?.cells)[i],MOST.text))};
  const next={name:text(raw?.name,MOST.name),value:whole(raw?.value,low,high),used:0,text:text(raw?.text,MOST.text)};
  return {...next,used:whole(raw?.used,0,usedLimit({kind},next))};
}
export function section(raw) {
  const kind=Object.hasOwn(kinds,raw?.kind)?raw.kind:'fields';
  const rated=['ratings','named','pool'].includes(kind), rows=lists(raw?.rows).slice(0,MOST.rows);
  const low=rated?whole(raw?.low,0,10):0;
  // A rating above the printed dots is kept, with as many dots as it needs.
  const high=rated?Math.max(low,1,whole(raw?.high ?? (kind==='pool'?10:5),1,MOST.rating),...rows.map(r=>whole(r?.value,0,MOST.rating))):0;
  const columns=kind==='table'?lists(raw?.columns).slice(0,MOST.columns).map(c=>text(c,MOST.name)):[];
  if (kind==='table' && !columns.length) columns.push('Name');
  const shape={kind,low,high,columns};
  return {title:text(raw?.title,MOST.title),...shape,rows:rows.map(r=>row(r,shape))};
}
const guideRow=raw=>({title:text(raw?.title,MOST.title),text:text(raw?.text,MOST.text),page:text(raw?.page,20)});

export const biography=['history','hair','eyes','race','nationality','height','weight','sex'];
const rows=(kind,title,names,more={})=>({title,kind,rows:names.map(name=>({name})),...more});
// Without an AI this is an ordinary sheet for any of the games, and every name can be changed.
const starter=()=>[
  rows('fields','Identity',['Player','Chronicle','Nature','Demeanor','Concept','Group']),
  ...[['Physical',['Strength','Dexterity','Stamina']],['Social',['Charisma','Manipulation','Appearance']],['Mental',['Perception','Intelligence','Wits']]]
    .map(([title,names])=>rows('ratings',title+' Attributes',names,{low:1})),
  rows('ratings','Talents',['Alertness','Athletics','Brawl','Dodge','Empathy','Expression','Intimidation','Leadership','Streetwise','Subterfuge']),
  rows('ratings','Skills',['Animal Ken','Crafts','Drive','Etiquette','Firearms','Melee','Performance','Security','Stealth','Survival']),
  rows('ratings','Knowledges',['Academics','Computer','Finance','Investigation','Law','Linguistics','Medicine','Occult','Politics','Science']),
  rows('named','Backgrounds',['','','','','']),
  rows('named','Powers',['','','','','']),
  rows('pool','Advantages',['Willpower']),
  {title:'Health',kind:'health',rows:[['Bruised',''],['Hurt','-1'],['Injured','-1'],['Wounded','-2'],['Mauled','-2'],['Crippled','-5'],['Incapacitated','']].map(([name,text])=>({name,text}))},
  {title:'Weapons',kind:'table',columns:['Weapon','Difficulty','Damage','Range'],rows:[{},{},{}]},
  rows('notes','Notes',['Merits and flaws','Other notes']),
];

// `definition` is a game with its sections, or nothing for the ordinary sheet.
export function sheetOf(definition={}) {
  const {game,edition,name,sections=starter(),guide=[]}=definition;
  return normalize({identity:{name},game:{name:game,edition},sections,guide});
}
export function normalize(raw) {
  const s=object(raw)?structuredClone(raw):{}, page4=object(s.page4)?s.page4:{};
  let left=MOST.items;
  const sections=lists(s.sections).slice(0,MOST.sections).map(section).map(one=>{
    const kept=one.rows.slice(0,left);
    left-=kept.length;
    return {...one,rows:kept};
  });
  const bag=list=>{const kept=lists(list).map(v=>text(v,MOST.text));return kept.length?kept:Array(6).fill('');};
  return {
    ...s,
    identity:{...(object(s.identity)?s.identity:{}),name:text(s.identity?.name,MOST.name)},
    game:{name:text(s.game?.name,MOST.title),edition:text(s.game?.edition,MOST.title)},
    sections, guide:lists(s.guide).slice(0,MOST.guide).map(guideRow),
    gearCarried:bag(s.gearCarried), equipmentOwned:bag(s.equipmentOwned),
    page3Notes:{...(object(s.page3Notes)?s.page3Notes:{}),other:text(s.page3Notes?.other,MOST.text)},
    ...Object.fromEntries(['trueAge','apparentAge','dob','appearance'].map(k=>[k,text(s[k],MOST.text)])),
    page4:{...fields(biography),...page4,cabal:object(page4.cabal)?page4.cabal:{members:[],links:[]}},
  };
}
export const blank=()=>sheetOf();

const string=(v,most)=>typeof v==='string' && v.length<=most;
const number=(v,low,high)=>Number.isInteger(v) && v>=low && v<=high;
function wrong(s) {
  if (!string(s?.title,MOST.title) || !Object.hasOwn(kinds,s.kind) || !Array.isArray(s.columns) || !Array.isArray(s.rows)) return true;
  if (!number(s.low,0,10) || !number(s.high,0,MOST.rating) || s.low>s.high || s.rows.length>MOST.rows) return true;
  if (s.kind==='table') return !s.columns.length || s.columns.length>MOST.columns || !s.columns.every(c=>string(c,MOST.name)) ||
    !s.rows.every(r=>Array.isArray(r?.cells) && r.cells.length===s.columns.length && r.cells.every(c=>string(c,MOST.text)));
  return !s.rows.every(r=>string(r?.name,MOST.name) && string(r.text,MOST.text) && number(r.value,s.low,s.high) && number(r.used,0,usedLimit(s,r)));
}
export function validate(sheet) {
  const errors=[], fail=message=>({valid:false,errors:[message],warnings:[]});
  if (!object(sheet) || !string(sheet.identity?.name,MOST.name)) return fail('Missing identity');
  if (!string(sheet.game?.name,MOST.title) || !string(sheet.game.edition,MOST.title)) return fail('Missing game');
  if (!Array.isArray(sheet.sections) || sheet.sections.length>MOST.sections) return fail('Check the sections');
  if (!Array.isArray(sheet.guide) || sheet.guide.length>MOST.guide ||
    !sheet.guide.every(g=>string(g?.title,MOST.title) && string(g.text,MOST.text) && string(g.page,20))) return fail('Check the notes from the rulebook');
  sheet.sections.forEach((s,i)=>{if (wrong(s)) errors.push('Check the section '+(string(s?.title,MOST.title) && s.title || i+1));});
  if (!errors.length && sheet.sections.reduce((n,s)=>n+s.rows.length,0)>MOST.items) errors.push('The sheet has more than '+MOST.items+' rows');
  for (const key of ['gearCarried','equipmentOwned']) if (!Array.isArray(sheet[key]) || !sheet[key].every(v=>typeof v==='string')) errors.push('Check rows in '+key);
  if (!object(sheet.page3Notes) || typeof sheet.page3Notes.other!=='string') errors.push('Missing page3Notes');
  for (const key of ['trueAge','apparentAge','dob','appearance']) if (typeof sheet[key]!=='string') errors.push('Expected text in '+key);
  const chart=sheet.page4?.cabal;
  if (!Array.isArray(chart?.members) || !Array.isArray(chart.links) || !biography.every(k=>typeof sheet.page4[k]==='string')) errors.push('Missing page4');
  if (!errors.length) errors.push(...checkRecords(sheet));
  return {valid:!errors.length,errors,warnings:[]};
}

export const gameName=sheet=>[sheet?.game?.name,sheet?.game?.edition].filter(v=>typeof v==='string' && v.trim()).join(' · ') || 'World of Darkness';
// Nearly every one of these games has Willpower.
export function willpower(sheet) {
  for (const s of lists(sheet?.sections)) for (const r of ['pool','ratings'].includes(s?.kind)?lists(s.rows):[]) if (/^willpower$/i.test(String(r?.name).trim())) return r.value;
  return '—';
}
// The same game without the character: every trait back at its lowest, names of the player's own gone.
export const emptied=sheet=>sheetOf({game:sheet.game.name,edition:sheet.game.edition,guide:sheet.guide,sections:sheet.sections.map(s=>({...s,
  rows:s.kind==='table'?Array.from({length:Math.max(3,Math.min(s.rows.length,6))},()=>({})):
    s.kind==='named'?Array.from({length:Math.max(5,s.rows.length)},()=>({})):
    s.kind==='list'?Array.from({length:Math.max(5,s.rows.length)},()=>({})):
      s.rows.map(({name,text})=>({name,text:s.kind==='health'?text:''}))}))});
