import { useEffect, useRef, useState } from 'react';
import { askRoll } from '../dice/ask.js';
import { condition, levelsOf, limitOf, mend, tracksOf } from '../tracks/tracks.js';
import { FIGHTING, attack, damage, pool, rolls } from './pools.js';
import './combat.css';

// The parts of a fight that the player's own screen and the DM's cards share. Keep src/combat/Parts.jsx
// and combat.css identical in the player and DM apps. The colours come from the variables that
// each app sets on .ft.
const MARKS = ['', '/', '×', '✱'];

// An arrow to whoever acts next, or back to the first one for a new round.
const Arrow = ({ back }) => <svg className="ft-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d={back ? 'M3 5h6.500a3.500 3.500 0 0 1 0 7H6M6 2 3 5l3 3' : 'M6 3l5 5-5 5'} /></svg>;

// Everyone in the order they act: { id, name, kind, number, state, hurt, out, idle }, where idle means
// that they get no turn. Without `pick` it only shows.
export function Timeline({ line, turn, picked, pick, label = 'Turn order' }) {
  const list = useRef(null);
  // Whoever acts moves to the middle.
  useEffect(() => {
    const now = list.current?.querySelector('[aria-current]');
    if (now) list.current.scrollTo({ left: now.offsetLeft - (list.current.clientWidth - now.offsetWidth) / 2, behavior: 'smooth' });
  }, [turn, line.length]);
  const acting = line.filter((one) => !one.out && !one.idle), last = acting.at(-1);
  const next = acting.length > 1 && acting[(acting.findIndex((one) => one.id === turn) + 1) % acting.length];
  return <ol ref={list} className="ft-line" aria-label={label}>{line.map((one) => {
    const inside = <><span className="ft-number">{one.number ?? ''}</span><strong>{one.name}</strong>
      {one.state && <small className={one.hurt ? 'ft-bad' : ''}>{one.state}</small>}</>;
    return <li key={one.id} data-kind={one.kind} data-out={one.out ? '' : undefined} data-next={one === next ? '' : undefined} aria-current={one.id === turn ? 'step' : undefined}>
      {pick ? <button type="button" aria-pressed={one.id === picked} onClick={() => pick(one.id)}>{inside}</button> : <div>{inside}</div>}
      {acting.length > 1 && acting.includes(one) && <Arrow back={one === last} />}</li>;
  })}</ol>;
}

// Which kinds of damage can be marked. 2nd Edition Mage marks a wound first and its kind elsewhere.
const kindsOf = (edition, track) => (edition === 'mage-ascension-2e' ? [['Damage', 1]] : track.marks.slice(1).map((name, i) => [name[0].toUpperCase() + name.slice(1), i + 1]));

function Health({ edition, track, sheet, marks, off, change }) {
  const levels = levelsOf(sheet, track), state = condition(marks, levels);
  const free = levels.find(([i]) => !marks[i]), less = mend(marks, levels);
  const put = (at, kind) => change(marks.map((v, i) => (i === at ? kind : v)));
  return <div className="ft-health" role="group" aria-label={track.label}>
    <div className="ft-row"><span>{track.label}</span><strong className={levels.some(([i]) => marks[i]) ? 'ft-bad' : ''}>{state}</strong></div>
    <div className="ft-levels">{levels.map(([i, name]) => <button key={i} type="button" data-marked={marks[i] ? '' : undefined} disabled={off}
      aria-label={`${name}, ${track.marks[marks[i]]}`} onClick={() => put(i, (marks[i] + 1) % track.marks.length)}>{MARKS[marks[i]]}</button>)}</div>
    <div className="ft-row ft-buttons">
      <button type="button" disabled={off || !less} onClick={() => change(less)}>Heal</button>
      {kindsOf(edition, track).map(([name, kind]) => <button key={kind} type="button" className="ft-hit" disabled={off || !free} onClick={() => put(free[0], kind)}>{name}</button>)}
    </div>
  </div>;
}

// Health and pools. `values` comes from readTracks, and `change(key, value)` keeps a new one.
export function Vitals({ edition, sheet, values, off, change }) {
  const tracks = Object.entries(tracksOf(edition));
  return <div className="ft-vitals">
    {tracks.filter(([, t]) => t.names).map(([key, track]) => <Health key={key} {...{ edition, track, sheet, off }} marks={values[key]} change={(v) => change(key, v)} />)}
    <div className="ft-pools">{tracks.filter(([, t]) => !t.names).map(([key, { label }]) => {
      const value = values[key], limit = limitOf(edition, sheet, key);
      return <div key={key} role="group" aria-label={label}><span>{label}</span>
        <button type="button" aria-label={`Less ${label}`} disabled={off || value <= 0} onClick={() => change(key, value - 1)}>−</button>
        <output>{value}<small>/{limit}</small></output>
        <button type="button" aria-label={`More ${label}`} disabled={off || value >= limit} onClick={() => change(key, value + 1)}>+</button></div>;
    })}</div>
  </div>;
}

const dice = (n) => `${n} ${n === 1 ? 'die' : 'dice'}`;
const about = (roll) => (roll.add === undefined ? `${dice(roll.dice)}, difficulty ${roll.difficulty}` : `1 die + ${roll.add}`);
function RollButton({ roll, name, by }) {
  return <button type="button" className="ft-roll" aria-label={`Roll ${by ? by + ', ' : ''}${roll.label}`} onClick={() => askRoll(by ? { ...roll, label: `${by} · ${roll.label}` } : roll)}>
    <strong>{name ?? roll.label}</strong><small>{about(roll)}</small></button>;
}

// `by` is the name that stands above the dice, for a DM who rolls for many.
export function Rolls({ who, by }) {
  return <div className="ft-rolls">{rolls(who).map((roll) => <RollButton key={roll.id} {...{ roll, by }} />)}</div>;
}

export function Weapons({ who, by }) {
  const [skills, setSkills] = useState({});
  return who.weapons.map((weapon) => {
    const skill = skills[weapon.id] ?? weapon.skill, hit = damage(who, weapon);
    return <div key={weapon.id} className="ft-weapon" role="group" aria-label={weapon.name}>
      <div><strong>{weapon.name}</strong>{weapon.about && <small>{weapon.about}</small>}</div>
      <select aria-label={`Ability for ${weapon.name}`} value={skill} onChange={(e) => setSkills({ ...skills, [weapon.id]: e.target.value })}>
        {FIGHTING.filter((name) => Object.hasOwn(who.abilities, name)).map((name) => <option key={name}>{name}</option>)}</select>
      <div className="ft-rolls"><RollButton roll={attack(who, weapon, skill)} name="Attack" by={by} />
        {hit && <RollButton roll={hit} name="Damage" by={by} />}</div>
    </div>;
  });
}

// A roll of somebody's own: what they do, in their words, with any attribute and ability.
export function Custom({ who, by }) {
  const [name, setName] = useState(''), [attribute, setAttribute] = useState('Dexterity'), [ability, setAbility] = useState('');
  const roll = pool(who, attribute, ability), label = name.trim() || [attribute, ability].filter(Boolean).join(' + ');
  const choose = (what, value, set, from, none) => <label>{what}<select aria-label={what} value={value} onChange={(e) => set(e.target.value)}>
    {none && <option value="">{none}</option>}{Object.entries(from).map(([key, n]) => <option key={key} value={key}>{key} {n}</option>)}</select></label>;
  return <div className="ft-custom">
    <input aria-label="What happens" placeholder="Such as: swing from the chandelier" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
    <div className="ft-rolls">{choose('Attribute', attribute, setAttribute, who.attributes)}{choose('Ability', ability, setAbility, who.abilities, 'None')}</div>
    <div className="ft-row ft-made"><span><strong>{dice(roll.dice)}</strong><small>{roll.parts}</small></span>
      <button type="button" className="ft-main" onClick={() => askRoll({ ...roll, label: by ? `${by} · ${label}` : label })}>Roll</button></div>
  </div>;
}

// Every attribute and ability. Two taps make a roll of them.
export function Stats({ who, by }) {
  const [attribute, setAttribute] = useState('Dexterity'), [ability, setAbility] = useState(null), [all, setAll] = useState(false);
  const known = Object.entries(who.abilities).filter(([name, n]) => all || n > 0 || name === ability);
  const roll = { ...pool(who, attribute, ability), label: ability ? `${attribute} + ${ability}` : attribute };
  return <div className="ft-stats">
    <div className="ft-traits" role="group" aria-label="Attributes">{Object.entries(who.attributes).map(([name, n]) =>
      <button key={name} type="button" aria-pressed={name === attribute} onClick={() => setAttribute(name)}>{name}<b>{n}</b></button>)}</div>
    <div className="ft-traits" role="group" aria-label="Abilities">{known.map(([name, n]) =>
      <button key={name} type="button" aria-pressed={name === ability} onClick={() => setAbility(name === ability ? null : name)}>{name}<b>{n}</b></button>)}
      <button type="button" className="ft-all" onClick={() => setAll(!all)}>{all ? 'Only trained' : 'All abilities'}</button></div>
    <div className="ft-row ft-made"><span><strong>{dice(roll.dice)}</strong><small>{roll.parts}</small></span>
      <button type="button" className="ft-main" onClick={() => askRoll(by ? { ...roll, label: `${by} · ${roll.label}` } : roll)}>Roll</button></div>
  </div>;
}
