import { attributes, abilities, extraAbilities, hekau, identity, tables } from './schema.js';
import { balance } from './experience.js';
import { settle } from './tracks.js';
import { onPaper } from '../../cabal/cabal.js';
import { pen } from '../pen.js';
export { paper } from './artwork.js';

// The blank pages of the 4-page interactive sheet at 180 dpi, without annotations.
// All coordinates are its 603 x 783 points, measured from the top left.
export const width=603, height=783;
export const sketch=[315,600,255,140];
const label=k=>k.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
const columns=[166.4,340.4,513.4];
// Where the space for a speciality begins, after each printed name.
const starts={
  attributes:[91,94,89,269,290,280,449,452,419],
  abilities:[94,92,99,78,81,93,102,112,94,102,98,102,283,252,250,268,266,252,278,286,262,256,262,279,448,456,446,450,438,459,416,448,442,428,440,432],
};
const healthRows=[610.4,622.4,633.6,645.6,657.6,669.6,681.6,693.6,705.6,717.6,729.6,741.6];

// Abilities the sheet has no line for go after the player's own Other Traits.
export function otherTraits(sheet) {
  const own=sheet.otherTraits.filter(row=>row.name.trim() || row.value);
  const extra=Object.values(extraAbilities).flat().filter(name=>sheet.abilities[name])
    .map(name=>({name:name+(sheet.specialities[name].trim()?' · '+sheet.specialities[name].trim():''),value:sheet.abilities[name]}));
  return extra.length?[...own,...extra]:sheet.otherTraits;
}

export function paint(canvas,sheet,page,extra=[],pdf=null) {
  const s=settle(sheet);
  const {c,field,stroke,mark,dots,erase}=pen(canvas,{width,height,extra,pdf});
  const rating=(x,y,n)=>{
    dots(x,y,Math.min(5,n),8.55);
    if (n>5) field('Rating',String(n),x+37,y+3,x+53,1,8);
  };
  const track=(y,n)=>dots(235,y,n,14.85);
  const spent=(y,boxes)=>boxes.forEach((v,i)=>{if(v===2) mark(236+i*14.9,y,2);});
  if (page===0) {
    identity.forEach((k,i)=>field(label(k),s.identity[k],[82,84,103,263,279,271,439,448,458][i],[115,132,149][i%3],[220,394,572][Math.floor(i/3)],1,11));
    for (const [section,groups,top] of [['attributes',attributes,208],['abilities',abilities,299]]) {
      const names=Object.values(groups).flat(), rows=names.length/3;
      names.forEach((name,i)=>{
        const x=columns[Math.floor(i/rows)], y=top+13*(i%rows);
        rating(x,y,s[section][name]);
        field(name,s.specialities[name],starts[section][i]+1,y+2,x-4,1,9);
      });
    }
    s.backgrounds.forEach((r,i)=>{
      field('Background '+(i+1),r.name,49,510+13*i,163);
      rating(columns[0],508+13*i,r.value);
    });
    hekau.forEach((name,i)=>rating(columns[1],508+13*i,s.hekau[name]));
    s.spellNotes.forEach((v,i)=>field('Spell or ritual '+(i+1),v,396,510+13*i,552));
    otherTraits(s).slice(0,6).forEach((r,i)=>{
      field('Other trait '+(i+1),r.name,49,614+13*i,163);
      rating(columns[0],612+13*i,r.value);
    });
    track(608.8,s.balance);
    track(661.6,s.willpower);
    spent(673.6,s.willBoxes);
    track(727.6,s.sekhem);
    spent(739.6,s.sekhemBoxes);
    s.health.forEach((v,i)=>{
      const y=healthRows[i];
      mark(540.4,y,Math.min(2,v));
      if (v===3) { stroke(536,y,544.8,y); stroke(540.4,y-4.4,540.4,y+4.4); }
    });
    const xp=s.xpLog?.length?balance(s)+' XP available ':'';
    field('Experience',xp+(s.experience||''),57,738,197,1);
  }
  if (page===1) {
    const table=(key,cols,y,step=13)=>s[key].forEach((row,i)=>tables[key][1].forEach((name,j)=>
      field(label(key)+' '+(i+1)+' · '+name,row[name],cols[j][0],y+i*step,cols[j][1],1,9)));
    table('merits',[[50,160],[166,235],[242,283]],167);
    table('flaws',[[320,430],[436,505],[512,553]],167);
    const traits=otherTraits(s);
    traits.slice(6,15).forEach((r,i)=>{
      const x=columns[Math.floor(i/3)], y=296.5+13*(i%3);
      field('Other trait '+(i+7),r.name,x-117,y+2,x-4);
      rating(x,y,r.value);
    });
    for (const r of traits.slice(15)) extra.push(['Other trait',r.name+' '+r.value]);
    s.spells.forEach((row,i)=>{
      if (i<32) {
        const x=i<16?50:320, y=391+13*(i%16);
        field('Spell or ritual '+(i+1),row.Name,x,y,x+185);
        field('Spell or ritual '+(i+1)+' · Level',row.Level,x+192,y,x+233);
      } else if (row.Name.trim()) extra.push(['Spell or ritual '+(i+1),row.Name+(row.Level.trim()?' · Level '+row.Level:'')]);
    });
    table('weapons',[[52,168],[170,211],[212,249],[250,288],[289,325],[326,364],[365,399]],658,16.3);
    field('Armor class',s.armor.class,440,661,553);
    field('Armor rating',s.armor.rating,445,674,553);
    field('Armor penalty',s.armor.penalty,454,687,553);
    field('Armor description',s.armor.description,411,713,553,3);
  }
  if (page===2) {
    const notes=s.page3Notes;
    [['allies','influence'],['contacts','resources'],['fame','status'],['other','other2']].forEach((pair,i)=>
      pair.forEach((key,j)=>field(label(key),notes[key],j?320:50,i<3?167+78*i:401,j?553:283,4)));
    field('Other background',notes.otherName,122,386,246);
    field('Other background 2',notes.otherName2,392,386,516);
    ['gearCarried','equipmentOwned'].forEach((key,j)=>s[key].forEach((v,i)=>{
      if (i<5) field(label(key)+' '+(i+1),v,j?320:50,506+13*i,j?553:283);
      else if (v.trim()) extra.push([label(key)+' '+(i+1),v]);
    }));
    field('Vessels',notes.vessels,50,597,283,5);
    field('Vehicles',notes.vehicles,320,597,553,5);
    field('Tomb location',notes.tombLocation,50,714,228,3);
    field('Tomb description',notes.tombDescription,238,714,553,3);
  }
  if (page===3) {
    const h=s.page4;
    field('History',h.history,50,154,553,18);
    [['Age',s.trueAge],['Apparent age',s.apparentAge],['Date of birth',s.dob],...['hair','eyes','race','nationality','height','weight','sex'].map(k=>[label(k),h[k]])]
      .forEach(([name,value],i)=>field(name,value,[72,117,111,71,74,74,105,81,85,68][i],428+13*i,209));
    field('Description',s.appearance,226,428,553,10);
    const members=onPaper(h.cabal.members).map(m=>({...m,x:86+1.72*m.x,y:612+1.2*m.y}));
    for (const link of h.cabal.links) {
      const a=members.find(m=>m.id===link.from), b=members.find(m=>m.id===link.to);
      if (!a || !b) continue;
      stroke(a.x,a.y,b.x,b.y);
      extra.push(['Group · '+a.name+' / '+b.name,link.label]);
    }
    for (const m of members) {
      erase(m.x-33,m.y-7,66,14);
      c.strokeRect(m.x-33,m.y-7,66,14);
      field('Group member',m.name,m.x-32,m.y+3,m.x+32,1,9);
    }
  }
}
