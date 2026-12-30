import { useEffect, useMemo, useRef, useState } from 'react';
import { nameKey } from './notes.js';
import PersonNotes, { OtherPeople } from './People.jsx';
import Web from './Web.jsx';
import { arrange } from './massChart.js';

function readPlaces(keep) {
  try {
    return new Map(JSON.parse(localStorage.getItem(keep) || '[]').filter(p => p.slice(1).every(Number.isFinite)).map(([id, x, y]) => [id, { x, y }]));
  } catch { return new Map(); }
}

// The relationship map of a chronicle. `map` comes from joinCharts. With `choose`, what
// players cannot see is dashed, and `details` adds controls for the picked person. An
// `people` ({ about(name), names, move(from, to) }) is what is written about everyone. An
// arrangement made by hand stays on this phone, under the name `keep`.
export default function MassChart({ map, choose, details, keep, people }) {
  const [selected, select] = useState('');
  const [past, setPast] = useState('');
  const places = useRef(null);
  places.current ||= readPlaces(keep);
  const [, redraw] = useState(0);
  const { nodes, edges } = map;
  const shape = JSON.stringify([nodes.map(n => n.id), edges.map(e => [e.from, e.to])]);
  const spots = useMemo(() => arrange(map, places.current), [shape]);
  useEffect(() => { places.current = spots; }, [spots]);
  function move(moved) {
    for (const [id, place] of moved) spots.set(id, place);
    try { localStorage.setItem(keep, JSON.stringify([...spots].map(([id, p]) => [id, Math.round(p.x), Math.round(p.y)]))); } catch { /* Only this visit, then. */ }
    redraw(n => n + 1);
  }
  const active = nodes.find(n => n.id === selected);
  const near = active ? edges.filter(e => e.from === active.id || e.to === active.id) : [];
  const other = e => nodes.find(n => n.id === (e.from === active.id ? e.to : e.from));
  const pairs = new Map();
  for (const e of edges) pairs.set(e.from + '\n' + e.to, [...pairs.get(e.from + '\n' + e.to) || [], e]);
  const lines = useMemo(() => [...pairs].map(([key, all]) => {
    const picked = !!active && all.some(e => near.includes(e));
    const visible = !choose || all.some(e => e.shown);
    return { id: key, from: all[0].from, to: all[0].to, label: all.map(e => e.label).filter(Boolean).join(' / '),
      dash: !visible, opacity: picked ? 1 : active ? .3 : visible ? .8 : .5 };
  }), [map, selected, choose]);
  const pick = id => { select(id); setPast(''); };
  const elsewhere = people.names.filter(n => !nodes.some(p => nameKey(p.name) === nameKey(n)));
  const person = elsewhere.includes(past) ? past : active?.name;
  return <><div className="iv-beside"><div>
    <Web nodes={nodes.map(n => ({ id: n.id, name: n.name, at: spots.get(n.id),
      className: 'iv-person' + (n.pc ? ' iv-pc' : '') + (choose && !n.shown ? ' iv-hidden' : '') }))}
      edges={lines} shown={selected} onPick={id => pick(id === selected && !past ? '' : id)} onMove={move} />
    <label>Person
      <select value={active ? selected : ''} onChange={e => pick(e.target.value)}>
        <option value="">Everyone</option>
        {[...nodes].sort((a, b) => a.name.localeCompare(b.name)).map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
      </select>
    </label>
    <OtherPeople names={elsewhere} picked={person === past ? past : ''} pick={setPast} />
    {person === past && past && people.move && nodes.length > 0 && <label>{past} is no longer on a chart. Move your notes to
      <select value="" onChange={e => { const to = nodes.find(n => n.id === e.target.value); people.move(past, to.name); pick(to.id); }}>
        <option value="">Choose a person</option>
        {nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
      </select>
    </label>}
  </div><div>
    {person ? <PersonNotes key={person} name={person} about={people.about(person)} scope={people.id} />
      : <p>Tap a name to read and write about that person.</p>}
  </div>
    {active && !past && <div role="region" aria-label={active.name + ' on the map'}>
      <h3>On the map</h3>
      {details?.(active, near, other)}
      {!details && (near.length ? <ul className="iv-ties">{near.map(e => <li key={e.id}>{e.label ? e.label + ' · ' : ''}{other(e).name}</li>)}</ul>
        : <p>No connections.</p>)}
    </div>}
  </div></>;
}
