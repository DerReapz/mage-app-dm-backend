import { useState } from 'react';
import { abilities, attributeCap, attributes, backgrounds, choices, damageTracks, health, identityNames, maxBruised, ratedLines, realms, thresholds, traitLines } from './schema.js';
import { advantagePlace, answers, columns, damagePlace, equipmentPlace, identityLines, left, paper, temperPlaces, traitPlace } from './paper.js';
import { arts } from './arts.js';
import { listed } from './traits.js';
import { artFacts, realmFacts } from './Fields.jsx';
import { ExperienceNotes, Options, RatedRows, title } from '../SheetFields.jsx';
import { balance } from './experience.js';
import './paper.css';

// The printed pages as a form. Everything stands where paper.js writes it in the PDF, in the
// points of the page, and grows with the width of the page.
const pt=n=>(n*100/612).toFixed(3)+'cqw';
const at=(x,y,w,h)=>({left:pt(x),top:pt(y),width:pt(w),height:pt(h)});
// Text whose first line stands on y.
const line=(x,y,end,count=1,size=10,step=13)=>({...at(x+1,y-step/2-.35*size,end-x-1,step*count),fontSize:pt(size),lineHeight:pt(step)});

const Text=({label,box,...props})=><input className="ink" aria-label={label} style={box} {...props}/>;
function Choice({label,box,items,value,set,need}) {
  return <select className={'ink'+(need && !value?' need':'')} aria-label={label} title={value?undefined:label} style={box} value={value} onChange={e=>set(e.target.value)}>
    <option value=""></option>
    {value && !items.includes(value) && <option>{value}</option>}
    {items.map(v=><option key={v}>{v}</option>)}
  </select>;
}
const Area=({label,box,indent=0,...props})=><textarea className="ink" aria-label={label} style={{...box,textIndent:pt(indent)}} {...props}/>;

// Circles of the page. Tapping the last filled one empties it.
function Circles({label,x,y,step,value,set,max=5,tall=13,size=6.7,drawn}) {
  return <span role="group" aria-label={label+' rating'}>{Array.from({length:max},(_,i)=>
    <button type="button" key={i} className={'spot'+(drawn?' drawn':'')} style={at(x+step*(i-.5),y-tall/2,step,tall)} aria-label={label+' '+(i+1)}
      aria-pressed={i<value} onClick={()=>set(value===i+1?i:i+1)}><span style={{width:pt(size),height:pt(size)}}/></button>)}</span>;
}
const marks=['','╱','╳','✱'];
const Box=({label,x,y,mark,drawn,...props})=><button type="button" className={'box'+(drawn?' drawn':'')} aria-label={label}
  style={{...at(x-5.3,y-6.6,10.6,13.2),fontSize:pt(9)}} {...props}><span style={{width:pt(8.4),height:pt(8.4)}}>{marks[mark]}</span></button>;

function Rated({n,name,row,list,sheet,patch,facts}) {
  const rows=sheet[name], full=rows.slice(0,5).every(r=>r.name.trim());
  return Array.from({length:full?ratedLines:5},(_,i)=>{
    const r=rows[i]??{name:'',value:0}, label=row+' '+(i+1), {column,x,y,step}=advantagePlace(n,i), drawn=i>4;
    const edit=change=>patch([name],Array.from({length:Math.max(rows.length,i+1)},(_,j)=>j===i?{...r,...change}:rows[j]));
    return <span key={i}>
      <Text label={label} list={list} box={line(column.x,y+2.5,x-5)} value={r.name} title={facts?.(r) || undefined} onChange={e=>edit({name:e.target.value})}/>
      {drawn && <i className="rule" style={at(column.x,y+4,x-5-column.x,.6)}/>}
      <Circles {...{x,y,step,drawn,label}} value={r.value} set={value=>edit({value})}/>
    </span>;
  });
}
// A Realm keeps the line that it was written on, also while it has no dots.
function Realms({sheet,patch}) {
  const [kept,keep]=useState([]);
  const names=Array.from({length:realms.length},(_,i)=>kept[i]??'');
  for (const name of realms) if (sheet.realms[name] && !names.includes(name)) names[names.indexOf('')]=name;
  return names.map((name,i)=>{
    if (i>4 && names.slice(0,5).includes('')) return null;
    const {column,x,y,step}=advantagePlace(2,i), label='Realm '+(i+1), value=sheet.realms[name]??0;
    return <span key={i}>
      <Choice label={label} box={line(column.x,y+2.5,x-5)} value={name} items={realms.filter(r=>r===name || !names.includes(r))} set={next=>{
        keep(names.map((n,j)=>j===i?next:n));
        patch(['realms'],{...sheet.realms,...(name?{[name]:0}:{}),...(next?{[next]:value||1}:{})});
      }}/>
      {i>4 && <i className="rule" style={at(column.x,y+4,x-5-column.x,.6)}/>}
      <span title={name?realmFacts(sheet,name,value):undefined}><Circles {...{x,y,step,label:name||label,value}} drawn={i>4} set={v=>name && patch(['realms',name],v)}/></span>
    </span>;
  });
}

function Traits({section,groups,sheet,patch}) {
  return Object.values(groups).flat().map((name,i)=>{
    const {start,x,y,step}=traitPlace(section,i), value=sheet[section][name];
    // A kith can lift an Attribute above the five printed circles.
    const cap=section==='attributes'?Math.max(value,attributeCap(sheet.identity,name)):5, over=Math.max(0,value-5);
    return <span key={name}>
      <Text label={name+' speciality'} box={line(start,y+2.5,x-(cap>5?19:5),1,9)} value={sheet.specialities[name]} onChange={e=>patch(['specialities',name],e.target.value)}/>
      {cap>5 && <button type="button" className={'more'+(over?' on':'')} aria-label={name+' above five'} title={'The kith lets '+name+' reach '+cap}
        style={{...at(x-18,y-6.5,13,13),fontSize:pt(9)}} onClick={()=>patch([section,name],value>=cap?5:Math.max(5,value)+1)}>+{over||''}</button>}
      <Circles {...{label:name,x,y,step}} value={Math.min(5,value)} set={v=>patch([section,name],v)}/>
    </span>;
  });
}

function Character({sheet,patch,creating,open}) {
  const id=sheet.identity, need=creating;
  const text=(path,value)=>({value,onChange:e=>patch(path,e.target.value)});
  const place=key=>identityLines.find(l=>l.key===key);
  const box=key=>{const {start,y,column}=place(key);return line(start,y,column.end);};
  const pick=(key,at=box(key),required=need)=><Choice label={identityNames[key]??title(key)} box={at} items={choices[key]} value={id[key]} set={v=>patch(['identity',key],v)} need={required}/>;
  const legacy=place('legacies'), half=(legacy.start+legacy.column.end)/2, kinds=id.court==='Unseelie'?['Ravaging','Musing']:['Musing','Ravaging'];
  return <>
    {['name','player','chronicle','motley'].map(key=><Text key={key} label={key==='name'?'Character name':title(key)} box={box(key)} {...text(['identity',key],id[key])}
      className={'ink'+(need && key==='name' && !id.name.trim()?' need':'')}/>)}
    {pick('court')}{pick('seelieLegacy',line(legacy.start,legacy.y,half-4))}
    <b className="ink" style={line(half-3,legacy.y,half+3)}>/</b>{pick('unseelieLegacy',line(half+4,legacy.y,legacy.column.end))}
    {pick('house',undefined,need && id.kith==='Sidhe')}{pick('seeming')}{pick('kith')}
    <Traits {...{sheet,patch}} section="attributes" groups={attributes}/><Traits {...{sheet,patch}} section="abilities" groups={abilities}/>
    <Rated {...{sheet,patch}} n={0} name="backgrounds" row="Background" list="paper-backgrounds"/>
    <Rated {...{sheet,patch}} n={1} name="arts" row="Art" list="paper-arts" facts={r=>artFacts(sheet,r.name,r.value)}/>
    <Realms {...{sheet,patch}}/>
    {Array.from({length:traitLines},(_,i)=><Text key={i} label={'Other trait '+(i+1)} list="paper-traits" box={line(left,583+13*i,217)} {...text(['otherTraits',i],sheet.otherTraits[i]??'')}/>)}
    <Text label="Musing or Ravaging Threshold" list="paper-thresholds" box={line(left,710,217)} {...text(['threshold'],sheet.threshold)}/>
    <Area label="Birthrights and Frailties" box={line(392,707,553,3)} {...text(['birthrights'],sheet.birthrights)}/>
    {!creating && <button type="button" className="xp" aria-label="Experience" style={{...at(141,721,48,21),fontSize:pt(11)}} onClick={()=>open('4:xp')}>{sheet.xpLog?.length?balance(sheet)+' XP':''}</button>}
    {temperPlaces.map(([key,y,below])=><span key={key}>
      <Circles label={title(key)} x={233} y={y} step={15.91} max={10} tall={17} size={8.4} value={sheet[key]} set={v=>patch([key],v)}/>
      {Array.from({length:10},(_,i)=>key==='banality'?
        <Box key={i} x={239+14.58*i} y={below} label={'Temporary Banality '+(i+1)} mark={i<sheet.temporaryBanality?2:0} disabled={creating}
          onClick={()=>patch(['temporaryBanality'],sheet.temporaryBanality===i+1?i:i+1)}/>:
        <Box key={i} x={239+14.58*i} y={below} label={title(key)+' box '+(i+1)+' '+(sheet[key+'Boxes'][i]===2?'spent':'available')} mark={sheet[key+'Boxes'][i]===2?2:0}
          disabled={creating || !sheet[key+'Boxes'][i]} onClick={()=>patch([key+'Boxes',i],sheet[key+'Boxes'][i]===2?1:2)}/>)}
    </span>)}
    {damageTracks.flatMap(([key,kind],j)=>sheet[key].map((value,i)=>{
      const extra=i-health.length;
      return extra<sheet.extraBruised && <Box key={key+i} {...damagePlace(j,i)} drawn={extra>=0} mark={[0,1,3][value]} disabled={creating}
        label={kind+' '+(extra<0?health[i][0]:'Extra Bruised '+(extra+1))+' '+['unmarked','wounded','aggravated'][value]} onClick={()=>patch([key,i],(value+1)%3)}/>;
    }))}
    <Options id="paper-backgrounds" items={backgrounds}/><Options id="paper-arts" items={Object.keys(arts)}/>
    <Options id="paper-traits" items={listed} note={t=>'p. '+t.page}/>
    <Options id="paper-thresholds" items={kinds.flatMap(kind=>thresholds[kind].map(name=>({name,kind})))} note={t=>t.kind}/>
  </>;
}

function History({sheet,patch,creating,open}) {
  const [x,y,end,count]=equipmentPlace, gear=sheet.gearCarried.filter(v=>v.trim()).join(', ');
  const [typed,type]=useState(gear), all=[gear,...sheet.equipmentOwned.filter(v=>v.trim())].filter(Boolean).join(', ');
  return <>
    {answers.map(([key,name,start,from,top,to,lines])=>{
      const path=key==='trueAge'?[key]:['page2',key], props={value:key==='trueAge'?sheet.trueAge:sheet.page2[key],onChange:e=>patch(path,e.target.value)};
      return lines===1?<Text key={key} label={name} box={line(start,top,to,1,10,16)} {...props}/>:
        <Area key={key} label={name} box={line(from,top,to,lines,10,16)} indent={start-from} {...props}/>;
    })}
    {creating?<Area label="Equipment" box={line(x,y,end,count,10,16)} value={typed} onChange={e=>{
      type(e.target.value);
      const items=e.target.value.split(/[,\n]/).map(v=>v.trim()).filter(Boolean);
      patch(['gearCarried'],[...items,...Array(Math.max(0,5-items.length)).fill('')]);
    }}/>:<button type="button" className="ink" aria-label="Equipment" title="Opens the inventory" style={line(x,y,end,count,10,16)} onClick={()=>open('2:possessions')}>{all}</button>}
  </>;
}

export default function Paper({pages=[0,1],...props}) {
  return <div className="paper-book">{pages.map(page=>{
    const Page=page?History:Character;
    return <div key={page} data-page={page} className="paper-page"><div className="paper-face">
      <img src={paper[page]} alt=""/><Page {...props}/>
    </div></div>;
  })}</div>;
}

// What a full page has no line for.
export function Overflow({sheet,patch,creating}) {
  const props={sheet,patch}, rated=['backgrounds','arts'].filter(key=>sheet[key].slice(0,ratedLines).every(r=>r.name.trim()) && sheet[key].length>=ratedLines);
  const others=sheet.otherTraits, more=others.slice(0,traitLines).every(v=>v.trim());
  return <>
    {rated.map(key=><RatedRows key={key} {...props} grow name={key} heading={'More '+title(key)} row={key==='arts'?'Art':'Background'} list={'paper-'+key} from={ratedLines}/>)}
    {more && <section><h2>More Traits</h2>
      {others.slice(traitLines).map((v,i)=><input key={i} list="paper-traits" aria-label={'Other trait '+(i+traitLines+1)} value={v} onChange={e=>patch(['otherTraits',i+traitLines],e.target.value)}/>)}
      {others.every(v=>v.trim()) && <button onClick={()=>patch(['otherTraits'],[...others,''])}>+ Add trait</button>}
    </section>}
    {!creating && <div className="two"><ExperienceNotes {...props}/><section><h2>Health</h2>
      <label>Extra Bruised levels<select aria-label="Extra Bruised levels" value={sheet.extraBruised} onChange={e=>patch(['extraBruised'],Number(e.target.value))}>
        {Array.from({length:maxBruised+1},(_,n)=><option key={n}>{n}</option>)}</select></label>
      <p>On the sheet, one stroke is wounded and a star is aggravated.</p>
    </section></div>}
  </>;
}
