import { Dots, Frame } from '../mage-ascension-2e/Fields.jsx';
import { Boxes, ExperienceNotes, Health, IdentityFields, Options, RatedRows, Table, Traits as Groups, signed, title } from '../SheetFields.jsx';
import { abilities, attributes, auspices, backgrounds, breeds, choices, deformities, forms, health, identity, identityNames, inForm, ranks, reaches, renown, renownFor, tables, tracks, tribes } from './schema.js';
import { GIFTS, RITES, findGift, findRite, giftFacts, listsOf, riteFacts } from './gifts.js';

export { Dots, Frame, title };

export function Identity({sheet,patch}) {
  const {breed,auspice,tribe}=sheet.identity;
  const b=breeds[breed], a=auspices[auspice], t=tribes[tribe];
  return <section><h2>Identity</h2>
    <IdentityFields keys={identity} names={identityNames} choices={choices} sheet={sheet} patch={patch}/>
    {b && <p>{breed} · {b.title}. {b.note} Starts with Gnosis {b.gnosis}. Rulebook p. {b.page}.</p>}
    {a && <p>{auspice} · {a.title}. Starts with Rage {a.rage}. Rulebook p. {a.page}.</p>}
    {t && <p>{tribe} · Starts with Willpower {t.willpower}. {t.without && 'Cannot take '+t.without.join(', ')+'. '}{t.least && 'At least three of the starting Background points go to Pure Breed. '}{t.breed && 'Lupus only.'}</p>}
  </section>;
}

export const Traits=({section,...props})=><Groups {...props} section={section} groups={section==='attributes'?attributes:abilities}/>;

const GiftNames=()=><Options id="werewolf-gifts" items={[...new Map(GIFTS.map(g=>[g.name,g])).values()]} note={g=>g.group+' '+g.level}/>;
const RiteNames=()=><Options id="werewolf-rites" items={RITES} note={r=>r.kind+(r.level?' '+r.level:'')}/>;

// Lines for names from the book or the player's own, which can grow past the printed sheet.
function Lines({name,heading,row,list,facts,sheet,patch}) {
  const rows=sheet[name];
  return <section><h2>{heading}</h2>
    <div className="two">{rows.map((v,i)=><div key={i}>
      <input list={list} aria-label={row+' '+(i+1)} value={v} onChange={e=>patch([name,i],e.target.value)}/>
      {facts(v) && <small>{facts(v)}</small>}
    </div>)}</div>
    {rows.every(v=>v.trim()) && <button onClick={()=>patch([name],[...rows,''])}>+ Add {row.toLowerCase()}</button>}
  </section>;
}
export function Gifts({sheet,patch}) {
  return <><GiftNames/><Lines name="gifts" heading="Gifts" row="Gift" list="werewolf-gifts" sheet={sheet} patch={patch}
    facts={v=>{
      const gift=findGift(v,sheet.identity);
      return gift && (listsOf(sheet.identity).includes(gift.group)?'':gift.group+' · ')+giftFacts(gift);
    }}/></>;
}
export const Backgrounds=props=><><Options id="werewolf-backgrounds" items={backgrounds}/>
  <RatedRows {...props} name="backgrounds" heading="Backgrounds" row="Background" list="werewolf-backgrounds"/></>;

export function Renown({sheet,patch}) {
  const next=sheet.rank+1, need=renownFor(sheet.identity.auspice,next);
  return <section><h2>Renown</h2>
    {renown.map(name=><div key={name}><h3>{name} · {sheet.renown[name]}</h3>
      <Dots label={name} max={10} value={sheet.renown[name]} set={v=>patch(['renown',name],v)}/>
      <small className="will-label">Temporary · {sheet.temporary[name]}/10</small>
      <Dots label={'Temporary '+name} square max={10} value={sheet.temporary[name]} set={v=>patch(['temporary',name],v)}/>
    </div>)}
    <label>Rank<select aria-label="Rank" value={sheet.rank} onChange={e=>patch(['rank'],Number(e.target.value))}>
      {ranks.map((name,i)=><option key={name} value={i+1}>{i+1} · {name}</option>)}
    </select></label>
    {need && <p>{ranks[next-1]} asks for {need}{reaches(sheet,next)?'. Reached. Win a challenge to rise.':', then a challenge.'} Rulebook p. 195.</p>}
    <p>Ten temporary points and a Rite of Accomplishment can become one permanent point.</p>
  </section>;
}

export function Advantages({sheet,patch}) {
  return <div className="three">
    <Renown sheet={sheet} patch={patch}/>
    <section><h2>Advantages</h2>
      {tracks.map(key=><div key={key} className="willpower">
        <h3>{title(key)} · {sheet[key]}</h3>
        <Dots label={title(key)} max={10} value={sheet[key]} set={v=>patch([key],v)}/>
        <Boxes name={title(key)} rating={sheet[key]} values={sheet[key+'Boxes']} update={(i,v)=>patch([key+'Boxes',i],v)}/>
      </div>)}
      <p>Tap a box to spend or restore one point.</p>
    </section>
    <div><Health levels={health} sheet={sheet} patch={patch}/><ExperienceNotes sheet={sheet} patch={patch}/></div>
  </div>;
}

export function Forms({sheet}) {
  return <section><h2>Forms</h2><p>Worked out from the Attributes on Sheet I.</p>
    <div className="three">{Object.entries(forms).map(([form,{change,difficulty,note}])=><div key={form}>
      <h3>{form} · difficulty {difficulty}</h3>
      {inForm(sheet,form).map(([name,value])=><div className="row" key={name}><span>{name} <small>{(change[name]>0?'+':'')+signed(change[name])}</small></span><strong>{value}</strong></div>)}
      {!Object.keys(change).length && <p>No change.</p>}
      {note && <p>{note}</p>}
    </div>)}</div>
  </section>;
}
export function Details({sheet,patch,part}) {
  const props={sheet,patch}, show=name=>!part || part===name;
  return <>
    {show('forms') && <Forms sheet={sheet}/>}
    {show('traits') && <div className="two">
      <RatedRows {...props} name="otherTraits" heading="Other Traits" row="Other trait"/>
      <section><h2>Marks</h2><Options id="werewolf-deformities" items={deformities}/>
        <label>Battle scars<textarea rows={4} value={sheet.battleScars} onChange={e=>patch(['battleScars'],e.target.value)}/></label>
        <label>Metis deformity<input list="werewolf-deformities" value={sheet.deformity} onChange={e=>patch(['deformity'],e.target.value)}/></label>
      </section></div>}
    {show('fetishes') && <Table name="fetishes" columns={tables.fetishes[1]} {...props}/>}
    {show('rites') && <><RiteNames/><Lines {...props} name="rites" heading="Rites" row="Rite" list="werewolf-rites" facts={v=>{const r=findRite(v);return r && riteFacts(r);}}/></>}
    {show('weapons') && <><Table name="weapons" columns={tables.weapons[1]} {...props}/>
      <section><h2>Armour</h2><label>Armour<input value={sheet.armor} onChange={e=>patch(['armor'],e.target.value)}/></label></section>
      <section><h2>Brawling</h2><p>Every manoeuvre rolls Dexterity + Brawl.</p>
        {[['Bite',5,'Strength + 1, aggravated'],['Body tackle',7,'Special, bashing'],['Claw',6,'Strength + 1, aggravated'],['Grapple',6,'Strength, bashing'],['Kick',7,'Strength + 1, bashing'],['Punch',6,'Strength, bashing']]
          .map(([name,difficulty,damage])=><div className="row" key={name}><span>{name} · difficulty {difficulty}</span><small>{damage}</small></div>)}
      </section></>}
  </>;
}
