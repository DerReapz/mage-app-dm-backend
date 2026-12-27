import { willpowerBoxes } from './willpower.js';
import { useState } from 'react';
import { attributes, abilities, spheres, traditions, choices, backgrounds, health, identity, tables } from './schema.js';
import { used, freebieCost, quintessenceLimit } from './creation.js';
import { balance } from './experience.js';
import { useTheme } from '../../context/ThemeContext.jsx';
import './second.css';

export function Frame({children,player=false}) {
  const g=useTheme();
  return <div className={player?'second player-sheet':'second'} style={{'--gold':g.gold,'--paper':g.card,'--ink':g.text,'--dim':g.textDim,
    '--line':g.border,'--base':g.bg,'--blue':g.blue,'--red':g.red}}><main>{children}</main></div>;
}
const title = s => s[0].toUpperCase()+s.slice(1);
export function Dots({label,value,set,max=5,min=0,square=false,limit=max}) {
  return <span role="group" aria-label={label+' rating'} className={'dots'+(square?' boxes':'')}>
    {Array.from({length:max},(_,i)=><button type="button" key={i} aria-label={label+' '+(i+1)}
      disabled={i+1>limit && i+1>value} aria-pressed={i<value} onClick={()=>set(Math.max(min,value===i+1?i:i+1))}><span /></button>)}
  </span>;
}
export function Identity({sheet,patch,guided}) {
  return <section><h2>Identity</h2><div className="three identity">
    {identity.map(k=>{
      const props={value:sheet.identity[k],onChange:e=>patch(['identity',k],e.target.value)};
      return <label key={k}>{k==='name'?'Character name':title(k)}
        {choices[k]?<select {...props} aria-label={title(k)}>
          <option value="">Choose…</option>
          {props.value && !choices[k].includes(props.value) && <option>{props.value}</option>}
          {choices[k].map(v=><option key={v}>{v}</option>)}
        </select>:<input {...props}/>}
      </label>;
    })}
  </div>{guided && <p>Choose a name, concept, Nature, Demeanor, Essence and Tradition. Your player name is separate from your login.</p>}</section>;
}
export function Traits({section,sheet,patch,guided=false,phone=false,table,setTable}) {
  const [own,setOwn]=useState(0);
  const category=table ?? own, setCategory=setTable ?? setOwn;
  const [open,setOpen]=useState({});
  const isAttr=section==='attributes', magic=section==='spheres';
  const groups=magic?{First:spheres.slice(0,3),Second:spheres.slice(3,6),Third:spheres.slice(6)}:isAttr?attributes:abilities;
  const text=magic?'foci':'specialities';
  return <section><h2>{title(section)}</h2>
    {guided && <p>{magic?'Five dots plus one in '+(traditions[sheet.identity.tradition] || 'a Sphere of your choice')+'. Set each focus below. Raise Arete with freebies.':
      isAttr?'Add 7 / 5 / 3 dots in any priority order. Every Attribute begins at one.':
      'Allocate 13 / 9 / 5 dots in any priority order. Up to three per Ability before freebies. Do starts at two or less, even with freebies.'}</p>}
    {phone && !magic && <p>Tap a name to edit its speciality.</p>}
    {phone && !magic && <div className="category-switch">{Object.keys(groups).map((name,i)=>
      <button key={name} aria-pressed={category===i} onClick={e=>{setCategory(i);e.currentTarget.closest('.second').scrollTop=0;}}>{name}</button>)}</div>}
    <div className="three trait-groups">{Object.entries(groups).filter((_,i)=>!phone || magic || i===category).map(([group,names])=><div key={group}>
      {!magic && !phone && <h3>{group}{guided?' · '+used(sheet,section,names):''}</h3>}
      {names.map(name=><div className="trait" key={name}>
        <div className="row">{phone && !magic ? <button className="trait-name"
          aria-label={name+' speciality editor'} aria-expanded={!!(open[name] ?? sheet[text][name])}
          onClick={()=>setOpen(o=>({...o,[name]:!(o[name] ?? sheet[text][name])}))}>
          {name} <span aria-hidden="true">{(open[name] ?? sheet[text][name])?'−':'+'}</span>
        </button> : <span>{name}</span>}<Dots label={name} min={isAttr?1:0}
          max={guided&&!isAttr?(name==='Do'?2:3):5} value={sheet[section][name]} set={v=>patch([section,name],v)} /></div>
        {(!phone || magic || (open[name] ?? sheet[text][name])) && <input aria-label={name+(magic?' focus':' speciality')} placeholder={magic?'Focus':'Speciality'} value={sheet[text][name]}
          onChange={e=>{if(phone) setOpen(o=>({...o,[name]:true}));patch([text,name],e.target.value);}}/>}
      </div>)}
    </div>)}</div>
  </section>;
}
export function RatedRows({sheet,patch,other=false}) {
  const key=other?'otherTraits':'backgrounds';
  return <section><h2>{other?'Other Traits':'Backgrounds'}</h2>
    {!other && <datalist id="two-bg">{backgrounds.map(name=><option key={name} value={name}/>)}</datalist>}
    {sheet[key].map((r,i)=>{
      const label=(other?'Other trait ':'Background ')+(i+1);
      return <div key={i} className="row">
        <input list={other?undefined:'two-bg'} aria-label={label} placeholder={label} value={r.name} onChange={e=>patch([key,i,'name'],e.target.value)}/>
        <Dots label={label} value={r.value} set={v=>patch([key,i,'value'],v)}/>
      </div>;
    })}
  </section>;
}
function WillBox({i,value,update}) {
  return <button type="button" className={'will w'+value} disabled={!value}
    aria-label={'Willpower box '+(i+1)+' '+['unavailable','available','spent'][value]}
    aria-pressed={value===2} onClick={()=>update(value===1?2:1)}>
    <span>{value===2?'×':''}</span></button>;
}
export const advantages=['arete','willpower','quintessence','paradox'];
// All of them, or on a phone only the one that was tapped.
export function Advantages({sheet,patch,part}) {
  const show=name=>!part || part===name;
  const Heading=part?'h2':'h3';
  const limit=quintessenceLimit(sheet);
  const boxes=willpowerBoxes(sheet);
  const backgroundRows=<div><RatedRows sheet={sheet} patch={patch}/><RatedRows sheet={sheet} patch={patch} other/></div>;
  const notes=<>
    <label>Experience<textarea rows={part?8:3} value={sheet.experience} onChange={e=>patch(['experience'],e.target.value)}/></label>
    {sheet.conversionNotes!==undefined && <label>Conversion notes<textarea rows={8} value={sheet.conversionNotes} onChange={e=>patch(["conversionNotes"],e.target.value)}/></label>}
  </>;
  return <div className="three">{show('backgrounds') && backgroundRows}
    {(!part || advantages.includes(part)) && <section>{!part && <h2>Advantages</h2>}
      {advantages.map((k,i)=>show(k) && <div key={k} className={k}>
        <Heading>{title(k)} · {sheet[k]}</Heading>
        <Dots label={title(k)} min={i<2?1:0} max={10} square={i>1} value={sheet[k]} set={v=>patch([k],v)}/>
        {k==='quintessence' && limit<10 && <p>Avatar {limit} · Prime 1 is required to start above this amount. Track current points here.</p>}
        {k==='willpower' && <>
          <small className="will-label">Willpower remaining · {boxes.filter(v=>v===1).length}/{sheet.willpower}</small><div className="dots" role="group" aria-label="Willpower spending">{boxes.map((v,j)=><WillBox key={j} i={j} value={v} update={n=>patch(['willBoxes',j],n)}/>)}</div>
          <p>Tap an unlocked box to spend or restore one point.</p>
        </>}
      </div>)}
    </section>}
    {show('health') && <section><h2>Health{sheet.combat?.dead?" · Dead":""}</h2>{health.map((label,i)=><div className="row" key={label}>{label}
      {sheet.combat?.wounds[i] && sheet.combat.wounds[i]!=="Normal" && <small>{sheet.combat.wounds[i]}</small>}
      <button aria-label={label+' '+['unmarked','temporary','permanent'][sheet.health[i]]}
        onClick={()=>patch(['health',i],(sheet.health[i]+1)%3)}>{['□','⧄','☒'][sheet.health[i]]}</button></div>)}
      <p>Single line · temporary. Cross · permanent.</p>
      {!part && notes}
    </section>}
    {part==='experience' && <section><h2>Experience{sheet.xpLog?.length?' · '+balance(sheet)+' XP available':''}</h2>
      {notes}
      <p>Awards and spending are under the XP button at the top.</p>
    </section>}
  </div>;
}
export function Details({sheet,patch,part}) {
  function table(k) {
    const cols=tables[k][1];
    return <section><h2>{title(k)}</h2><div style={{overflowX:'auto'}}><table className="entry-table">
      <thead><tr>{cols.map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>{sheet[k].map((r,i)=><tr key={i}>{cols.map((c,j)=><td key={c} data-label={c}>
        <input style={{minWidth:j===0||c==='Appearance'?125:68}} aria-label={title(k)+' '+(i+1)+' '+c}
          value={r[c]} onChange={e=>patch([k,i,c],e.target.value)}/>
      </td>)}</tr>)}</tbody>
    </table></div></section>;
  }
  return <>
    {(!part || part==='merits') && <div className="two">{table('merits')}{table('flaws')}</div>}
    {(!part || part==='effects') && <div className="two">{['effects','rotes'].map(k=><section key={k}><h2>{k==='effects'?'Preferred Effects':'Rotes'}</h2>
      {sheet[k].map((v,i)=><input key={i} aria-label={title(k)+' '+(i+1)} value={v} onChange={e=>patch([k,i],e.target.value)}/>)}
    </section>)}</div>
    }
    {(!part || part==='talismans') && table('talismans')}
    {(!part || part==='weapons') && <>{table('weapons')}
    <section><h2>Brawling</h2><table><thead><tr><th>Maneuver</th><th>Difficulty</th><th>Damage</th></tr></thead>
      <tbody>{[['Punch',6,'Strength'],['Grapple',6,'Strength'],['Kick',7,'Strength + 1'],['Body Slam',7,'Special']].map(row=>
        <tr key={row[0]}>{row.map(v=><td key={v}>{v}</td>)}</tr>)}</tbody></table>
      <label>Armour<input value={sheet.armor} onChange={e=>patch(['armor'],e.target.value)}/></label>
    </section></>}
  </>;
}

export function Freebies({base,extras,setExtra,result}) {
  function buy(key,label,start,max) {
    const cost=freebieCost(base,key);
    if (!start && !extras[key] && key!=='quintessence') return null;
    return <div className="row" key={key}><span>{label} · {cost} pt{cost===1?'':'s'}</span>
      <button aria-label={'Refund '+label} disabled={!extras[key]} onClick={()=>setExtra(key,-1)}>−</button>
      <span>{start+(extras[key]||0)*(key==='quintessence'?4:1)}</span>
      <button aria-label={'Raise '+label} disabled={(extras[key]||0)>=max || result.spent+cost>15}
        onClick={()=>setExtra(key,1)}>+</button></div>;
  }
  const start=result.sheet.quintessence-4*(extras.quintessence||0);
  return <section><h2>Freebies · {15-result.spent} left</h2>
    <p>Only previously purchased traits can be raised. Quintessence starts at Avatar and increases four points per purchase with Prime 1. Talismans cost two freebies per dot.</p>
    {buy('arete','Arete',1,9)}{buy('willpower','Willpower',5,5)}{buy('quintessence','Quintessence',start,Math.floor((quintessenceLimit(result.sheet)-start)/4))}
    {result.sheet.arete>3 && <p>Starting Arete above three exceeds the core book recommendation. Check with your Storyteller.</p>}
    <div className="two">{['attributes','abilities','spheres','backgrounds'].map(k=><div key={k}>
      <h3>{title(k)}</h3>
      {Object.entries(base[k]).map(([name,row])=>{
        const value=k==='backgrounds'?row.value:row;
        return buy(k+'.'+name,k==='backgrounds'?row.name||'Background '+(+name+1):name,value,(k==='spheres'?3:name==='Do'?2:5)-value);
      })}
    </div>)}</div>
  </section>;
}
