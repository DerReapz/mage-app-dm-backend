import { attributes, abilities, forms, giftLines, health, identity, identityNames, inForm, ranks, renown, riteLines, tables, tracks } from './schema.js';
import { balance } from './experience.js';
import { settle } from './tracks.js';
import { onPaper } from '../../cabal/cabal.js';
import { pen, wrap } from '../pen.js';
import { paper as artwork } from './artwork.js';

// The two blank pages of the interactive sheet at 180 dpi, without annotations. It has no
// page for possessions or history, so those are ours, inside the frame of the first page.
// All coordinates are its 603 x 783 points, measured from the top left.
export const paper=[artwork[0],artwork[1],artwork[0],artwork[0]];
export const width=603, height=783;
export const sketch=[315,570,250,165];
const label=k=>identityNames[k]??k.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
const columns=[166.2,344.4,521.2], edges=[46,224,401];
// Where the space for a speciality begins, after each printed name.
const starts={
  attributes:[88,92,87,271,291,282,455,458,424],
  abilities:[91,89,75,78,91,99,109,107,95,99,285,252,269,267,253,278,288,257,258,263,452,443,464,421,453,447,434,437,436,437],
};
export const noteBoxes=[['allies','Allies'],['contacts','Contacts'],['kinfolk','Kinfolk'],['mentor','Mentor'],['pastLife','Past Life'],['resources','Resources'],['totem','Totem']];
const bio=[['Age','trueAge'],['Apparent age','apparentAge'],['Date of birth','dob'],...['hair','eyes','race','nationality','height','weight','sex'].map(k=>[label(k),k])];

export function paint(canvas,sheet,page,extra=[],pdf=null) {
  const s=settle(sheet);
  const {c,field,stroke,mark,dots,cover,erase,print,rule}=pen(canvas,{width,height,extra,pdf});
  const own=page>1 || !paper[page];
  // Without the publisher's page the same places get plain headings, circles and boxes.
  if (own && paper[page]) cover(42,96,524,652);
  else if (own) c.strokeRect(30,30,543,723);
  const head=(text,x,y,end)=>{print(text,x,y,13);rule(x,y+4,end);};
  const circle=(x,y)=>{c.beginPath();c.arc(x,y,3.35,0,Math.PI*2);c.stroke();};
  const square=(x,y)=>c.strokeRect(x-4.2,y-4.2,8.4,8.4);
  const rating=(x,y,n)=>{
    if (own) for (let i=0;i<5;i++) circle(x+8.6*i,y);
    dots(x,y,n,8.6);
  };
  const ten=(x,y,n)=>{
    if (own) for (let i=0;i<10;i++) {circle(x+14.87*i,y);square(x-.2+14.87*i,y+11.4);}
    dots(x,y,n,14.87);
  };
  // A line of the sheet with its printed name, when that name is not on the page already.
  const line=(name,text,x,y,end,from=x,size=10)=>{
    if (own) {if (from>x) print(text,x,y,10);rule(from,y+2,end);}
    return value=>field(name,value,from,y,end,1,size);
  };
  if (page<2 && own) print('Werewolf: The Apocalypse',46,60,18);

  if (page===0) {
    identity.forEach((k,i)=>{
      const col=Math.floor(i/3), start=[76,81,94,257,265,256,464,470,445][i];
      line(label(k),label(k),edges[col],[117,134,151][i%3],[216,395,568][col],start)(s.identity[k]);
    });
    if (own) [['Attributes',190],['Abilities',282],['Backgrounds',465]].forEach(([t,y])=>head(t,46,y,t==='Backgrounds'?205:559));
    for (const [section,groups,top] of [['attributes',attributes,212.7],['abilities',abilities,304.3]]) {
      const names=Object.values(groups).flat(), rows=names.length/3;
      names.forEach((name,i)=>{
        const col=Math.floor(i/rows), y=top+13*(i%rows);
        rating(columns[col],y,s[section][name]);
        line(name,name,edges[col],y+2,columns[col]-5,starts[section][i]+1,9)(s.specialities[name]);
      });
    }
    s.backgrounds.forEach((r,i)=>{
      line('Background '+(i+1),'',46,489.5+13*i,161)(r.name);
      rating(columns[0],487.7+13*i,r.value);
    });
    if (own) {head('Gifts',224,465,559);head('Renown',46,583,196);head('Rank',46,722,196);head('Health',425,583,559);head('Experience',409,722,552);}
    s.gifts.forEach((v,i)=>{
      if (i<giftLines) line('Gift '+(i+1),'',i<5?224:401,489.5+13*(i%5),i<5?382:559)(v);
      else if (v.trim()) extra.push(['Gift '+(i+1),v]);
    });
    renown.forEach((name,i)=>{
      const y=611.5+38.2*i;
      if (own) print(name,46,y-8,10);
      ten(57.5,y,s.renown[name]);
      for (let n=0;n<s.temporary[name];n++) mark(57.3+14.87*n,y+11.5,2);
    });
    tracks.forEach((key,i)=>{
      const y=[598.8,665.2,732.2][i];
      if (own) head(label(key),230,y-15.8,376);
      ten(237.2,y,s[key]);
      s[key+'Boxes'].forEach((v,n)=>{if(v===2) mark(237+14.87*n,y+11.3,2);});
    });
    s.health.forEach((v,i)=>{
      const y=[598.5,612.5,625.8,639.5,653.2,667,681.2][i];
      if (own) {print(health[i][0]+(health[i][1]?'  '+health[i][1]:''),425,y+3,10);square(530.4,y);}
      mark(530.4,y,Math.min(2,v));
      if (v===3) {stroke(526,y,534.8,y);stroke(530.4,y-4.4,530.4,y+4.4);}
    });
    field('Rank',s.rank+' · '+ranks[s.rank-1],58,740,196,1,12);
    field('Experience',(s.xpLog?.length?balance(s)+' XP available ':'')+(s.experience||''),411,740,551,1);
  }
  if (page===1) {
    Object.keys(forms).forEach((form,i)=>{
      const x=[46,139,247,355,462][i], end=[120,235,343,451,558][i];
      if (own) {
        head(form,x,108,end);
        print('Difficulty '+forms[form].difficulty,x,200,9);
        if (form==='Homid') print('No change',x,136,9);
        c.font='italic bold 8px Georgia, serif';
        if (forms[form].note) wrap(c,forms[form].note,end-x).forEach((text,n)=>print(text,x,212+11*n,8));
      }
      inForm(s,form).forEach(([name,value],row)=>{
        const change=forms[form].change[name], y=136+13*row;
        if (own) print(name+' ('+(change>0?'+':'')+change+')',x,y,9);
        field(form+' '+name,String(value),end-13,y,end+2,1,10);
      });
    });
    if (own) {head('Other Traits',46,284,252);head('Fetishes',278,284,559);head('Rites',278,466,559);head('Combat',46,622,396);
      print('Battle scars',46,499,10);print('Metis deformity',46,564,10);print('Armor',408,743,10);}
    s.otherTraits.forEach((r,i)=>{
      const y=301.3+13*i;
      line('Other trait '+(i+1),'',46,y+2,208)(r.name);
      rating(213.7,y,r.value);
    });
    s.fetishes.forEach((row,i)=>{
      const y=303+26*i, name='Fetish '+(i+1)+' · ';
      line(name+'Item','Item',278,y,444,301)(row.Item);
      line(name+'Level','Level',452,y,499,480)(row.Level);
      line(name+'Gnosis','Gnosis',505,y,560,540)(row.Gnosis);
      line(name+'Power','Power',285,y+13,560,315)(row.Power);
    });
    s.rites.forEach((v,i)=>{
      if (i<riteLines) line('Rite '+(i+1),'',i<9?277:425,485.5+13*(i%9),i<9?412:560)(v);
      else if (v.trim()) extra.push(['Rite '+(i+1),v]);
    });
    if (own) {
      for (let i=0;i<5;i++) rule(i?46:102,501+13*i,252);
      for (let i=0;i<3;i++) rule(i?46:124,566+13*i,252);
      rule(442,745,559);
    }
    // The printed name fills most of the first line, so only a short line starts beside it.
    for (const [name,value,x,y,n] of [['Battle scars',s.battleScars,102,499,5],['Deformity',s.deformity,124,564,3]]) {
      const [first,...rest]=value.trim().split('\n'), short=first.length<=25;
      if (short) field(name,first,x,y,252);
      field(name,short?rest.join('\n'):value,46,y+13,252,n-1);
    }
    const cols=[[46,163],[165,206],[207,244],[245,283],[284,320],[321,359],[360,394]];
    if (own) tables.weapons[1].forEach((name,j)=>print(name,cols[j][0]+1,644,j?7:9));
    s.weapons.forEach((row,i)=>tables.weapons[1].forEach((name,j)=>
      line('Weapon '+(i+1)+' · '+name,'',cols[j][0],660+16.4*i,cols[j][1],cols[j][0],9)(row[name])));
    field('Armor',s.armor,442,743,559);
  }
  const block=(name,value,x,y,end,count)=>{
    for (let i=0;i<count;i++) rule(x,y+2+13*i,end);
    field(name,value,x,y,end,count);
  };
  if (page===2) {
    const notes=s.page3Notes;
    head('Backgrounds',46,116,559);
    [...noteBoxes,['other',notes.otherName.trim() || 'Other']].forEach(([key,name],i)=>{
      const x=i%2?312:46, y=134+74*Math.floor(i/2);
      print(name,x,y,11);
      block(name,notes[key],x,y+15,x+247,4);
    });
    head('Possessions',46,440,559);
    ['gearCarried','equipmentOwned'].forEach((key,j)=>{
      const x=j?312:46, name=['Gear (carried)','Equipment (owned)'][j];
      print(name,x,458,11);
      for (let i=0;i<5;i++) rule(x,475+13*i,x+247);
      s[key].forEach((v,i)=>{
        if (i<5) field(name+' '+(i+1),v,x,473+13*i,x+247);
        else if (v.trim()) extra.push([name+' '+(i+1),v]);
      });
    });
    [['talens','Talens',46],['vehicles','Vehicles',312]].forEach(([key,name,x])=>{
      print(name,x,545,11);
      block(name,notes[key],x,560,x+247,4);
    });
    head('Caern',46,628,559);
    [['caernLocation','Location',46],['caernDescription','Description',312]].forEach(([key,name,x])=>{
      print(name,x,646,11);
      block('Caern '+name.toLowerCase(),notes[key],x,661,x+247,6);
    });
  }
  if (page===3) {
    const h=s.page4;
    head('First Change',46,116,559);
    block('First Change',h.firstChange,46,133,559,5);
    head('History',46,212,559);
    block('History',h.history,46,229,559,11);
    head('Description',46,388,559);
    bio.forEach(([name,key],i)=>line(name,name,46,405+13*i,212,118)(s[key]??h[key]));
    block('Description',s.appearance,226,405,559,10);
    head('Pack chart',46,558,300);
    head('Character sketch',312,558,559);
    const members=onPaper(h.cabal.members).map(m=>({...m,x:82+1.8*m.x,y:580+1.45*m.y}));
    for (const link of h.cabal.links) {
      const a=members.find(m=>m.id===link.from), b=members.find(m=>m.id===link.to);
      if (!a || !b) continue;
      stroke(a.x,a.y,b.x,b.y);
      extra.push(['Pack · '+a.name+' / '+b.name,link.label]);
    }
    for (const m of members) {
      erase(m.x-33,m.y-7,66,14);
      c.strokeRect(m.x-33,m.y-7,66,14);
      field('Pack member',m.name,m.x-32,m.y+3,m.x+32,1,9);
    }
  }
}
