import { useRef, useState } from 'react';
import { connected, disconnectMember, freePosition, position } from './cabal.js';
import ZoomFrame from './ZoomFrame.jsx';

const newId = () => crypto.randomUUID();

export default function Cabal({ chart, change }) {
  const { members, links } = chart;
  const [selected, select] = useState('');
  const [name, setName] = useState('');
  const [description, describe] = useState('');
  const [target, choose] = useState('');
  const drag = useRef(null);
  const board = useRef(null);
  const find = id => members.find(m => m.id === id);
  const active = find(selected) || members[0];
  const candidates = active ? members.filter(m => !connected(links, active.id, m.id)) : [];
  const validName = (value, id) => value.trim() && !members.some(m =>
    m.id !== id && m.name.toLowerCase() === value.trim().toLowerCase());
  function pick(id) {
    select(id);
    choose('');
    describe('');
  }
  function add(e) {
    e.preventDefault();
    if (!validName(name)) return;
    const member = { id: newId(), name: name.trim(), ...freePosition(members) };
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
  function update(id, patch) {
    change(c => ({ ...c, members: c.members.map(m => m.id === id ? { ...m, ...patch } : m) }));
  }
  function move(e, m) {
    const d = drag.current;
    if (!d || d.id !== m.id || e.pointerId !== d.pointer) return;
    const rect = board.current.getBoundingClientRect();
    update(m.id, position(d.x + (e.clientX - d.left)*100/rect.width, d.y + (e.clientY - d.top)*100/rect.height));
  }
  return <>
    <form className="iv-row" onSubmit={add}>
      <input aria-label="Member name" placeholder="Cabal member name" value={name}
        maxLength={80} onChange={e => setName(e.target.value)} />
      <button disabled={!validName(name)}>Add member</button>
    </form>
    {name.trim() && !validName(name) && <p>Use a distinct name or alias for each member.</p>}
    {active && <>
      <p>Select a member to connect them. Drag to arrange, or use the arrow keys.
        Pinch or use the buttons to zoom.</p>
      <ZoomFrame count={members.length} shown={active.id} board={board} onPinch={() => { drag.current = null; }}>
        {zoom => <>
          <svg width="100%" height="100%" aria-hidden="true" style={{ overflow: 'visible' }}>
            {links.map(l => {
              const a = find(l.from), b = find(l.to);
              if (!a || !b) return null;
              const x = (a.x+b.x)/2 + '%', y = (a.y+b.y)/2 + '%';
              return <g key={l.id}>
                <line x1={a.x+'%'} y1={a.y+'%'} x2={b.x+'%'} y2={b.y+'%'}
                  stroke="var(--accent)" strokeWidth={Math.max(1, 2*zoom)} opacity={[a,b].includes(active) ? 1 : .5} />
                <text x={x} y={y} dy="0.3em" textAnchor="middle" fill="var(--ink)" stroke="var(--base)"
                  strokeWidth={5*zoom} paintOrder="stroke" fontSize={14*zoom}>{l.label.length > 16 ? l.label.slice(0,15)+'…' : l.label}</text>
              </g>;
            })}
          </svg>
          {members.map(m => <button key={m.id} className="iv-member" title={m.name}
            aria-pressed={m.id === active.id} style={{ left: m.x+'%', top: m.y+'%' }}
            onClick={() => { if (m.id !== active.id) pick(m.id); }}
            onPointerDown={e => {
              if (!e.isPrimary || e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { id:m.id, pointer:e.pointerId, x:m.x, y:m.y, left:e.clientX, top:e.clientY };
            }}
            onPointerMove={e => move(e,m)} onLostPointerCapture={() => { drag.current = null; }}
            onKeyDown={e => {
              const delta = { ArrowUp:[0,-4], ArrowDown:[0,4], ArrowLeft:[-4,0], ArrowRight:[4,0] }[e.key];
              if (delta) { e.preventDefault(); update(m.id, position(m.x+delta[0],m.y+delta[1])); }
            }}>{m.name}</button>)}
        </>}
      </ZoomFrame>
      <div className="iv-row">
        <select aria-label="Selected member" value={active.id} onChange={e => pick(e.target.value)}>
          {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button onClick={() => {
          const next = window.prompt('Member name', active.name);
          if (next === null) return;
          if (validName(next, active.id)) update(active.id, { name: next.trim() });
          else window.alert('Enter a unique member name.');
        }}>Rename</button>
        <button onClick={() => {
          if (!window.confirm('Remove ' + active.name + ' and all their connections?')) return;
          change(c => disconnectMember(c, active.id));
          pick('');
        }}>Remove</button>
      </div>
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
  </>;
}
