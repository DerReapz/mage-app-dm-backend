import { balance } from '../mage-ascension-2e/experience.js';
import { historyOf } from '../experienceLog.js';
import { abilities, attributeCap, attributes, realms, tracks, validate } from './schema.js';
import { arts } from './arts.js';
import { updateTrack } from './tracks.js';

const {append,award}=historyOf(validate);
export { award, balance };
const title=s=>s[0].toUpperCase()+s.slice(1);
const same=name=>row=>row.name.trim().toLowerCase()===name.trim().toLowerCase();

// Arts of the player's own can be raised as well.
export const groups=sheet=>({
  Attributes:Object.values(attributes).flat(), ...abilities, Tempers:tracks.map(title), Realms:realms,
  Arts:[...Object.keys(arts),...sheet.arts.map(row=>row.name.trim()).filter(name=>name && !Object.keys(arts).some(art=>same(art)({name})))],
});

// Prices p. 276, one dot at a time from the current rating.
function trait(sheet,name) {
  const track=tracks.find(key=>title(key)===name);
  if (track) return {kind:'track',track,from:sheet[track],cost:Math.max(1,sheet[track])*2,max:10};
  for (const [kind,step,first] of [['attributes',4,4],['abilities',2,3],['realms',3,5]]) {
    if (Object.hasOwn(sheet[kind],name)) return {kind,from:sheet[kind][name],cost:sheet[kind][name]*step||first,
      max:kind==='attributes'?attributeCap(sheet.identity,name):5};
  }
  if (!groups(sheet).Arts.includes(name)) throw new Error('Choose a trait that can be raised with XP.');
  const i=sheet.arts.findIndex(same(name)), from=i<0?0:sheet.arts[i].value;
  return {kind:'arts',i,from,cost:from*4||7,max:5};
}

// `affinity` is the Merit that makes one Art cheaper (p. 162), `mentor` the successes of the
// Mentor roll, which only helps with Arts and Realms (p. 276).
export function quote(sheet,name,{affinity,mentor=0,learned}={}) {
  const t={name,...trait(sheet,name)}, errors=[];
  t.to=t.from+1;
  t.taught=['arts','realms'].includes(t.kind);
  if (t.kind==='arts' && affinity) t.cost=Math.ceil(t.cost*.75);
  if (t.taught) t.cost=Math.max(1,t.cost-(Number.isInteger(mentor) && mentor>0?mentor:0));
  if (t.to>t.max) errors.push('Already at maximum.');
  if (learned!==true) errors.push('Confirm that this was earned in play.');
  if (balance(sheet)<t.cost) errors.push('Not enough XP.');
  return {...t,errors};
}

const put=(list,i,value)=>list.map((old,j)=>j===i?value:old);
export function advance(sheet,name,options={}) {
  const t=quote(sheet,name,options);
  if (t.errors.length) throw new Error(t.errors.join(' '));
  let next;
  if (t.kind==='track') next=updateTrack(sheet,[t.track],t.to);
  else if (t.kind==='arts') {
    const line=t.i<0?sheet.arts.findIndex(row=>!row.name.trim()):t.i, row={name,value:t.to};
    next={...sheet,arts:line<0?[...sheet.arts,row]:put(sheet.arts,line,row)};
  } else next={...sheet,[t.kind]:{...sheet[t.kind],[name]:t.to}};
  return append(next,-t.cost,name+' '+t.from+' → '+t.to,options.note);
}
