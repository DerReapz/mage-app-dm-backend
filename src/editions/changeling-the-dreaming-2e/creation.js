import { attributes, abilities, backgrounds, blank, bonus, choices, houses, identityNames, kiths, maxBruised, seemings, tracks, validate } from './schema.js';
import { findArt } from './arts.js';
import { closed, conflicts, prices, readTrait } from './traits.js';
import { isTrack, settle, updateTrack } from './tracks.js';
import { withField } from '../withField.js';

// Creation chart p. 122, explained on pp. 118-121.
export const pools={attributes:[7,5,3], abilities:[13,9,5]};
export const points={backgrounds:5, arts:3, realms:5, freebies:15, flaws:7};
export const costs={attributes:5, abilities:2, backgrounds:1, arts:5, realms:3, glamour:3, willpower:2};

const sum=values=>values.reduce((a,b)=>a+b,0);
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];

// What the sheet says about a kith. The rulebook has the full text.
export function birthrights(identity) {
  const kith=kiths[identity.kith];
  if (!kith) return '';
  return kith.birthrights.join(', ')+' / '+kith.frailty+' (p. '+kith.page+')';
}
const starting=({seeming,house})=>{
  const {glamour,willpower,banality}=seemings[seeming]??{glamour:0,willpower:0,banality:0};
  return {glamour,willpower,banality:banality+(seemings[seeming]?houses[house]?.banality??0:0)};
};
const traitsOf=sheet=>sheet.otherTraits.map(readTrait).filter(Boolean);

// A new character is written straight onto a sheet. These are the empty places.
export function draft() {
  return settle({...blank(),glamour:0,willpower:0,banality:0});
}

// One change to the sheet of a new character. What the kith, seeming and house give follows
// along, and what only changes in play stays as it is.
export function fill(sheet,path,value) {
  const [key]=path;
  if (['banality','temporaryBanality','health','chimerical','extraBruised'].includes(key) || key.endsWith('Boxes')) return sheet;
  let next;
  if (key==='attributes') {
    const gift=bonus(sheet.identity)[path[1]]??0;
    next=withField(sheet,path,Math.min(5,Math.max(1,value-gift))+gift);
  } else if (isTrack(key)) next=updateTrack(sheet,path,Math.min(10,Math.max(starting(sheet.identity)[key],value)));
  else next=withField(sheet,path,value);
  if (key==='identity') {
    const old=sheet.identity, now=next.identity, before=starting(old), after=starting(now);
    next.attributes=Object.fromEntries(Object.entries(sheet.attributes).map(([name,n])=>[name,n-(bonus(old)[name]??0)+(bonus(now)[name]??0)]));
    for (const track of tracks) next=updateTrack(next,[track],Math.min(10,sheet[track]-before[track]+after[track]));
    next.banality=after.banality;
    if (sheet.birthrights===birthrights(old)) next.birthrights=birthrights(now);
  }
  const {kith,seeming}=next.identity;
  next.extraBruised=Math.min(maxBruised,(kiths[kith]?.bruised?.[seeming]??0)+(traitsOf(next).some(t=>t.name==='Huge Size')?1:0));
  return next;
}

// Shares the dots of a section between the chart and the freebies. The groups take the
// chart's pools in the order that uses the most of them.
function share(section,sheet) {
  const free=section==='attributes'?name=>1+(bonus(sheet.identity)[name]??0):()=>0, most=section==='abilities'?3:5;
  const groups=Object.values(section==='attributes'?attributes:abilities).map(names=>names.map(name=>Math.max(0,sheet[section][name]-free(name))));
  const all=sum(groups.flat()), fits=groups.map(list=>sum(list.map(n=>Math.min(most,n))));
  const used=Math.max(...orders.map(order=>sum(order.map((pool,i)=>Math.min(pools[section][pool],fits[i])))));
  return {used,of:sum(pools[section]),extra:all-used};
}
function pool(section,values) {
  const all=sum(values), used=Math.min(all,points[section]);
  return {used,of:points[section],extra:all-used};
}

export function evaluate(sheet) {
  const errors={}, warnings=[];
  const fail=(part,reason)=>(errors[part]??=[]).push(reason);
  const {kith,seeming,house}=sheet.identity;

  for (const key of ['name','court','seelieLegacy','unseelieLegacy','house','seeming','kith']) {
    const value=sheet.identity[key], label=identityNames[key]??key;
    // Only the sidhe are born into a house.
    if (!value.trim() && key==='house' && kith!=='Sidhe') continue;
    if (!value.trim()) fail('Identity',choices[key]?'Choose '+(key==='unseelieLegacy'?'an ':'a ')+label+'.':'Enter a '+label+'.');
    else if (choices[key] && !choices[key].includes(value)) fail('Identity','Choose a listed '+label+'.');
  }
  if (house && house!=='Unaffiliated' && kith && kith!=='Sidhe') warnings.push('House · a commoner needs the Storyteller’s permission to belong to one.');
  if (houses[house] && !houses[house].page) warnings.push('House '+house+' · the rulebook only shows its arms. Agree on its boon and flaw with your Storyteller.');
  if (!sheet.threshold.trim()) warnings.push('No Musing or Ravaging Threshold yet. It can be added later.');

  const dots={attributes:share('attributes',sheet),abilities:share('abilities',sheet),
    ...Object.fromEntries(['backgrounds','arts'].map(key=>[key,pool(key,sheet[key].map(row=>row.value))])),realms:pool('realms',Object.values(sheet.realms))};
  for (const [section,label] of [['attributes','Attributes'],['abilities','Abilities'],['backgrounds','Backgrounds'],['arts','Arts'],['realms','Realms']]) {
    const {used,of}=dots[section], rest=of-used;
    if (rest) fail(label,(pools[section]?'Divide '+pools[section].join(' / ')+' between the three columns. ':'')+rest+(rest===1?' dot is':' dots are')+' left.');
  }
  for (const [section,label,known] of [['backgrounds','Backgrounds',name=>backgrounds.includes(name)],['arts','Arts',findArt]]) {
    const rows=sheet[section].filter(row=>row.value || row.name.trim()), names=rows.map(row=>row.name.trim());
    if (rows.some(row=>!row.name.trim())) fail(label,'Write a name beside every line with dots.');
    if (rows.some(row=>!row.value)) fail(label,'Give every line at least one dot, or empty it.');
    const twice=names.find((name,i)=>name && names.indexOf(name)!==i);
    if (twice) fail(label,twice+' is listed twice.');
    for (const name of new Set(names)) if (name && !known(name)) warnings.push(name+' is not in this rulebook. Agree on it with your Storyteller.');
  }

  const listed=traitsOf(sheet), taken=listed.map(t=>t.kind+t.name);
  for (const {kind,name,points:cost} of listed) {
    const {low,high}=prices(kind,name)??{low:1,high:7};
    if (!name) fail('Merits','Name each Merit and Flaw.');
    else if (cost<low || cost>high) fail('Merits',name+' is worth '+(low===high?low:low+' to '+high)+'. Write it as '+name+' ('+(kind==='merits'?'Merit ':'Flaw ')+low+').');
    if (closed[kith]?.includes(name)) fail('Merits',name+' is not open to '+(kith==='Sidhe'?'the sidhe':'a sluagh')+'.');
  }
  const twice=listed.find((t,i)=>taken.indexOf(t.kind+t.name)!==i);
  if (twice) fail('Merits',twice.name+' is listed twice.');
  const has=name=>listed.some(t=>t.name===name);
  for (const [a,b] of conflicts) if (has(a) && has(b)) fail('Merits',a+' and '+b+' cannot go together.');
  if (taken.includes('meritsWinged') && taken.includes('flawsWinged')) fail('Merits','Choose Winged as a Merit or as a Flaw.');
  if (has('Short') && kith==='Troll' && seeming!=='Childling') fail('Merits','Of the trolls, only childlings can be Short.');
  if (has('Surreal Beauty') && sheet.attributes.Appearance<5) fail('Merits','Surreal Beauty needs Appearance 5.');
  if (has('Disfigured')) warnings.push('Disfigured sets Appearance to zero on the finished sheet.');

  for (const [name,text] of [['Treasures','treasure'],['Chimera (Companion)','companion'],['Chimera (Item)','chimerical item']]) {
    if (sheet.backgrounds.some(row=>row.name===name)) warnings.push(name+' · agree on the '+text+' with your Storyteller and write it on Sheet II.');
  }

  const start=starting(sheet.identity), worth=kind=>sum(listed.filter(t=>t.kind===kind).map(t=>t.points));
  const gained=Math.min(points.flaws,worth('flaws'));
  if (worth('flaws')>points.flaws) warnings.push('Flaws give at most '+points.flaws+' freebie points, however many you take.');
  const spent=sum(Object.entries(dots).map(([section,{extra}])=>extra*costs[section]))+sum(tracks.map(key=>(sheet[key]-start[key])*costs[key]))+worth('merits');
  const left=points.freebies+gained-spent;
  if (left) fail('Freebies',left<0?'Over budget by '+(-left)+'.':left+' freebie point'+(left===1?' is':'s are')+' left.');

  const ready=settle({...sheet,attributes:{...sheet.attributes,...(has('Disfigured')?{Appearance:0}:{})}});
  for (const error of validate(ready).errors) fail('Sheet',error);
  return {sheet:ready,errors,warnings,dots,spent,gained,left,valid:!Object.keys(errors).length};
}
