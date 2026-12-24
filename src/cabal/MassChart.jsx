import { useEffect, useMemo, useRef, useState } from 'react';
import ZoomFrame from './ZoomFrame.jsx';
import { arrange } from './massChart.js';

// The relationship map of a chronicle. `map` comes from joinCharts. With `choose`, what
// players cannot see is dashed, and `details` adds controls for the picked person.
export default function MassChart({ map, choose, details }) {
  const [selected, select] = useState('');
  const board = useRef(null);
  const places = useRef(new Map());
  const { nodes, edges } = map;
  const shape = JSON.stringify([nodes.map(n => n.id), edges.map(e => [e.from, e.to])]);
  const spots = useMemo(() => arrange(map, places.current), [shape]);
  useEffect(() => { places.current = spots; }, [spots]);
  const active = nodes.find(n => n.id === selected);
  const near = active ? edges.filter(e => e.from === active.id || e.to === active.id) : [];
  const other = e => nodes.find(n => n.id === (e.from === active.id ? e.to : e.from));
  const pairs = new Map();
  for (const e of edges) pairs.set(e.from + '\n' + e.to, [...pairs.get(e.from + '\n' + e.to) || [], e]);
  return <>
    <ZoomFrame count={nodes.length} shown={selected} board={board}>
      {zoom => <>
        <svg width="100%" height="100%" aria-hidden="true" style={{ overflow: 'visible' }}>
          {[...pairs].map(([key, all]) => {
            const a = spots.get(all[0].from), b = spots.get(all[0].to);
            const picked = !!active && all.some(e => near.includes(e));
            const visible = !choose || all.some(e => e.shown);
            const label = all.map(e => e.label).filter(Boolean).join(' / ');
            return <g key={key} opacity={picked ? 1 : active ? .3 : visible ? .8 : .5}>
              <line x1={a.x+'%'} y1={a.y+'%'} x2={b.x+'%'} y2={b.y+'%'} stroke="var(--accent)"
                strokeWidth={Math.max(1, 2*zoom)} strokeDasharray={visible ? undefined : 8*zoom + ' ' + 6*zoom} />
              {label && <text x={(a.x+b.x)/2+'%'} y={(a.y+b.y)/2+'%'} dy="0.3em" textAnchor="middle" fill="var(--ink)" stroke="var(--base)"
                strokeWidth={5*zoom} paintOrder="stroke" fontSize={14*zoom}>{label.length > 16 ? label.slice(0,15)+'…' : label}</text>}
            </g>;
          })}
        </svg>
        {nodes.map(n => <button type="button" key={n.id} title={n.name} aria-pressed={n.id === selected}
          className={'iv-member iv-person' + (n.pc ? ' iv-pc' : '') + (choose && !n.shown ? ' iv-hidden' : '')}
          style={{ left: spots.get(n.id).x+'%', top: spots.get(n.id).y+'%' }}
          onClick={() => select(n.id === selected ? '' : n.id)}>{n.name}</button>)}
      </>}
    </ZoomFrame>
    <label>Person
      <select value={active ? selected : ''} onChange={e => select(e.target.value)}>
        <option value="">Everyone</option>
        {[...nodes].sort((a, b) => a.name.localeCompare(b.name)).map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
      </select>
    </label>
    {active && <section aria-label={active.name}>
      <h3>{active.name}</h3>
      {details?.(active, near, other)}
      {!details && (near.length ? <ul className="iv-ties">{near.map(e => <li key={e.id}>{e.label ? e.label + ' · ' : ''}{other(e).name}</li>)}</ul>
        : <p>No connections.</p>)}
    </section>}
  </>;
}
