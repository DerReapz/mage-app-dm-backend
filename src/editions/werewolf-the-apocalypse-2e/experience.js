import { balance } from '../mage-ascension-2e/experience.js';
import { historyOf } from '../experienceLog.js';
import { attributes, abilities, tracks, validate } from './schema.js';
import { GIFTS, findGift, listsOf } from './gifts.js';
import { updateTrack } from './tracks.js';

const {append,award}=historyOf(validate);
export { award, balance };
const title=s=>s[0].toUpperCase()+s.slice(1);
const known=sheet=>new Set(sheet.gifts.map(name=>findGift(name)?.name).filter(Boolean));

// What can be bought now. Prices p. 188, one dot at a time from the current rating.
export function groups(sheet) {
  const have=known(sheet), own=listsOf(sheet.identity);
  const open=GIFTS.filter(g=>g.level<=sheet.rank && !have.has(g.name));
  const names=list=>[...new Set(list.map(g=>g.name))];
  const mine=own.filter(Boolean).map(group=>[group+' Gifts',names(open.filter(g=>g.group===group))]);
  const near=new Set(mine.flatMap(([,list])=>list));
  return {
    Attributes:Object.values(attributes).flat(), ...abilities, Advantages:tracks.map(title), Backgrounds:['Totem'],
    ...Object.fromEntries(mine), 'Gifts of others':names(open).filter(name=>!near.has(name)).sort(),
  };
}

function trait(sheet,name,{taught}={}) {
  const gift=GIFTS.some(g=>g.name===name) && findGift(name,sheet.identity);
  // A Gift taught by another Garou instead of a spirit costs one point more (p. 114).
  if (gift) {
    const own=listsOf(sheet.identity).includes(gift.group);
    return {kind:'gift',gift,own,from:0,to:gift.level,cost:gift.level*(own?3:5)+(taught?1:0)};
  }
  const track=tracks.find(key=>title(key)===name);
  if (track) return {kind:'track',track,from:sheet[track],cost:Math.max(1,sheet[track])*(track==='gnosis'?2:1),max:10};
  if (Object.hasOwn(sheet.attributes,name)) return {kind:'attributes',from:sheet.attributes[name],cost:Math.max(1,sheet.attributes[name])*4,max:5};
  if (Object.hasOwn(sheet.abilities,name)) return {kind:'abilities',from:sheet.abilities[name],cost:sheet.abilities[name]*2||3,max:5};
  if (name!=='Totem') throw new Error('Choose a trait that can be raised with XP.');
  const i=sheet.backgrounds.findIndex(r=>r.name.trim()===name);
  return {kind:'totem',i,from:i<0?0:sheet.backgrounds[i].value,cost:1,max:5};
}

export function quote(sheet,name,options={}) {
  const t={name,...trait(sheet,name,options)}, errors=[];
  t.to??=t.from+1;
  if (t.kind==='gift') {
    if (known(sheet).has(name)) errors.push('Already known.');
    if (t.gift.level>sheet.rank) errors.push('Needs Rank '+t.gift.level+'.');
  } else if (t.to>t.max) errors.push('Already at maximum.');
  if (t.kind==='totem' && t.i<0 && sheet.backgrounds.every(r=>r.name.trim())) errors.push('Free a Background line on Sheet I first.');
  if (options.learned!==true) errors.push('Confirm that this was earned in play.');
  if (balance(sheet)<t.cost) errors.push('Not enough XP.');
  return {...t,errors};
}

const put=(list,i,value)=>list.map((old,j)=>j===i?value:old);
export function advance(sheet,name,options={}) {
  const t=quote(sheet,name,options);
  if (t.errors.length) throw new Error(t.errors.join(' '));
  let next={...sheet}, text=name+' '+t.from+' → '+t.to;
  if (t.kind==='gift') {
    const line=sheet.gifts.findIndex(v=>!v.trim());
    next.gifts=line<0?[...sheet.gifts,name]:put(sheet.gifts,line,name);
    text='Learned '+name;
  } else if (t.kind==='track') next=updateTrack(sheet,[t.track],t.to);
  else if (t.kind==='totem') {
    next.backgrounds=put(sheet.backgrounds,t.i<0?sheet.backgrounds.findIndex(r=>!r.name.trim()):t.i,{name,value:t.to});
  } else next[t.kind]={...sheet[t.kind],[name]:t.to};
  return append(next,-t.cost,text,options.note);
}
