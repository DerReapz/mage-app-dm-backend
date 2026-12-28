import { Dots, Frame } from '../mage-ascension-2e/Fields.jsx';
import { Boxes, IdentityFields, Options, RatedRows, Traits as Groups, signed, title } from '../SheetFields.jsx';
import { abilities, attributeCap, attributes, backgrounds, choices, damageTracks, health, houses, identity, identityNames, kiths, maxBruised, realms, seemings, thresholds, tracks } from './schema.js';
import { arts, cantrips, findArt, realmLevels } from './arts.js';
import { birthrights } from './creation.js';
import { flaws, merits } from './traits.js';

export { Dots, Frame, title };

const list=items=>items.length<2?items.join(''):items.slice(0,-1).join(', ')+' and '+items.at(-1);

export function Identity({sheet,patch}) {
  const {seeming,kith,house}=sheet.identity;
  const s=seemings[seeming], k=kiths[kith], h=houses[house];
  return <section><h2>Identity</h2>
    <IdentityFields keys={identity} names={identityNames} choices={choices} sheet={sheet} patch={patch}/>
    {s && <p>{seeming} · Starts with Glamour {s.glamour}, Willpower {s.willpower} and Banality {s.banality}. Rulebook p. 88.</p>}
    {k && <p>{kith} · Birthrights {list(k.birthrights)}. Frailty {k.frailty}. {k.affinity && 'Affinity with '+k.affinity+'. '}{k.never && 'Never botches '+list(k.never)+'. '}Rulebook p. {k.page}.</p>}
    {h && <p>House {house} · {h.banality?'Adds one permanent Banality. ':''}{h.page?'Rulebook p. '+h.page+'.':'The rulebook only shows its arms. Its boon and flaw are up to your Storyteller.'}</p>}
  </section>;
}
export function Threshold({sheet,patch}) {
  const kinds=sheet.identity.court==='Unseelie'?['Ravaging','Musing']:['Musing','Ravaging'];
  return <section><h2>Musing or Ravaging Threshold</h2>
    <Options id="changeling-thresholds" items={kinds.flatMap(kind=>thresholds[kind].map(name=>({name,kind})))} note={item=>item.kind}/>
    <label>How this changeling likes to gather Glamour<input list="changeling-thresholds" value={sheet.threshold} onChange={e=>patch(['threshold'],e.target.value)}/></label>
    <p>Musing suits the Seelie and Ravaging the Unseelie. Rulebook pp. 214–215.</p>
  </section>;
}

export const Traits=({section,...props})=><Groups {...props} section={section} groups={section==='attributes'?attributes:abilities}
  max={section==='attributes'?name=>Math.max(attributeCap(props.sheet.identity,name),props.sheet.attributes[name]):undefined}/>;

export const Backgrounds=props=><><Options id="changeling-backgrounds" items={backgrounds}/>
  <RatedRows {...props} grow name="backgrounds" heading="Backgrounds" row="Background" list="changeling-backgrounds"/></>;

export const artFacts=(sheet,name,level)=>{
  const art=findArt(name);
  return art && art.attribute+' '+sheet.attributes[art.attribute]+' + Realm'+(level?' · '+cantrips(name,level).join(', '):'')+' · p. '+art.page;
};
export const realmFacts=(sheet,name,level)=>[kiths[sheet.identity.kith]?.affinity===name && 'affinity, difficulty −1',
  level?realmLevels[name][level-1]:''].filter(Boolean).join(' · ');
export function Arts({sheet,patch}) {
  return <div className="two">
    <div><Options id="changeling-arts" items={Object.keys(arts)}/>
      <RatedRows sheet={sheet} patch={patch} grow name="arts" heading="Arts" row="Art" list="changeling-arts" facts={r=>artFacts(sheet,r.name,r.value)}>
        <p>Roll the Art’s Attribute plus the lowest Realm used. Scene and Time are not counted. The difficulty is the higher Banality of caster and target, plus four, minus the level of the Bunk. Rulebook p. 204.</p>
      </RatedRows></div>
    <section><h2>Realms</h2>{realms.map(name=><div key={name}>
      <div className="row"><span>{name}</span><Dots label={name} value={sheet.realms[name]} set={v=>patch(['realms',name],v)}/></div>
      {realmFacts(sheet,name,sheet.realms[name]) && <small>{realmFacts(sheet,name,sheet.realms[name])}</small>}
    </div>)}</section>
  </div>;
}

export function Health({sheet,patch}) {
  const levels=[...Array.from({length:sheet.extraBruised},(_,i)=>['Extra Bruised',0,health.length+i]),...health.map(([name,penalty],i)=>[name,penalty,i])];
  return <section><h2>Health</h2>
    <div className="row health-pair"><span/><span>{damageTracks.map(([key,kind])=><small key={key}>{kind}</small>)}</span></div>
    {levels.map(([name,penalty,i])=><div className="row health-row health-pair" key={i}><span>{name}{penalty?' · '+signed(penalty):''}</span><span>
      {damageTracks.map(([key,kind])=><button key={key} aria-label={kind+' '+name+(i<health.length?'':' '+(i-health.length+1))+' '+['unmarked','wounded','aggravated'][sheet[key][i]]}
        onClick={()=>patch([key,i],(sheet[key][i]+1)%3)}>{['□','⧄','✱'][sheet[key][i]]}</button>)}
    </span></div>)}
    <label>Extra Bruised levels<select aria-label="Extra Bruised levels" value={sheet.extraBruised} onChange={e=>patch(['extraBruised'],Number(e.target.value))}>
      {Array.from({length:maxBruised+1},(_,n)=><option key={n}>{n}</option>)}</select></label>
    <p>Slash · wounded. Star · aggravated. Grown trolls and the Merit Huge Size add Bruised levels.</p>
  </section>;
}
export function Tempers({sheet,patch}) {
  return <section><h2>Tempers</h2>
    {tracks.map(key=><div key={key} className="willpower"><h3>{title(key)} · {sheet[key]}</h3>
      <Dots label={title(key)} max={10} value={sheet[key]} set={v=>patch([key],v)}/>
      <Boxes name={title(key)} rating={sheet[key]} values={sheet[key+'Boxes']} update={(i,v)=>patch([key+'Boxes',i],v)}/>
    </div>)}
    <p>Tap a box to spend or restore one point.</p>
    <h3>Banality · {sheet.banality}</h3>
    <Dots label="Banality" max={10} value={sheet.banality} set={v=>patch(['banality'],v)}/>
    <small className="will-label">Temporary · {sheet.temporaryBanality}/10</small>
    <Dots label="Temporary Banality" square max={10} value={sheet.temporaryBanality} set={v=>patch(['temporaryBanality'],v)}/>
    <p>When temporary Banality would pass ten, remove those ten and add one permanent point. Rulebook p. 150.</p>
    {sheet.temporaryBanality>sheet.glamour && <p>Temporary Banality is above permanent Glamour, so the Mists are closing in.</p>}
  </section>;

}

const named=(book,label)=>Object.entries(book).map(([name,[page,low,high=low]])=>({name:name+' ('+label+' '+(low===high?low:low+'–'+high)+')',page}));
export function Other({sheet,patch}) {
  const rows=sheet.otherTraits;
  return <section><h2>Other Traits</h2>
    <Options id="changeling-traits" items={[...named(merits,'Merit'),...named(flaws,'Flaw')]} note={t=>'p. '+t.page}/>
    <p>Merits, Flaws and anything else without a place of its own.</p>
    <div className="two">{rows.map((v,i)=><input key={i} list="changeling-traits" aria-label={'Other trait '+(i+1)} value={v} onChange={e=>patch(['otherTraits',i],e.target.value)}/>)}</div>
    {rows.every(v=>v.trim()) && <button onClick={()=>patch(['otherTraits'],[...rows,''])}>+ Add trait</button>}
  </section>;
}
export function Birthrights({sheet,patch}) {
  const usual=birthrights(sheet.identity);
  return <section><h2>Birthrights and Frailties</h2>
    <label>Birthrights and Frailties<textarea rows={3} value={sheet.birthrights} onChange={e=>patch(['birthrights'],e.target.value)}/></label>
    {usual && usual!==sheet.birthrights && <button onClick={()=>patch(['birthrights'],usual)}>Use those of the {sheet.identity.kith.toLowerCase()}</button>}
  </section>;
}

const parts=[
  ['names','Names',[['mortalName','Mortal name'],['faerieName','Faerie name'],['trueAge','Mortal age'],['profession','Mortal profession'],['companions','Chimera, companions and treasures',5]]],
  ['looks','Description',[['mortalLook','Mortal',7],['changelingLook','Changeling',7]]],
  ['personality','Personality',[['quirks','Quirks',3],['goals','Motivations and goals',3]]],
  ['lives','Identity',[['mortalLife','Mortal',7],['changelingLife','Changeling',7]]],
  ['oathcircle','Oathcircle and notes',[['oathcircle','Oathcircle',5],['notes','Other notes',5]]],
];
export function Details({sheet,patch,part}) {
  return parts.filter(([key])=>!part || part===key).map(([key,heading,rows])=><section key={key}><h2>{heading}</h2>
    <div className="two">{rows.map(([name,label,lines])=>{
      const path=name==='trueAge'?[name]:['page2',name];
      const props={value:name==='trueAge'?sheet.trueAge:sheet.page2[name],onChange:e=>patch(path,e.target.value)};
      return <label key={name}>{label}{lines?<textarea rows={lines} {...props}/>:<input {...props}/>}</label>;
    })}</div></section>);
}
