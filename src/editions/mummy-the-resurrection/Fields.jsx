import { Dots, Frame } from '../mage-ascension-2e/Fields.jsx';
import { Boxes, ExperienceNotes, Health, IdentityFields, Options, RatedRows as Rows, Table, Traits as Groups, title } from '../SheetFields.jsx';
import { allAbilities, amenti, attributes, backgrounds, choices, extraAbilities, health, hekau, identity, tables } from './schema.js';
import { SPELLS, findSpell } from './hekau.js';
import './mummy.css';

export { Dots, Frame, title };
const extra=new Set(Object.values(extraAbilities).flat());

export function Identity({sheet,patch}) {
  const type=amenti[sheet.identity.amenti];
  return <section><h2>Identity</h2><IdentityFields keys={identity} choices={choices} sheet={sheet} patch={patch}/>
  {type && <div>
    <h3>{sheet.identity.amenti} · {type.title}</h3>
    <p>{type.path?'Favored path: '+type.path+'.':'No favored path.'} {type.soul && 'New '+type.soul+'. '}{type.without && 'Cannot take '+type.without.join(', ')+'. '}</p>
    <p>Gift · {type.gift}</p><p>Burden · {type.burden}</p><p>Rulebook p. {type.page}</p>
  </div>}
  </section>;
}

export function Traits({section,...props}) {
  const {sheet,phone,table}=props, isAttr=section==='attributes';
  return <Groups {...props} section={section} groups={isAttr?attributes:allAbilities}
    max={name=>isAttr?Math.max(5,sheet.balance,sheet.attributes[name]):5}>
    {!isAttr && <p>{[...extra].filter(n=>!phone || Object.values(allAbilities)[table].includes(n)).join(', ')} print under Other Traits.</p>}
  </Groups>;
}
export function RatedRows({other=false,...props}) {
  if (other) return <Rows {...props} name="otherTraits" heading="Other Traits" row="Other trait"/>;
  return <><Options id="mummy-backgrounds" items={backgrounds}/>
    <Rows {...props} name="backgrounds" heading="Backgrounds" row="Background" list="mummy-backgrounds"/></>;
}

const SpellNames=()=><Options id="mummy-spells" items={SPELLS} note={s=>s.path+' '+s.level}/>;
export const facts=s=>s.path+' '+s.level+' · '+s.kind+' · '+s.trait+', difficulty '+s.difficulty+' · Sekhem '+s.sekhem+' · p. '+s.page;

export function Hekau({sheet,patch}) {
  const favored=amenti[sheet.identity.amenti]?.path;
  return <div className="two"><section><h2>Hekau</h2>
    {hekau.map(name=><div className="trait" key={name}><div className="row">
      <span>{name}{name===favored && <small> · favored</small>}</span>
      <Dots label={name} value={sheet.hekau[name]} set={v=>patch(['hekau',name],v)}/>
    </div></div>)}
    {hekau.some(name=>sheet.hekau[name]>sheet.balance) && <p>No path may exceed Balance, which is {sheet.balance}.</p>}
  </section><section><h2>Spells and rituals at hand</h2><SpellNames/>
    {sheet.spellNotes.map((v,i)=><input key={i} list="mummy-spells" aria-label={'Spell or ritual at hand '+(i+1)} value={v}
      onChange={e=>patch(['spellNotes',i],e.target.value)}/>)}
    <p>The full list is on Sheet II.</p>
  </section></div>;
}

export function Advantages({sheet,patch}) {
  return <div className="three">
    <section><h2>Advantages</h2>
      <div className="arete"><h3>Balance · {sheet.balance}</h3><Dots label="Balance" min={1} max={10} value={sheet.balance} set={v=>patch(['balance'],v)}/></div>
      {[['willpower','willBoxes'],['sekhem','sekhemBoxes']].map(([key,boxes])=><div key={key} className={key==='sekhem'?'willpower sekhem':key}>
        <h3>{title(key)} · {sheet[key]}</h3>
        <Dots label={title(key)} max={10} value={sheet[key]} set={v=>patch([key],v)}/>
        <Boxes name={title(key)} rating={sheet[key]} values={sheet[boxes]} update={(i,v)=>patch([boxes,i],v)}/>
      </div>)}
      <p>Tap a box to spend or restore one point.</p>
      {sheet.sekhem>sheet.balance && <p>Permanent Sekhem may not exceed Balance, which is {sheet.balance}.</p>}
    </section>
    <Health levels={health} sheet={sheet} patch={patch}/>
    <ExperienceNotes sheet={sheet} patch={patch}/>
  </div>;
}

export function Details({sheet,patch,part}) {
  const props={sheet,patch}, show=name=>!part || part===name;
  return <>
    {show('merits') && <div className="two"><Table name="merits" columns={tables.merits[1]} {...props}/><Table name="flaws" columns={tables.flaws[1]} {...props}/></div>}
    {show('traits') && <div className="two"><RatedRows {...props} other from={6}/></div>}
    {show('spells') && <><SpellNames/><Table name="spells" columns={tables.spells[1]} label="Spells and rituals" list="mummy-spells" {...props} note={r=>{
      const spell=findSpell(r.Name);
      return spell && <small>{facts(spell)}</small>;
    }}/></>}
    {show('weapons') && <><Table name="weapons" columns={tables.weapons[1]} {...props}/>
      <section><h2>Armour</h2><div className="two">{['class','rating','penalty','description'].map(key=>
        <label key={key}>{title(key)}<input value={sheet.armor[key]} onChange={e=>patch(['armor',key],e.target.value)}/></label>)}</div></section></>}
  </>;
}
