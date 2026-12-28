import { useState } from 'react';
import { advance, award, balance, groups, quote, studyLimit } from './experience.js';
import ExperienceLog, { Confirmation } from '../ExperienceLog.jsx';

function Advance({ sheet, submit, clear }) {
  const [name, setName] = useState('Strength');
  const [options, setOptions] = useState({});
  const update = patch => setOptions(previous => ({ ...previous, ...patch }));
  const xp = balance(sheet);
  const price = quote(sheet, name, options);
  const limit = studyLimit(sheet, options.source);
  const sources = ['Mentor','Library','Instruction'].filter(source => studyLimit(sheet, source));
  return (
      <section>
        <h2>Advance one dot</h2>
        <label>Trait<select aria-label="Trait" value={name} onChange={e => {setName(e.target.value); setOptions({}); clear();}}>
          {Object.entries(groups).map(([group,names]) => <optgroup key={group} label={group}>
            {names.map(trait => <option key={trait}>{trait}</option>)}
          </optgroup>)}
        </select></label>
        <h3>{name} · {price.from} → {price.to}</h3>
        <p>{price.specialty && 'Tradition specialty · '}Base cost {price.base} XP</p>
        {price.studyEligible && <>
          <Confirmation checked={options.trained} onChange={trained => update({ trained })}>
            {price.group === 'Spheres' ? 'Sphere study completed, including the time agreed with the Storyteller.' :
              name === 'Do' ? 'Training completed with an Akashic teacher.' : 'Learning or practice completed in play.'}
          </Confirmation>
          {price.group === 'Spheres' && <p>Allow at least a month per lower rank. Rank 3 and above can take a year or longer. Check your focus on Sheet I.</p>}
          <label>Study discount<select aria-label="Study discount" value={options.source || ''} onChange={e => update({source:e.target.value, successes:0, studyConfirmed:false})}>
            <option value="">None</option>
            {sources.map(source => <option key={source}>{source}</option>)}
          </select></label>
          {options.source && <>
            <p>One relevant source and one difficulty 7 roll per attempt. Each success saves one XP, leaving at least one payable.</p>
            {options.source === 'Library' && <p>Double study time from the fourth consecutive use of this Library for the same subject.</p>}
            {options.source === 'Instruction' && <p>Use the teacher’s Instruction roll, made by their player or the Storyteller.</p>}
            <label>Study successes<select aria-label="Study successes" value={options.successes} onChange={e => update({ successes:Number(e.target.value) })}>
              {Array.from({length:limit+1},(_,i) => <option key={i}>{i}</option>)}
            </select></label>
            <Confirmation checked={options.studyConfirmed} onChange={studyConfirmed => update({ studyConfirmed })}>
              At least a week of study completed with an eligible source covering this rank. I have checked the roll and any extra time.
            </Confirmation>
          </>}
        </>}
        {name === 'Arete' && <label>Seeking outcome<select aria-label="Seeking outcome" value={options.seeking || ''} onChange={e => update({seeking:e.target.value})}>
          <option value="">Pending or failed</option>
          <option>Seeking and Epiphany</option><option>Storyteller waiver</option>
        </select></label>}
        <label>Advancement note<input value={options.note || ''} onChange={e => update({note:e.target.value})}/></label>
        <p aria-live="polite">{price.saved > 0 && 'Study saves ' + price.saved + ' XP. '}
          {price.errors.join(' ') || (xp-price.cost) + ' XP will remain.'}</p>
        <button disabled={!!price.errors.length} onClick={() => submit(() => advance(sheet, name, options), () => setOptions({}))}>
          Spend {price.cost} XP on {name}
        </button>
        <p>2E core · pp. 125, 132–134, 139, 227–229</p>
      </section>
  );
}

export default function Experience({ sheet, commit }) {
  return <ExperienceLog sheet={sheet} commit={commit} award={award} starting="Starting with an existing mage?"
    note="Backgrounds change through play. They have no XP price.">
    {(submit, clear) => <Advance sheet={sheet} submit={submit} clear={clear}/>}
  </ExperienceLog>;
}
