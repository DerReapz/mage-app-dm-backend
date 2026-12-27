import { balance } from '../mage-ascension-2e/experience.js';
import { attributes, allAbilities, amenti, backgrounds, hekau, validate } from './schema.js';
import { SPELLS, VARIETIES, findSpell } from './hekau.js';
import { learnt } from './creation.js';
import { updateTrack } from './tracks.js';
import { historyOf } from '../experienceLog.js';

const {append,award}=historyOf(validate);
export { award, balance };
const known=sheet=>sheet.spells.map(row=>row.Name).filter(name=>name.trim());

// What can be bought now. Prices p. 146, one dot at a time from the current rating.
export function groups(sheet) {
  const names=known(sheet), have=new Set(names.map(name=>findSpell(name)?.name));
  const spells=Object.fromEntries(hekau.filter(path=>sheet.hekau[path]).map(path=>[path+' spells and rituals',
    SPELLS.filter(s=>s.path===path && s.level<=sheet.hekau[path] && (!have.has(s.name) || VARIETIES.test(s.name))).map(s=>s.name)]));
  return {
    Attributes:Object.values(attributes).flat(), ...allAbilities, Hekau:hekau, Advantages:['Balance','Willpower'],
    Backgrounds:[...new Set([...sheet.backgrounds.map(r=>r.name.trim()).filter(Boolean),...backgrounds])], ...spells,
  };
}

export function favored(sheet,path) {
  return amenti[sheet.identity.amenti]?.path===path;
}

function trait(sheet,name) {
  const spell=SPELLS.find(s=>s.name===name);
  if (spell) return {kind:'spell',spell,from:0,to:spell.level,cost:spell.level};
  if (name==='Balance') return {kind:'balance',from:sheet.balance,cost:sheet.balance*7,max:10};
  if (name==='Willpower') return {kind:'willpower',from:sheet.willpower,cost:Math.max(1,sheet.willpower),max:10};
  // An Attribute may follow Balance above five (p. 142).
  if (Object.hasOwn(sheet.attributes,name)) return {kind:'attributes',from:sheet.attributes[name],cost:Math.max(1,sheet.attributes[name])*4,max:Math.max(5,sheet.balance)};
  if (Object.hasOwn(sheet.abilities,name)) return {kind:'abilities',from:sheet.abilities[name],cost:sheet.abilities[name]*2||3,max:5};
  if (hekau.includes(name)) {
    const from=sheet.hekau[name], factor=sheet.identity.amenti==='Udja-sen'?5:favored(sheet,name)?4:6;
    return {kind:'hekau',from,cost:from*factor||7,max:5};
  }
  const i=sheet.backgrounds.findIndex(r=>r.name.trim()===name);
  if (i<0 && !backgrounds.includes(name)) throw new Error('Choose a trait that can be raised with XP.');
  const from=i<0?0:sheet.backgrounds[i].value;
  return {kind:'backgrounds',i,from,cost:from*3||4,max:5};
}

export function quote(sheet,name,{learned,judged,variety=''}={}) {
  const t={name,...trait(sheet,name)}, errors=[];
  t.to??=t.from+1;
  if (t.kind==='spell') {
    const {path,level}=t.spell, names=known(sheet);
    t.title=VARIETIES.test(name)?name+': '+variety.trim():name;
    if (VARIETIES.test(name) && !variety.trim()) errors.push('Name the variety. Each one is learned separately.');
    if (names.some(n=>n.toLowerCase().trim()===t.title.toLowerCase())) errors.push('Already known.');
    if (sheet.hekau[path]<level) errors.push('Raise '+path+' first.');
    if (level>1 && learnt(names,path,level-1)<2) errors.push('Learn two level '+(level-1)+' spells or rituals of '+path+' first.');
  } else if (t.to>t.max) {
    errors.push(t.kind==='attributes' && t.max<10?'Raise Balance to go above '+t.max+'.':'Already at maximum.');
  } else if (t.kind==='hekau' && t.to>sheet.balance) errors.push('No Hekau path may exceed Balance.');
  if (t.kind==='balance' && judged!==true) errors.push('Confirm the judgment.');
  if (t.kind==='backgrounds' && t.i<0 && sheet.backgrounds.every(r=>r.name.trim())) errors.push('Free a Background line on Sheet I first.');
  t.study=!['balance','willpower'].includes(t.kind);
  if (t.study && learned!==true) errors.push('Confirm that this was earned in play.');
  if (balance(sheet)<t.cost) errors.push('Not enough XP.');
  return {...t,errors};
}

const put=(list,i,value)=>list.map((old,j)=>j===i?value:old);

export function advance(sheet,name,options={}) {
  const t=quote(sheet,name,options);
  if (t.errors.length) throw new Error(t.errors.join(' '));
  let next={...sheet}, text=name+' '+t.from+' → '+t.to;
  if (t.kind==='spell') {
    const row={Name:t.title,Level:String(t.spell.level)}, line=sheet.spells.findIndex(r=>!r.Name.trim());
    next.spells=line<0?[...sheet.spells,row]:put(sheet.spells,line,row);
    // Sheet I has six lines for the ones used most.
    next.spellNotes=put(sheet.spellNotes,sheet.spellNotes.findIndex(v=>!v.trim()),t.title);
    text='Learned '+t.title;
  } else if (t.kind==='willpower') next=updateTrack(sheet,['willpower'],t.to);
  else if (t.kind==='balance') {
    next.balance=t.to;
    // Balance lifts the limit on Sekhem. The new point starts empty (p. 146).
    if (sheet.sekhem===t.from) next=updateTrack(updateTrack(next,['sekhem'],t.to),['sekhemBoxes',t.to-1],2);
  } else if (t.kind==='backgrounds') {
    const i=t.i<0?sheet.backgrounds.findIndex(r=>!r.name.trim()):t.i;
    next.backgrounds=put(sheet.backgrounds,i,{name,value:t.to});
  } else next[t.kind]={...sheet[t.kind],[name]:t.to};
  return append(next,-t.cost,text,options.note);
}
