import { useState } from 'react';
import { advance, award, balance, groups, quote } from './experience.js';
import { artFacts, realmFacts } from './Fields.jsx';
import ExperienceLog, { Confirmation } from '../ExperienceLog.jsx';

function Advance({sheet,submit,clear}) {
  const [name,setName]=useState('Strength');
  const [options,setOptions]=useState({});
  const update=patch=>setOptions(previous=>({...previous,...patch}));
  const list=groups(sheet), chosen=Object.values(list).some(names=>names.includes(name))?name:'Strength';
  const price=quote(sheet,chosen,options), xp=balance(sheet), art=price.kind==='arts';
  const facts=art?artFacts(sheet,chosen,price.to):price.kind==='realms' && realmFacts(sheet,chosen,price.to);
  return <section>
    <h2>Advance one dot</h2>
    <label>Trait<select aria-label="Trait" value={chosen} onChange={e=>{setName(e.target.value);setOptions({});clear();}}>
      {Object.entries(list).map(([group,names])=><optgroup key={group} label={group}>
        {names.map(trait=><option key={trait}>{trait}</option>)}
      </optgroup>)}
    </select></label>
    <h3>{chosen} · {price.from} → {price.to}</h3>
    {facts && price.to<=price.max && <p>{facts}</p>}
    <p>Cost {price.cost} XP</p>
    {price.taught && <label>Successes on the Mentor roll<input type="number" min={0} max={10} value={options.mentor??''}
      onChange={e=>update({mentor:Math.max(0,Math.floor(Number(e.target.value)||0))})}/></label>}
    {art && <Confirmation checked={options.affinity} onChange={affinity=>update({affinity})}>This is the Art of the Merit Art Affinity.</Confirmation>}
    <Confirmation checked={options.learned} onChange={learned=>update({learned})}>Earned in the story. One dot per Trait in each story.</Confirmation>
    <label>Advancement note<input value={options.note||''} onChange={e=>update({note:e.target.value})}/></label>
    <p aria-live="polite">{price.errors.join(' ') || (xp-price.cost)+' XP will remain.'}</p>
    <button disabled={!!price.errors.length} onClick={()=>submit(()=>advance(sheet,chosen,options),()=>setOptions({}))}>
      Spend {price.cost} XP on {chosen}
    </button>
    <p>Changeling: The Dreaming, 2nd Edition · p. 276</p>
  </section>;
}

export default function Experience({sheet,commit}) {
  return <ExperienceLog sheet={sheet} commit={commit} award={award} starting="Starting with an existing changeling?"
    note="Backgrounds and Merits are not bought with XP, and Banality only changes in play.">
    {(submit,clear)=><Advance sheet={sheet} submit={submit} clear={clear}/>}
  </ExperienceLog>;
}
