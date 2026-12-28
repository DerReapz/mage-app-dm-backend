import { attributes, allAbilities, amenti, backgrounds, blank, choices, flaws, hekau, merits, mortalBackgrounds, quickSpells, tables, validate } from './schema.js';
import { SPELLS, VARIETIES, findSpell } from './hekau.js';

// Creation chart p. 56, explained on pp. 57-60. Spells and rituals p. 78.
export const pools={attributes:[6,4,3], abilities:[11,7,4]};
export const points={backgrounds:3, reborn:{attributes:2,abilities:5,backgrounds:2}, hekau:3, spells:2, rituals:2, mortal:5, freebies:15, flaws:7};
export const costs={attributes:5, abilities:2, hekau:5, backgrounds:1, balance:4, spells:1, willpower:1};
export const maximums={attributes:5, abilities:5, hekau:3, backgrounds:5, balance:3, willpower:10};

const sum=values=>values.reduce((a,b)=>a+b,0);
const names={attributes:Object.values(attributes).flat(), abilities:Object.values(allAbilities).flat(), backgrounds, hekau};

export function draft() {
  const {identity,specialities}=blank();
  const none=()=>({attributes:{},abilities:{},backgrounds:{}});
  // mortal holds the Second Life's dots, reborn what the union adds, extras the freebies.
  return {identity,specialities,mortal:none(),reborn:none(),hekau:{},spells:[],merits:[],flaws:[],
    extras:{...none(),hekau:{}}};
}

// Points a Merit or Flaw is worth to this Amenti, for the book's own ones.
export function worth(kind,name,type) {
  const row={merits,flaws}[kind][name];
  return row ? row[1]?.[type] ?? row[0] : null;
}

const level1=(paths,kind)=>SPELLS.filter(s=>s.level===1 && s.kind===kind && paths.includes(s.path));
// A path can offer fewer than two rituals, unless one of them comes in varieties.
export const freeSpells=(paths,kind)=>{
  const list=level1(paths,kind);
  return list.some(s=>VARIETIES.test(s.name)) ? 2 : Math.min(2,list.length);
};

// The three layers stay apart, so going back a step can never create free dots.
export function evaluate(d) {
  const sheet=blank(), errors={}, warnings=[];
  const fail=(step,reason)=>(errors[step]??=[]).push(reason);
  const type=amenti[d.identity.amenti];
  sheet.identity={...d.identity};
  sheet.specialities={...d.specialities};

  for (const [key,label] of [['name','a name'],['concept','a concept'],['nature','a Nature'],['demeanor','a Demeanor'],['amenti','an Amenti']]) {
    if (!d.identity[key].trim()) fail('Identity','Enter '+label+'.');
  }
  for (const [key,list] of Object.entries(choices)) {
    if (d.identity[key].trim() && !list.includes(d.identity[key])) fail('Identity','Choose a listed '+(key==='amenti'?'Amenti':key[0].toUpperCase()+key.slice(1))+'.');
  }

  // Second Life
  for (const [section,groups] of [['attributes',attributes],['abilities',allAbilities]]) {
    const title=section==='attributes'?'Attributes':'Abilities';
    const totals=Object.values(groups).map(list=>sum(list.map(n=>d.mortal[section][n]||0))).sort((a,b)=>b-a);
    if (totals.join()!==pools[section].join()) fail(title,'Allocate '+pools[section].join(' / ')+' in any priority order.');
  }
  if (Object.values(d.mortal.abilities).some(v=>v>3)) fail('Abilities','Start with at most three dots per Ability.');
  const mortalPoints=sum(Object.values(d.mortal.backgrounds));
  if (mortalPoints!==points.backgrounds) fail('Backgrounds','Spend three points. '+mortalPoints+' spent.');
  if (Object.entries(d.mortal.backgrounds).some(([n,v])=>v && !mortalBackgrounds.includes(n))) {
    fail('Backgrounds','A mortal life offers only '+mortalBackgrounds.join(', ')+'.');
  }

  // Rebirth
  for (const [section,label] of [['attributes','Attribute dots'],['abilities','Ability dots'],['backgrounds','Background points']]) {
    const used=sum(Object.values(d.reborn[section])), all=points.reborn[section];
    if (used!==all) fail('Rebirth','Add '+all+' '+label+'. '+used+' added.');
  }

  // Everything together
  let spent=0, mortalSpent=0;
  for (const [section,list] of Object.entries(d.extras)) {
    if (typeof list!=='object') continue;
    const n=sum(Object.values(list))*costs[section];
    spent+=n;
    if (section==='backgrounds') mortalSpent+=sum(mortalBackgrounds.map(b=>list[b]||0));
    else if (section!=='hekau') mortalSpent+=n;
  }
  for (const key of ['balance','willpower']) spent+=(d.extras[key]||0)*costs[key];
  mortalSpent+=(d.extras.willpower||0)*costs.willpower;

  const total=(section,name)=>['mortal','reborn','extras'].reduce((n,layer)=>n+(d[layer][section]?.[name]||0),0);
  for (const name of names.attributes) sheet.attributes[name]=1+total('attributes',name);
  for (const name of names.abilities) sheet.abilities[name]=total('abilities',name);
  for (const name of hekau) sheet.hekau[name]=(d.hekau[name]||0)+(d.extras.hekau[name]||0);
  const owned=backgrounds.map(name=>({name,value:total('backgrounds',name)})).filter(r=>r.value);
  owned.slice(0,6).forEach((row,i)=>{sheet.backgrounds[i]=row;});
  if (owned.length>6) fail('Freebies','The sheet has room for six Backgrounds.');
  for (const [section,list] of [['attributes',Object.entries(sheet.attributes)],['abilities',Object.entries(sheet.abilities)],
    ['backgrounds',owned.map(r=>[r.name,r.value])]]) {
    for (const [name,value] of list) if (value>maximums[section]) fail('Freebies',name+' cannot start above five.');
  }

  sheet.balance=1+(d.extras.balance||0);
  sheet.willpower=5+(d.extras.willpower||0);
  sheet.sekhem=sheet.balance;
  sheet.willBoxes=sheet.willBoxes.map((_,i)=>i<sheet.willpower?1:0);
  sheet.sekhemBoxes=sheet.sekhemBoxes.map((_,i)=>i<sheet.sekhem?1:0);
  if (sheet.balance>maximums.balance) fail('Freebies','Balance cannot start above three.');
  if (sheet.willpower>maximums.willpower) fail('Freebies','Willpower cannot pass ten.');

  // Hekau
  const dots=sum(Object.values(d.hekau));
  if (dots!==points.hekau) fail('Hekau','Allocate three dots. '+dots+' allocated.');
  if (type?.path && !d.hekau[type.path]) fail('Hekau','Put at least one dot in '+type.path+', the path of the '+d.identity.amenti+'.');
  const cap=Math.min(sheet.balance,maximums.hekau);
  for (const name of hekau) if (sheet.hekau[name]>cap) {
    fail('Hekau',name+' cannot exceed '+(cap<maximums.hekau?'Balance ('+cap+'). Spread the dots or raise Balance with freebies.':'three.'));
  }
  const paths=hekau.filter(name=>sheet.hekau[name]);
  const known=d.spells.map(name=>({name,spell:findSpell(name)}));
  if (new Set(d.spells.map(n=>n.toLowerCase())).size!==d.spells.length) fail('Hekau','Remove the spell that is listed twice.');
  let free=0;
  for (const [kind,label] of [['Spell','spell'],['Ritual','ritual']]) {
    const have=known.filter(({spell})=>spell?.kind===kind && spell.level===1).length, want=freeSpells(paths,kind);
    free+=Math.min(2,have);
    if (paths.length && have<want) fail('Hekau','Choose '+(want-have)+' more level one '+label+(want-have>1?'s':'')+'.');
  }
  for (const {name,spell} of known) {
    if (!spell) { fail('Hekau',name+' is not in the rulebook. Add your own spells on the finished sheet.'); continue; }
    if (sheet.hekau[spell.path]<spell.level) fail('Hekau',name+' needs '+spell.path+' '+spell.level+'.');
    else if (spell.level>1 && learnt(d.spells,spell.path,spell.level-1)<2) {
      fail('Hekau',name+' needs two level '+(spell.level-1)+' spells or rituals of '+spell.path+' first.');
    }
  }
  spent+=(d.spells.length-free)*costs.spells;
  sheet.spells=sheet.spells.map((row,i)=>known[i]?{Name:known[i].name,Level:String(known[i].spell?.level??'')}:row);
  sheet.spellNotes=Array.from({length:quickSpells},(_,i)=>d.spells[i]||'');
  if (d.spells.length>tables.spells[0]) fail('Hekau','The sheet has room for '+tables.spells[0]+' spells and rituals.');

  // Merits and Flaws
  const has=(kind,name)=>d[kind].some(r=>r.name===name);
  for (const kind of ['merits','flaws']) {
    const column=kind==='merits'?['Merit','Cost']:['Flaw','Bonus'];
    if (d[kind].length>tables[kind][0]) fail('Merits','The sheet has room for seven '+(kind==='merits'?'Merits':'Flaws')+'.');
    d[kind].slice(0,tables[kind][0]).forEach((row,i)=>{
      sheet[kind][i]={[column[0]]:row.name,Type:'',[column[1]]:String(row.points)};
    });
    if (d[kind].some(r=>!r.name.trim() || !Number.isInteger(r.points) || r.points<1 || r.points>7)) {
      fail('Merits','Give every entry a name and one to seven points.');
    }
  }
  const barred=(type?.without||[]).filter(name=>total('backgrounds',name) || has('flaws',name));
  for (const name of barred) fail(backgrounds.includes(name)?'Rebirth':'Merits',d.identity.amenti+' cannot take '+name+'.');
  if (has('flaws','Lifeblood')) {
    for (const name of ['Immune to Disease','Immune to Poisons']) if (has('merits',name)) fail('Merits','Lifeblood rules out '+name+'.');
    if (total('backgrounds','Vessel')) fail('Merits','Lifeblood rules out the Vessel Background.');
  }
  if (has('flaws','Anachronism')) warnings.push('Anachronism · no modern Abilities, and no Ability above Memory. Check this with your Storyteller.');

  // Freebies
  const bonus=sum(d.flaws.map(r=>Number(r.points)||0)), price=sum(d.merits.map(r=>Number(r.points)||0));
  if (bonus>points.flaws) fail('Merits','Flaws can give at most seven points.');
  spent+=price;
  const budget=points.freebies+Math.min(points.flaws,bonus), left=budget-spent;
  if (left) fail('Freebies',left<0?'Over budget by '+(-left)+'.':'Spend the remaining '+left+' freebie point'+(left===1?'':'s')+'.');
  if (mortalSpent<points.mortal) fail('Freebies','Five of the points belong to the Second Life. Spend them on Attributes, Abilities, Willpower or '+mortalBackgrounds.slice(0,-1).join(', ')+' and Resources.');
  for (const error of validate(sheet).errors) fail('Review',error);
  return {sheet,errors,warnings,spent,budget,left,mortalSpent,valid:!Object.keys(errors).length};
}

// How many spells and rituals of one level of a path are on a list of names.
export function learnt(list,path,level) {
  return list.map(findSpell).filter(s=>s?.path===path && s.level===level).length;
}
