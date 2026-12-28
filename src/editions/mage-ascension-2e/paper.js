import { attributes, abilities, spheres, identity, tables, talismanRows } from './schema.js';
import { willpowerBoxes } from './willpower.js';
import { balance } from './experience.js';
import { onPaper } from '../../cabal/cabal.js';
import { pen } from '../pen.js';

// MageTheAscension_2ndED_4-Page_Interactive.pdf, blank page artwork at
// 180 dpi, without annotations. All coordinates below are 612 x 792 points,
// measured from the top left. The source's numbered dot fields are NOT
// sequential, so dots follow the printed rows rather than the PDF tab order.
export { paper, inventoryPaper } from "./artwork.js";
// On screen, Sheet III is 120 points taller. page2-screen.png splits page2.png
// above Possessions and inserts the Talismans table printed on Sheet II.
const band=120;
export const pageHeight=page=>page===2?792+band:792;
const talismanColumns=[[52,173],[179,212],[218,252],[258,326],[332,560]];
const label=k=>k.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
const starts=[
  [94,98,92,272,292,283,453,456,422],
  [97,94,103,81,83,104,107,96,115,100,105,241,253,271,269,280,280,255,270,259,265,282,450,453,438,441,462,420,452,422,445,432,435],
  [132,91,83,244,258,253,430,427,426],
];

export function paint(canvas,s,page,extra=[],pdf=null) {
  const {c,field,stroke,mark,dots,erase}=pen(canvas,{width:612,height:pdf?792:pageHeight(page),extra,pdf});
  if (page===0) {
    identity.slice(0,9).forEach((k,i)=>field(label(k),s.identity[k],
      [90,94,111,270,293,281,458,448,436][i],[100,115,130][i%3],[220,395,561][Math.floor(i/3)],1,11));
    field('Concept',s.identity.concept && 'Concept: '+s.identity.concept,55,79,555);
    [Object.values(attributes).flat(),Object.values(abilities).flat(),spheres].forEach((names,g)=>{
      const rows=names.length/3;
      names.forEach((name,i)=>{
        const x=[174,348,521.75][Math.floor(i/rows)], y=[184,275,457][g]+13*(i%rows);
        dots(x,y,s[['attributes','abilities','spheres'][g]][name]);
        field(name,(g===2?s.foci:s.specialities)[name],starts[g][i]+3,y+2,x-5,1,9);
      });
    });
    ['backgrounds','otherTraits'].forEach((k,j)=>s[k].forEach((r,i)=>{
      const y=548+104*j+13*i;
      field(label(k)+' '+(i+1),r.name,52,y+2,169);
      dots(174,y,r.value);
    }));
    dots(241,545.5,s.arete,14.15);
    dots(241,581.5,s.willpower,14.15);
    willpowerBoxes(s).forEach((v,i)=>{if(v===2)mark(241+i*14.15,592.5,2);});
    s.health.forEach((v,i)=>mark(555,547+13*i,v));
    // The two pools start at the left divider and run in opposite directions.
    const arc=[[267,662.2],[270.4,651],[277.8,641.4],[287.8,634.4],[299.8,631],
      [312.4,631],[324.4,634.4],[334.2,641.4],[341.8,651],[345.2,662.2]];
    for (const [n,side] of [[s.quintessence,-1],[s.paradox,1]]) {
      for (let i=0;i<n;i++) {
        const [x,top]=arc[i], y=side<0?top:1336.6-top;
        c.beginPath();c.arc(x,y,2.45,0,Math.PI*2);c.fill();
      }
    }
    const xp=s.xpLog?.length?balance(s)+' XP available\n':'';
    field('Experience',xp+(s.experience||''),405,694,555,3);
  }
  if (page===1) {
    function table(k,columns,y,step=13) {
      s[k].forEach((row,i)=>tables[k][1].forEach((key,j)=>{
        field(label(k)+' '+(i+1)+' · '+key,row[key],columns[j][0],y+i*step,columns[j][1],1,9);
      }));
    }
    table('merits',[[52,187],[193,254],[260,294]],134);
    table('flaws',[[317,452],[458,520],[526,560]],134);
    ['effects','rotes'].forEach((key,j)=>s[key].forEach((v,i)=>
      field(label(key)+' '+(i+1),v,j?317:52,277+13*i,j?560:294)));
    table('talismans',talismanColumns,524);
    table('weapons',[[54,162],[164,214],[215,259],[260,293],[294,322],[323,350],[351,396]],648,15.9);
    field('Armour',s.armor,456,745,560);
  }
  if (page===2) {
    const notes=s.page3Notes||{};
    const keys=['acolytes','awakenedAllies','sleeperAllies','awakenedContacts','sleeperContacts',
      'familiar','influence','mentor','nodes','resources'];
    keys.forEach((k,i)=>field(label(k),notes[k],i<5?52:317,134+69*(i%5),i<5?294:560,4));
    const down=pdf?0:band, cols=tables.talismans[1];
    talismanRows(s).forEach((row,i)=>{
      // The original PDF page has no Talismans table, so list these after it.
      if (pdf) {
        const text=cols.filter(k=>row[k].trim()).map(k=>['Level','Arete','Quintessence'].includes(k)?k+' '+row[k]:row[k]).join(' · ');
        if (text) extra.push(['Inventory talisman '+(i+1),text]);
      } else if (i<5) cols.forEach((k,j)=>field(k,row[k],talismanColumns[j][0],511+i*13,talismanColumns[j][1],1,9));
    });
    ['gearCarried','equipmentOwned'].forEach((k,j)=>s[k].forEach((v,i)=>{
      if (i<6) field(label(k)+' '+(i+1),v,j?317:52,511+down+i*13,j?560:294);
      else if (v) extra.push([label(k)+' '+(i+1),v]);
    }));
    field('Foci',notes.foci,52,606+down,294,4);
    field('Style',notes.style,317,606+down,560,4);
    field('Chantry location',notes.chantryLocation,52,706+down,212,4);
    field('Chantry description',notes.chantryDescription,225,706+down,560,4);
  }
  if (page===3) {
    const h=s.page4||{};
    field('Awakening',h.awakeningStory,52,134,560,8);
    field('Goals',h.goals,52,251,560,5);
    ['seekings','quiets'].forEach((key,j)=>{
      const journal=[...(h[key]||[])].sort((a,b)=>a.date.localeCompare(b.date));
      field(label(key),journal.map(e=>[e.date,e.text].join(' ')).join('\n'),j?356:107,316,j?560:294,4);
    });
    ['trueAge','apparentAge','dob','awakening','hair','eyes','race','nationality','height','weight','sex']
      .forEach((k,i)=>field(label(k),i<4?s[k]:h[k],[72,124,118,142,76,75,78,108,87,90,70][i],407+i*13,217));
    field('Appearance',s.appearance,229,407,559,7);
    field('Avatar',h.avatarDescription,229,511,559,3);
    const members=onPaper(h.cabal?.members||[]).map(m=>({...m,x:85+1.8*m.x,y:605+1.3*m.y}));
    for (const link of h.cabal?.links||[]) {
      const a=members.find(m=>m.id===link.from),b=members.find(m=>m.id===link.to);
      if (!a || !b) continue;
      stroke(a.x,a.y,b.x,b.y);
      extra.push(['Cabal · '+a.name+' / '+b.name,link.label]);
    }
    for (const m of members) {
      erase(m.x-33,m.y-7,66,14);
      c.strokeRect(m.x-33,m.y-7,66,14);
      field('Cabal member',m.name,m.x-32,m.y+3,m.x+32,1,9);
    }
  }
}
