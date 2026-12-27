import { useState } from 'react';
import { advance, award, balance, groups, quote } from './experience.js';
import { giftFacts } from './gifts.js';
import ExperienceLog, { Confirmation } from '../ExperienceLog.jsx';

function Advance({sheet,submit,clear}) {
  const [name,setName]=useState('Strength');
  const [options,setOptions]=useState({});
  const update=patch=>setOptions(previous=>({...previous,...patch}));
  const list=groups(sheet);
  // A Gift just learned leaves the list.
  const chosen=Object.values(list).some(names=>names.includes(name))?name:'Strength';
  const price=quote(sheet,chosen,options), xp=balance(sheet), gift=price.kind==='gift';
  return <section>
    <h2>{gift?'Learn a Gift':'Advance one dot'}</h2>
    <label>Trait<select aria-label="Trait" value={chosen} onChange={e=>{setName(e.target.value);setOptions({});clear();}}>
      {Object.entries(list).filter(([,names])=>names.length).map(([group,names])=><optgroup key={group} label={group}>
        {names.map(trait=><option key={trait}>{trait}</option>)}
      </optgroup>)}
    </select></label>
    {gift ? <><h3>{chosen}</h3><p>{price.gift.group} · {giftFacts(price.gift)}</p>
      {!price.own && <p>Outside this breed, auspice and tribe, so it costs more.</p>}</> :
      <h3>{chosen} · {price.from} → {price.to}</h3>}
    <p>Cost {price.cost} XP</p>
    {gift && <Confirmation checked={options.taught} onChange={taught=>update({taught})}>Taught by another Garou, not a spirit. Costs 1 XP more.</Confirmation>}
    <Confirmation checked={options.learned} onChange={learned=>update({learned})}>
      {price.kind==='totem'?'Agreed with the pack and the Storyteller.':'Earned in the story. One dot per Trait in each story.'}</Confirmation>
    <label>Advancement note<input value={options.note||''} onChange={e=>update({note:e.target.value})}/></label>
    <p aria-live="polite">{price.errors.join(' ') || (xp-price.cost)+' XP will remain.'}</p>
    <button disabled={!!price.errors.length} onClick={()=>submit(()=>advance(sheet,chosen,options),()=>setOptions({}))}>
      Spend {price.cost} XP on {chosen}
    </button>
    <p>Werewolf: The Apocalypse, 2nd Edition · p. 188</p>
  </section>;
}

export default function Experience({sheet,commit}) {
  return <ExperienceLog sheet={sheet} commit={commit} award={award} starting="Starting with an existing werewolf?"
    note="Rites are learned in play. Of the Backgrounds, only Totem can be raised with XP.">
    {(submit,clear)=><Advance sheet={sheet} submit={submit} clear={clear}/>}
  </ExperienceLog>;
}
