import { useContext, useEffect, useMemo, useState } from 'react';
import { connected, disconnectMember, placeAt, placeOf } from './cabal.js';
import { boxSize, freeSpot } from './web.js';
import { changeNotes, followNames, listNotes, nameKey, notesOn } from './notes.js';
import PersonNotes, { OtherPeople, People } from './People.jsx';
import Web from './Web.jsx';

const newId = () => crypto.randomUUID();

export default function Cabal({ chart, change }) {
  const { members, links } = chart;
  const [selected, select] = useState('');
  const [name, setName] = useState('');
  const [description, describe] = useState('');
  const [target, choose] = useState('');
  const [past, setPast] = useState('');
  const people = useContext(People);
  useEffect(() => people?.watch?.(), [people?.watch]);
  const find = id => members.find(m => m.id === id);
  const active = find(selected) || members[0];
  const nodes = useMemo(() => members.map(m => ({ id: m.id, name: m.name, at: placeOf(m) })), [members]);
  const edges = useMemo(() => links.map(l => ({ ...l, opacity: active && [l.from, l.to].includes(active.id) ? 1 : .5 })), [links, active?.id]);
  const candidates = active ? members.filter(m => !connected(links, active.id, m.id)) : [];
  const validName = (value, id) => value.trim() && !members.some(m =>
    m.id !== id && m.name.toLowerCase() === value.trim().toLowerCase());
  function pick(id) {
    select(id);
    setPast('');
    choose('');
    describe('');
  }
  function add(e) {
    e.preventDefault();
    if (!validName(name)) return;
    const spot = freeSpot(members.map(m => ({ ...placeOf(m), ...boxSize(m.name) })), name.trim());
    const member = { id: newId(), name: name.trim(), ...placeAt(spot) };
    change(c => ({ ...c, members: [...c.members, member] }));
    pick(member.id);
    setName('');
  }
  function link(e) {
    e.preventDefault();
    if (!description.trim() || !candidates.some(m => m.id === target)) return;
    const item = { id: newId(), from: active.id, to: target, label: description.trim() };
    change(c => ({ ...c, links: [...c.links, item] }));
    choose('');
    describe('');
  }
  // The DM's own words are kept apart from the player's sheet.
  const about = name => people?.about ? people.about(name) : { own: notesOn(chart, name), others: people?.others(name) || [],
    hint: people?.hint, live: true, save: fn => change(c => changeNotes(c, name, fn)) };
  const elsewhere = people?.about ? [] : listNotes(chart).map(n => n.name).filter(n => !members.some(m => nameKey(m.name) === nameKey(n)));
  const person = elsewhere.includes(past) ? past : active?.name;
  const move = places => change(c => ({ ...c, members: c.members.map(m =>
    places.has(m.id) ? { ...m, ...placeAt(places.get(m.id)) } : m) }));
  return <>
    <form className="iv-row" onSubmit={add}>
      <input aria-label="Member name" placeholder="Cabal member name" value={name}
        maxLength={80} onChange={e => setName(e.target.value)} />
      <button disabled={!validName(name)}>Add member</button>
    </form>
    {name.trim() && !validName(name) && <p>Use a distinct name or alias for each member.</p>}
    {active && <>
      <p>Select a member to write about them or connect them. Drag a member to arrange, or use the arrow keys. Others make room.
        Drag the background to look around, and pinch or use the buttons to zoom.</p>
      <div className="iv-beside"><div>
      <Web nodes={nodes} edges={edges} shown={active.id} onPick={id => { if (id !== active.id || past) pick(id); }} onMove={move} />
      <div className="iv-row">
        <select aria-label="Selected member" value={active.id} onChange={e => pick(e.target.value)}>
          {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button onClick={() => {
          const next = window.prompt('Member name', active.name);
          if (next === null) return;
          if (validName(next, active.id)) change(c => followNames({ ...c, members: c.members.map(m => m.id === active.id ? { ...m, name: next.trim() } : m) }, c.members));
          else window.alert('Enter a unique member name.');
        }}>Rename</button>
        <button onClick={() => {
          if (!window.confirm('Remove ' + active.name + ' and all their connections? What you wrote about them is kept.')) return;
          change(c => disconnectMember(c, active.id));
          pick('');
        }}>Remove</button>
      </div>
      </div>
      <div><PersonNotes key={person} name={person} about={about(person)} scope={people?.id} /></div></div>
      {candidates.length > 0 && <form onSubmit={link}>
        <label>Connect {active.name} to
          <select value={target} onChange={e => choose(e.target.value)}>
            <option value="">Choose a member</option>
            {candidates.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <div className="iv-row">
          <input aria-label="Relationship" value={description} placeholder="Relationship, e.g. rivals"
            onChange={e => describe(e.target.value)} />
          <button disabled={!target || !description.trim()}>Connect</button>
        </div>
      </form>}
      {members.length === 1 && <p>Add another member to draw your first connection.</p>}
      {links.map(l => <div key={l.id}>
        <label>{find(l.from)?.name} ↔ {find(l.to)?.name}
          <span className="iv-row">
            <input value={l.label} onChange={e => {
              const label = e.target.value;
              change(c => ({ ...c, links: c.links.map(item => item.id === l.id ? { ...item, label } : item) }));
            }} />
          </span>
        </label>
        <button onClick={() => {
          if (window.confirm('Remove this relationship?')) change(c => ({ ...c, links: c.links.filter(item => item.id !== l.id) }));
        }}>Disconnect</button>
      </div>)}
    </>}
    <OtherPeople names={elsewhere} picked={person === past ? past : ''} pick={setPast} />
    {!active && person && <PersonNotes key={person} name={person} about={about(person)} />}
  </>;
}
