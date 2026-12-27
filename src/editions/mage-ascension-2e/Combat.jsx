import { useState } from 'react';
import { health } from './schema.js';
import { state, classify, depth, gaps, penalty, blocked, times, armour, kinds, moves, weapon, baseDamage,
  actionInfo, turn, equip, spendMagic, act, injury, soak, natural, heal, pool } from './combat.js';

function Choice({label,value,set,options}) {
  return <label>{label}<select value={value} onChange={e=>set(typeof value==='number'?Number(e.target.value):e.target.value)}>
    {options.map((option,i)=><option key={i} value={typeof value==='number'?i:option}>{option}</option>)}
  </select></label>;
}
function NumberField({label,value,set,min=0,max=100}) {
  return <label>{label}<input type="number" min={min} max={max} value={value}
    onChange={e=>set(e.target.value)}/></label>;
}
function Check({value,set,children}) {
  return <label className="xp-check"><input type="checkbox" checked={value} onChange={e=>set(e.target.checked)}/>{children}</label>;
}
function Actions({s,run}) {
  const [choice,choose]=useState(0), [mode,setMode]=useState('Melee');
  const [adjust,setAdjust]=useState('0'), [modifier,setModifier]=useState('0');
  const [opposed,setOpposed]=useState('0'), [specialty,setSpecialty]=useState(false);
  const list=[['Initiative','Alertness',4],['Dodge','Dodge',6],...moves,
    ...s.weapons.filter(w=>w.Weapon.trim()).map(w=>weapon(w,mode))];
  const move=list[choice]||list[0], [name,skill,,value]=move;
  const opts={adjust:+adjust,modifier:+modifier,opposed:+opposed,specialty};
  const {dice,difficulty,attr,specialty:traits}=actionInfo(s,move,opts.adjust,opts.modifier);
  const attack=!!value||name.startsWith('Sheet II'), damage=attack?baseDamage(s,value):null;
  const invalid=attack&&damage===null||!difficulty;
  const rolled=choice===0&&state(s).initiative!==null;
  function reset(index) {
    choose(index);setAdjust('0');setModifier('0');setOpposed('0');setSpecialty(false);
  }
  return <section><h2>Actions</h2>
    <Choice label="Action" value={choice} set={reset} options={list.map(([n,a])=>n+' · '+a)}/>
    {name.startsWith('Sheet II')&&<Choice label="Weapon class" value={mode} set={setMode} options={['Melee','Firearms','Crossbow','Brawl']}/>}
    {invalid&&<p>Enter a difficulty of 2–10 and damage like 4 or Str+1 on Sheet II.</p>}
    <p>{attr} + {skill} · {dice} dice at difficulty {difficulty??'?'}</p>
    {skill==='Alertness'&&<p>Adjust for a slow focus. A botch forfeits this turn.</p>}
    {skill==='Dodge'&&<p>Declare before the attack. Close combat adds 1 difficulty per extra foe. For gunfire use 2, 4, 6, 7 or 8 according to cover.</p>}
    {attack&&<><NumberField label="Target dodge successes" value={opposed} set={setOpposed}/>
      <p>Base damage {damage??'?'} dice. {skill==='Do'||skill==='Firearms'&&move[4]!==false?'Add net hits. ':''}Target rolls soak separately.</p></>}
    <NumberField label="Dice adjustment (including splits)" min={-40} max={40} value={adjust} set={setAdjust}/>
    <NumberField label="Difficulty adjustment" min={-10} max={10} value={modifier} set={setModifier}/>
    {!!traits.length&&<Check value={specialty} set={setSpecialty}>Reroll tens if applicable · {traits.map(t=>s.specialities[t]).join(' / ')}</Check>}
    {skill==='Do'&&!s.abilities.Do&&<p>Do training required.</p>}
    <div className="fight-actions"><button className="primary" disabled={!!blocked(s)||invalid||rolled||!dice||skill==='Do'&&!s.abilities.Do}
      onClick={()=>{if(run(()=>act(s,move,opts)))reset(choice===0?2:choice);}}>Roll {name}</button>
      <button disabled={!!blocked(s)||state(s).magic} onClick={()=>run(()=>spendMagic(s))}>Mark magick used</button></div>
    <p>Declare splits and magick before acting. Manage remaining dice at the table. Highest initiative declares last and acts first. Ties act together. Zero acts last.</p>
    <Result s={s}/>
  </section>;
}
function Result({s}) {
  return <div className="fight-status" role="status">{state(s).log[0]||'No actions yet'}</div>;
}
function Damage({s,run}) {
  const c=state(s), [amount,setAmount]=useState(''), [kind,setKind]=useState('Normal');
  const [stun,setStun]=useState(false);
  function apply(roll) {
    if(run(()=>roll?soak(s,+amount,kind,stun):injury(s,+amount,kind,stun))) setAmount('');
  }
  return <section><h2>Incoming damage</h2>
    <p>Sheet II armour · {s.armor||'None listed'}. Select the class explicitly.</p>
    <Choice label="Worn armour" value={c.armour} set={v=>run(()=>equip(s,v))}
      options={armour.map(([dice,diff],i)=>i?'Class '+i+' · +'+dice+' soak / +'+diff+' Dex difficulty':'None')}/>
    <Choice label="Wound type" value={kind} set={setKind} options={kinds}/>
    <p>Use Natural only for backlash or Pattern leakage. Use direct loss for unsoakable attacks or damage already soaked.</p>
    <NumberField label="Damage successes or direct levels" value={amount} set={setAmount} min={1}/>
    {!!c.turn&&<Check value={stun} set={setStun}>Optional stun if this hit exceeds Stamina</Check>}
    <div className="fight-actions">
      <button disabled={!+amount||c.dead||gaps(s)} onClick={()=>apply(true)}>Soak · {pool(s,'Stamina')+armour[c.armour][0]} dice</button>
      <button disabled={!+amount||c.dead||gaps(s)} onClick={()=>apply(false)}>Apply direct loss</button>
    </div>
    <Result s={s}/>
  </section>;
}
function Recovery({s,run}) {
  const c=state(s), d=depth(s);
  const [self,setSelf]=useState('Self'),[successes,setSuccesses]=useState(''),[count,setCount]=useState('1');
  const [vulgar,setVulgar]=useState(false),[permission,setPermission]=useState(false);
  if(!d||c.dead||gaps(s)) return null;
  return <section><h2>Recovery</h2>
    {s.health[d-1]===2?<p>Permanent mark. Review on Sheet I with your Storyteller.</p>:<>
      <p>{c.wounds[d-1]} · {times[d-1]} to recover this level. Confirm elapsed time at the table.</p>
      <div className="fight-actions"><button onClick={()=>run(()=>natural(s))}>Complete rest · {times[d-1]}</button></div>
      <h3>Apply resolved Life healing</h3>
      <Choice label="Healer" value={self} set={setSelf} options={['Self','Other mage']}/>
      <p>Life 2 for self, Life 3 for others. Applying self-healing marks magick used automatically. Each aggravated level costs the healer 1 Quintessence. {self==='Self'?'Available · '+s.quintessence:'Confirm payment on the other sheet.'}</p>
      <NumberField label="Healing successes" value={successes} set={setSuccesses}/>
      <NumberField label="Levels to restore" value={count} set={setCount} min={1} max={d}/>
      <Check value={vulgar} set={setVulgar}>Vulgar magick</Check>
      {c.treated>0&&<Check value={permission} set={setPermission}>Storyteller approved another attempt after recovery time</Check>}
      <div className="fight-actions"><button disabled={!+successes} onClick={()=>{
        if(run(()=>heal(s,{successes:+successes,count:+count,self:self==='Self',vulgar,permission}))){
          setSuccesses('');setPermission(false);setVulgar(false);
        }
      }}>Apply healing</button></div>
    </>}
  </section>;
}
export default function Combat({sheet:s,commit}) {
  const c=state(s), d=depth(s);
  const [undo,setUndo]=useState(null), [error,setError]=useState('');
  function run(fn,reverting=false) {
    try {
      const next=fn();
      if(next.combat?.dead&&!c.dead&&!window.confirm('Damage exceeds Incapacitated. Mark this character dead?')) return false;
      commit(next);setError('');setUndo(reverting?null:{before:s,after:next});return true;
    } catch(e) { setError(e.message);return false; }
  }
  return <>
    {error&&<div className="fight-error" role="alert"><button onClick={()=>setError('')}>Dismiss</button> {error}</div>}
    <section>
      <h2>{c.turn?'Turn '+c.turn:'Combat'} · {c.dead?'Dead':health[d-1]||'Healthy'}</h2>
      <div className="fight-track">{s.health.map((v,i)=><span key={i} className={v?'marked':''}
        title={health[i]+' '+c.wounds[i]}>{['–','/','×'][v]}{['','A','N'][kinds.indexOf(c.wounds[i])]}</span>)}</div>
      <small>/ temporary · × permanent · A aggravated · N natural only</small>
      {!!d&&<details><summary>Review wound types</summary>
        <p>Existing marks default to Normal. Changing the type preserves temporary and permanent marks.</p>
        {s.health.map((v,i)=>v?<Choice key={i} label={health[i]} value={c.wounds[i]} options={kinds}
          set={kind=>run(()=>classify(s,i,kind))}/>:null)}
      </details>}
      <p>Initiative {c.initiative===-1?'botch':c.initiative??'—'} · Magick {c.magic?'used':'unused'}{c.stunNext?' · stunned next turn':''}</p>
      {blocked(s)&&<strong>{blocked(s)}</strong>}
      {d>0&&d<7&&<p>−{penalty(s)} dice including Willpower · Arete exempt</p>}
      <div className="fight-actions">
        <button className="primary" disabled={c.dead||gaps(s)} onClick={()=>run(()=>turn(s))}>{c.turn?'Next turn':'Start combat'}</button>
        {!!c.turn&&<button onClick={()=>run(()=>turn(s,true))}>End combat</button>}
        <button disabled={undo?.after!==s} onClick={()=>run(()=>undo.before,true)}>Undo last change</button>
      </div>
    </section>
    <div className="two"><Actions key={c.turn} s={s} run={run}/><Damage s={s} run={run}/><Recovery s={s} run={run}/>
      <section><h2>Recent events</h2><small>Last 20 events · saved with this character</small>
        {c.log.map((line,i)=><div key={i} className="fight-log">{line}</div>)}</section>
    </div>
  </>;
}
