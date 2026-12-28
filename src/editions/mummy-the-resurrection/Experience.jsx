import { useState } from 'react';
import { advance, award, balance, groups, quote } from './experience.js';
import { VARIETIES } from './hekau.js';
import { facts } from './Fields.jsx';
import ExperienceLog, { Confirmation } from '../ExperienceLog.jsx';

function Advance({sheet,submit,clear}) {
  const [name,setName]=useState('Strength');
  const [options,setOptions]=useState({});
  const update=patch=>setOptions(previous=>({...previous,...patch}));
  const list=groups(sheet);
  // A spell just learned leaves the list.
  const chosen=Object.values(list).some(names=>names.includes(name))?name:'Strength';
  const price=quote(sheet,chosen,options), xp=balance(sheet);
  return <section>
    <h2>{price.kind==='spell'?'Learn a spell or ritual':'Advance one dot'}</h2>
    <label>Trait<select aria-label="Trait" value={chosen} onChange={e=>{setName(e.target.value);setOptions({});clear();}}>
      {Object.entries(list).map(([group,names])=><optgroup key={group} label={group}>
        {names.map(trait=><option key={trait}>{trait}</option>)}
      </optgroup>)}
    </select></label>
    {price.kind==='spell' ? <><h3>{price.title}</h3><p>{facts(price.spell)}</p></> : <h3>{chosen} · {price.from} → {price.to}</h3>}
    <p>Cost {price.cost} XP</p>
    {price.kind==='spell' && VARIETIES.test(chosen) && <label>Variety<input value={options.variety||''} onChange={e=>update({variety:e.target.value})}/></label>}
    {price.study && <Confirmation checked={options.learned} onChange={learned=>update({learned})}>
      {price.kind==='backgrounds'?'Earned in the story, and agreed with the Storyteller.':'Learning or practice completed in play.'}</Confirmation>}
    {price.kind==='balance' && <Confirmation checked={options.judged} onChange={judged=>update({judged})}>
      The Storyteller agrees that the Judges allow this rise in Balance.</Confirmation>}
    <label>Advancement note<input value={options.note||''} onChange={e=>update({note:e.target.value})}/></label>
    <p aria-live="polite">{price.errors.join(' ') || (xp-price.cost)+' XP will remain.'}</p>
    <button disabled={!!price.errors.length} onClick={()=>submit(()=>advance(sheet,chosen,options),()=>setOptions({}))}>
      Spend {price.cost} XP on {price.title||chosen}
    </button>
    <p>Mummy: The Resurrection · pp. 142, 146</p>
  </section>;
}

export default function Experience({sheet,commit}) {
  return <ExperienceLog sheet={sheet} commit={commit} award={award} starting="Starting with an existing mummy?"
    note="Backgrounds can be raised with XP when the story supports it.">
    {(submit,clear)=><Advance sheet={sheet} submit={submit} clear={clear}/>}
  </ExperienceLog>;
}
