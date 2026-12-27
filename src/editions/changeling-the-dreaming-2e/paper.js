import { attributes, abilities, damageTracks, health, identityNames, ratedLines, realms, tracks, traitLines } from './schema.js';
import { balance } from './experience.js';
import { settle } from './tracks.js';
import { onPaper } from '../../cabal/cabal.js';
import { pen, wrap } from '../pen.js';
import { paper as artwork } from './artwork.js';

// The two blank pages of the rulebook's color sheet at 180 dpi. It has no page for
// Backgrounds, possessions or the motley chart, so those are ours, inside the frame of the
// first page. All coordinates are its 612 x 792 points, measured from the top left.
export const paper=[artwork[0],artwork[1],artwork[0],artwork[0]];
export const width=612, height=792;
export const sketch=[320,566,234,168];
const label=k=>identityNames[k]??k.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
export const left=57, right=554;
// Each column of the first sheet: where its text begins and ends, and its first circles.
export const columns=[{x:57,end:218,dots:182.3},{x:225,end:386,dots:349.5},{x:392,end:553,dots:516.8}];
// Where the space for a speciality begins, after each printed name.
export const starts={
  attributes:[95,98,93,266,283,276,438,443,412],
  abilities:[97,96,81,85,95,110,94,101,100,102,250,248,263,260,270,251,277,259,255,259,435,427,433,447,409,436,411,432,423,425],
};
// Places that the printed page and the sheet on screen share. Every y is a line of writing.
export const identityLines=[['name',93],['player',95],['chronicle',113],['court',264],['legacies',271],['house',267],['seeming',440],['kith',421],['motley',433]]
  .map(([key,start],i)=>({key,start,column:columns[Math.floor(i/3)],y:[121,135,149][i%3]+(i>2?2:0)}));
// The first circle of the i-th Attribute or Ability, and the distance to the next.
export function traitPlace(section,i) {
  const isAttr=section==='attributes', rows=isAttr?3:10, n=Math.floor(i/rows);
  return {column:columns[n], start:starts[section][i]+1, y:(isAttr?206.5+13.1*(i%rows):292.8+13.02*(i%rows))+(n===2?.8:.2*n),
    x:(isAttr?[182,349.8,514]:[182.4,349.2,517.2])[n], step:isAttr && n===2?8.55:7.8};
}
export const advantagePlace=(n,i)=>({column:columns[n], x:columns[n].dots, y:(n===2?470.8:470)+14*i, step:7.75});
export const temperPlaces=[['glamour',581.4,598],['willpower',645.4,662],['banality',707,723.6]];
export const damagePlace=(j,i)=>{
  const row=i-health.length, x=[485.7,530.7][j];
  // Extra Bruised levels stand to the left of the printed one.
  return row<0?{x,y:586+14*i}:{x:x-10.6*(row+1),y:586};
};
// The history sheet: the value, its printed name, where the first line starts, the other
// lines, the height of the first one, the end and the number of lines.
const h=296;
export const answers=[
  ['mortalName','Mortal Name',127,61,136,h,1],['faerieName','Faerie Name',124,61,152,h,1],['trueAge','Mortal Age',118,61,168,h,1],
  ['profession','Mortal Profession (if any)',186,61,184,h,2],['companions','Chimera/Companions/Treasures',469,314,136,551,5],
  ['mortalLook','Description · Mortal',96,61,241,h,7],['changelingLook','Description · Changeling',371,314,241,551,7],
  ['quirks','Quirks',100,61,375,554,2],['goals','Motivations & Goals',162,61,416,554,2],
  ['mortalLife','Identity · Mortal',97,61,475,h,7],['changelingLife','Identity · Changeling',371,314,475,551,7],
  ['oathcircle','Oathcircle',61,61,673,302,4],['notes','Other Notes',314,314,673,554,4],
];
export const equipmentPlace=[61,605,554,3];
export const noteBoxes=[['contacts','Contacts'],['dreamers','Dreamers'],['mentor','Mentor'],['remembrance','Remembrance'],
  ['resources','Resources'],['retinue','Retinue'],['title','Title']];
const bio=[['Mortal age','trueAge'],['Apparent age','apparentAge'],['Date of birth','dob'],...['hair','eyes','race','nationality','height','weight','sex'].map(k=>[label(k),k])];

export function paint(canvas,sheet,page,extra=[],pdf=null) {
  const s=settle(sheet);
  const {c,field,stroke,mark,dots,cover,erase,print,rule}=pen(canvas,{width,height,extra,pdf});
  const own=page>1 || !paper[page];
  // Without the publisher's page the same places get plain headings, circles and boxes.
  if (own && paper[page]) cover(50,101,512,648);
  else if (own) c.strokeRect(30,30,552,732);
  const head=(text,x,y,end)=>{print(text,x,y,13);rule(x,y+4,end);};
  const circle=(x,y,r=3.35)=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.stroke();};
  const square=(x,y)=>c.strokeRect(x-4.2,y-4.2,8.4,8.4);
  const rating=(x,y,n,step,drawn=own)=>{
    if (drawn) for (let i=0;i<5;i++) circle(x+step*i,y);
    dots(x,y,Math.min(5,n),step);
  };
  // A long answer whose first line starts after a printed name.
  function answer(name,value,start,x,y,end,count) {
    if (own) {if (start>x) print(name,x,y,10);for (let i=0;i<count;i++) rule(i?x:start,y+2+16*i,end);}
    const text=value.trim().split(/\r?\n/).map(line=>line.trim().replace(/\s+/g,' ')).join('\n');
    if (!text) return;
    c.font='10px Arial, sans-serif';
    const first=wrap(c,text,end-start-2)[0], rest=text.slice(first.length).trim(), before=extra.length;
    field(name,first,start,y,end);
    if (rest) field(name,rest,x,y+16,end,count-1,10,16);
    // What did not fit goes on in full, not from the second line.
    if (extra.length>before) extra.splice(before,extra.length,[name,text]);
  }
  if (page<2 && own) print('Changeling: The Dreaming',left,60,18);

  if (page===0) {
    const id={...s.identity,legacies:[s.identity.seelieLegacy,s.identity.unseelieLegacy].filter(v=>v.trim()).join(' / ')};
    for (const {key,start,column,y} of identityLines) {
      if (own) {print(label(key),column.x,y,10);rule(start,y+2,column.end);}
      field(label(key),id[key],start,y,column.end);
    }
    if (own) for (const [text,y] of [['Attributes',188],['Abilities',274]]) head(text,left,y,right);
    for (const [section,groups] of [['attributes',attributes],['abilities',abilities]]) {
      Object.values(groups).flat().forEach((name,i)=>{
        const {column:col,start,x,y,step}=traitPlace(section,i);
        const value=s[section][name];
        if (own) {print(name,col.x,y+2.5,10);rule(start,y+4,x-5);}
        rating(x,y,value,step);
        // The sheet has five circles. A kith can lift an Attribute further.
        if (value>5) field(name,'+'+(value-5),x-18,y+2.5,x-3,1,9);
        field(name,s.specialities[name],start,y+2.5,x-(value>5?19:5),1,9);
      });
    }
    // Five lines are printed. A sixth fits above the rule below them.
    const list=(name,rows,n)=>{
      const col=columns[n];
      if (own) head(name+'s',col.x,452,col.end);
      for (let i=0;i<Math.max(5,Math.min(ratedLines,rows.length));i++) {
        const row=rows[i]??{name:'',value:0}, {y}=advantagePlace(n,i), drawn=own || (i>4 && !!row.name.trim());
        if (drawn) rule(col.x,y+4,col.dots-5);
        field(name+' '+(i+1),row.name,col.x,y+2.5,col.dots-4);
        rating(col.dots,y,row.value,7.75,drawn);
      }
      rows.slice(ratedLines).forEach((row,i)=>{if (row.name.trim()) extra.push([name+' '+(i+ratedLines+1),row.name+' '+row.value]);});
    };
    list('Background',s.backgrounds,0);
    list('Art',s.arts,1);
    list('Realm',realms.filter(name=>s.realms[name]).map(name=>({name,value:s.realms[name]})),2);

    if (own) {head('Other Traits',left,563,218);head('Health',392,563,553);head('Ravaging/Musing Threshold',left,694,218);
      head('Birthrights/Frailties',392,694,553);print('Experience',left,735,13);c.strokeRect(141,721,48,21);rule(left,714,218);}
    s.otherTraits.forEach((v,i)=>{
      if (i<traitLines) field('Other trait '+(i+1),v,left,583+13*i,217);
      else if (v.trim()) extra.push(['Other trait '+(i+1),v]);
    });
    temperPlaces.forEach(([key,y,below])=>{
      if (own) {
        head(label(key),225,y-17,386);
        for (let i=0;i<10;i++) {circle(233+15.91*i,y,5);square(239+14.58*i,below);}
      }
      dots(233,y,s[key],15.91,4.1);
      for (let i=0;i<10;i++) if (key==='banality'?i<s.temporaryBanality:s[key+'Boxes'][i]===2) mark(239+14.58*i,below,2);
    });
    damageTracks.forEach(([key,name],j)=>{
      if (own) print(name,[470.7,515.7][j],574,8);
      const wound=(at,y,v)=>{
        mark(at,y,v);
        if (v===2) {stroke(at-4.6,y,at+4.6,y);stroke(at,y-4.6,at,y+4.6);}
      };
      s[key].forEach((v,i)=>{
        const row=i-health.length, {x:at,y}=damagePlace(j,i);
        if (row>=s.extraBruised) return;
        if (own || row>=0) square(at,y);
        wound(at,y,v);
      });
    });
    if (own) health.forEach(([name,penalty],i)=>print(name+(penalty?'  '+penalty:''),392,589+14*i,9));
    field('Ravaging/Musing Threshold',s.threshold,left,710,217);
    field('Birthrights/Frailties',s.birthrights,392,707,553,3);
    field('Experience',s.xpLog?.length?balance(s)+' XP':'',142,736,188,1,12);
    if (s.experience.trim()) extra.push(['Experience notes',s.experience]);
  }
  if (page===1) {
    const p=s.page2;
    if (own) for (const [text,y] of [['Character History Sheet',113],['Description',222],['Personality',357],['Identity',455],['Equipment',592]]) head(text,left,y,right);
    if (own) {head('Oathcircle',left,656,302);head('Other Notes',314,656,right);}
    for (const [key,name,start,x,y,end,count] of answers) answer(name,key==='trueAge'?s.trueAge:p[key],start,x,y,end,count);
    // Sheet III lists every item, so a full line here is not carried over.
    const shown=extra.length, [x,y,end,count]=equipmentPlace;
    field('Equipment',[...s.gearCarried,...s.equipmentOwned].filter(v=>v.trim()).join(', '),x,y,end,count,10,16);
    extra.length=shown;
    if (own) for (let i=0;i<count;i++) rule(x,y+2+16*i,end);
  }
  const block=(name,value,x,y,end,count)=>{
    for (let i=0;i<count;i++) rule(x,y+2+13*i,end);
    field(name,value,x,y,end,count);
  };
  const half=239, second=315;
  if (page===2) {
    const notes=s.page3Notes;
    head('Backgrounds',left,112,right);
    [...noteBoxes,['other',notes.otherName.trim() || 'Other']].forEach(([key,name],i)=>{
      const x=i%2?second:left, y=130+74*Math.floor(i/2);
      print(name,x,y,11);
      block(name,notes[key],x,y+15,x+half,4);
    });
    head('Possessions',left,434,right);
    ['gearCarried','equipmentOwned'].forEach((key,j)=>{
      const x=j?second:left, name=['Gear (carried)','Equipment (owned)'][j];
      print(name,x,452,11);
      for (let i=0;i<5;i++) rule(x,469+13*i,x+half);
      s[key].forEach((v,i)=>{
        if (i<5) field(name+' '+(i+1),v,x,467+13*i,x+half);
        else if (v.trim()) extra.push([name+' '+(i+1),v]);
      });
    });
    [['treasures','Treasures and chimera',left],['vehicles','Vehicles',second]].forEach(([key,name,x])=>{
      print(name,x,539,11);
      block(name,notes[key],x,554,x+half,4);
    });
    head('Freehold',left,622,right);
    [['holdingLocation','Location',left],['holdingDescription','Description',second]].forEach(([key,name,x])=>{
      print(name,x,640,11);
      block('Freehold '+name.toLowerCase(),notes[key],x,655,x+half,6);
    });
  }
  if (page===3) {
    const h=s.page4;
    head('Chrysalis',left,112,right);
    block('Chrysalis',h.chrysalis,left,129,right,5);
    head('History',left,208,right);
    block('History',h.history,left,225,right,11);
    head('Description',left,384,right);
    bio.forEach(([name,key],i)=>{
      print(name,left,401+13*i,10);rule(129,403+13*i,223);
      field(name,s[key]??h[key],129,401+13*i,223);
    });
    block('Description',s.appearance,235,401,right,10);
    head('Motley chart',left,554,304);
    head('Character sketch',317,554,right);
    const members=onPaper(h.cabal.members).map(m=>({...m,x:92+1.75*m.x,y:576+1.5*m.y}));
    for (const link of h.cabal.links) {
      const a=members.find(m=>m.id===link.from), b=members.find(m=>m.id===link.to);
      if (!a || !b) continue;
      stroke(a.x,a.y,b.x,b.y);
      extra.push(['Motley · '+a.name+' / '+b.name,link.label]);
    }
    for (const m of members) {
      erase(m.x-33,m.y-7,66,14);
      c.strokeRect(m.x-33,m.y-7,66,14);
      field('Motley member',m.name,m.x-32,m.y+3,m.x+32,1,9);
    }
  }
}
