import { useState } from 'react';
import { Dots } from './mage-ascension-2e/Fields.jsx';
import './guided.css';

// Form parts for editions that share the Mage sheet's look but not its traits.
export const title=s=>s[0].toUpperCase()+s.slice(1);
export const signed=n=>n<0?'−'+-n:String(n);
const damage=['unmarked','bashing','lethal','aggravated'];

export function IdentityFields({keys,names={},choices,sheet,patch}) {
  return <div className="three identity nine">
    {keys.map(k=>{
      const props={value:sheet.identity[k],onChange:e=>patch(['identity',k],e.target.value)};
      const label=names[k]??(k==='name'?'Character name':title(k));
      return <label key={k}>{label}
        {choices[k]?<select {...props} aria-label={label}>
          <option value="">Choose…</option>
          {props.value && !choices[k].includes(props.value) && <option>{props.value}</option>}
          {choices[k].map(v=><option key={v}>{v}</option>)}
        </select>:<input {...props}/>}
      </label>;
    })}
  </div>;
}

export function Traits({section,groups,max=()=>5,sheet,patch,phone=false,table,setTable,children}) {
  const [open,setOpen]=useState({});
  const text=sheet.specialities;
  return <section><h2>{title(section)}</h2>
    {phone && <p>Tap a name to edit its speciality.</p>}
    {phone && <div className="category-switch">{Object.keys(groups).map((name,i)=>
      <button key={name} aria-pressed={table===i} onClick={e=>{setTable(i);e.currentTarget.closest('.second').scrollTop=0;}}>{name}</button>)}</div>}
    <div className="three trait-groups">{Object.entries(groups).filter((_,i)=>!phone || i===table).map(([group,names])=><div key={group}>
      {!phone && <h3>{group}</h3>}
      {names.map(name=>{
        const shown=open[name] ?? !!text[name];
        return <div className="trait" key={name}>
          <div className="row">{phone ? <button className="trait-name" aria-label={name+' speciality editor'} aria-expanded={shown}
            onClick={()=>setOpen(o=>({...o,[name]:!shown}))}>{name} <span aria-hidden="true">{shown?'−':'+'}</span></button> : <span>{name}</span>}
            <Dots label={name} max={max(name)} value={sheet[section][name]} set={v=>patch([section,name],v)}/></div>
          {(!phone || shown) && <input aria-label={name+' speciality'} placeholder="Speciality" value={text[name]}
            onChange={e=>{if(phone) setOpen(o=>({...o,[name]:true}));patch(['specialities',name],e.target.value);}}/>}
        </div>;
      })}
    </div>)}</div>
    {children}
  </section>;
}

// Rows with a name of the player's own and up to five dots. `grow` lets the player add rows.
export function RatedRows({name,heading,row,list,sheet,patch,from=0,to=99,grow=false,facts,children}) {
  return <section><h2>{heading}</h2>
    {sheet[name].map((r,i)=>{
      if (i<from || i>=to) return null;
      const label=row+' '+(i+1);
      const note=facts?.(r);
      return <div key={i}><div className="row">
        <input list={list} aria-label={label} placeholder={label} value={r.name} onChange={e=>patch([name,i,'name'],e.target.value)}/>
        <Dots label={label} value={r.value} set={v=>patch([name,i,'value'],v)}/>
      </div>{note && <small>{note}</small>}</div>;
    })}
    {grow && sheet[name].every(r=>r.name.trim()) && <button onClick={()=>patch([name],[...sheet[name],{name:'',value:0}])}>+ Add {row.toLowerCase()}</button>}
    {children}
  </section>;
}
export const Options=({id,items,note})=><datalist id={id}>{items.map(item=>{
  const name=item.name??item;
  return <option key={name} value={name}>{note?.(item)}</option>;
})}</datalist>;

export function Boxes({name,rating,values,update}) {
  return <><small className="will-label">{name} remaining · {values.filter(v=>v===1).length}/{rating}</small>
    <div className="dots" role="group" aria-label={name+' spending'}>{values.map((v,i)=>
      <button key={i} type="button" className={'will w'+v} disabled={!v} aria-pressed={v===2}
        aria-label={name+' box '+(i+1)+' '+['unavailable','available','spent'][v]} onClick={()=>update(i,v===1?2:1)}>
        <span>{v===2?'×':''}</span></button>)}</div></>;
}

export function Health({levels,sheet,patch}) {
  return <section><h2>Health</h2>{levels.map(([label,penalty],i)=><div className="row health-row" key={label}>
    <span>{label}{penalty?' · '+signed(penalty):''}</span>
    <button aria-label={label+' '+damage[sheet.health[i]]} onClick={()=>patch(['health',i],(sheet.health[i]+1)%4)}>{['□','⧄','☒','✱'][sheet.health[i]]}</button>
  </div>)}
    <p>Slash · bashing. Cross · lethal. Star · aggravated.</p>
  </section>;
}
export const ExperienceNotes=({sheet,patch})=><section><h2>Experience</h2>
  <label>Experience notes<textarea rows={3} value={sheet.experience} onChange={e=>patch(['experience'],e.target.value)}/></label>
</section>;

export function Table({name,columns,label=title(name),list,sheet,patch,note}) {
  return <section><h2>{label}</h2><div style={{overflowX:'auto'}}><table className="entry-table">
    <thead><tr>{columns.map(c=><th key={c}>{c}</th>)}</tr></thead>
    <tbody>{sheet[name].map((r,i)=><tr key={i}>{columns.map((c,j)=><td key={c} data-label={c}>
      <input list={j===0?list:undefined} style={{minWidth:j===0?125:68}} aria-label={title(name)+' '+(i+1)+' '+c} value={r[c]} onChange={e=>patch([name,i,c],e.target.value)}/>
      {j===0 && note?.(r)}
    </td>)}</tr>)}</tbody>
  </table></div></section>;
}

// One trait with buttons that add to a single layer of a creation draft.
export function Step({name,value,added,set,note,full}) {
  return <div className="row"><span>{name}{note && <small> · {note}</small>}</span>
    <span className="step"><button aria-label={'Lower '+name} disabled={!added} onClick={()=>set(added-1)}>−</button>
      <output>{value}</output>
      <button aria-label={'Raise '+name} disabled={full} onClick={()=>set(added+1)}>+</button></span></div>;
}
// The groups of a creation chart, with the dots given so far beside each heading.
export function Allocation({groups,given,base,max,specialities,patch,layer,note}) {
  return <div className="three trait-groups">{Object.entries(groups).map(([group,names])=><div key={group}>
    <h3>{group} · {names.reduce((n,name)=>n+(given[name]||0),0)}</h3>
    {names.map(name=><div className="trait" key={name}>
      <div className="row"><span>{name}{note?.(name) && <small> · {note(name)}</small>}</span><Dots label={name} min={base} max={max} value={base+(given[name]||0)}
        set={v=>patch([...layer,name],v-base)}/></div>
      <input aria-label={name+' speciality'} placeholder="Speciality" value={specialities[name]} onChange={e=>patch(['specialities',name],e.target.value)}/>
    </div>)}
  </div>)}</div>;
}
