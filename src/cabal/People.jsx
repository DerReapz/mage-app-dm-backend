import { createContext, useEffect, useRef, useState } from 'react';
import { longestBio, longestEntry, nameKey } from './notes.js';

// What others wrote about the people on a chart, where the app has a chronicle to ask.
// { others(name), hint, watch() } adds to what is on the sheet; { about(name) } replaces it.
export const People = createContext(null);

// An unfinished entry stays while the player looks at someone else or at another page.
const drafts = new Map();
const day = at => { const d = new Date(at); return Number.isNaN(+d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };

// Keeps what is being typed here and saves it after a pause, or on leaving.
function Writing({ value, save, live, ...props }) {
  const [draft, setDraft] = useState(null);
  const now = useRef({});
  now.current = { draft, save };
  const flush = () => { const { draft: text, save: keep } = now.current; if (text !== null) { keep(text); now.current.draft = null; setDraft(null); } };
  useEffect(() => {
    if (draft === null) return undefined;
    const timer = setTimeout(flush, 700);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    const hide = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); flush(); };
  }, []);
  return <textarea {...props} value={draft ?? value} onBlur={flush}
    onChange={e => (live ? save(e.target.value) : setDraft(e.target.value))} />;
}

// The biography of one person and the log of what happened with them.
// about: { own: { bio, bioShown, log: [{ id, at, text, shown }] }, others: [{ id, kind: 'bio' | 'event', by, text, at, shown }],
//   save(fn), show(entries, on), live, hint, error }. Without `own` it can only be read; `show` is for the DM.
export default function PersonNotes({ name, about, scope = '' }) {
  const { own, others, save, show, live, hint, error } = about;
  const place = scope + '\n' + nameKey(name);
  const [text, setText] = useState(() => drafts.get(place) || '');
  const [editing, setEditing] = useState('');
  const [whole, setWhole] = useState(false);
  const write = value => { if (value) drafts.set(place, value); else drafts.delete(place); setText(value); };
  const bios = others.filter(n => n.kind === 'bio');
  const log = [...(own?.log || []).map(e => ({ ...e, own: true })), ...others.filter(n => n.kind === 'event')]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
  const ownBio = { id: 'bio', own: true, kind: 'bio', shown: own?.bioShown };
  const all = [...(own?.bio.trim() ? [ownBio] : []), ...bios, ...log];
  const change = (id, fn) => save(n => ({ ...n, log: n.log.flatMap(e => (e.id === id ? fn(e) : [e])) }));
  const choice = entry => show && <label className="iv-choice"><input type="checkbox" checked={!!entry.shown}
    onChange={e => show([entry], e.target.checked)} />Players see this</label>;
  function add(e) {
    e.preventDefault();
    const entry = { id: crypto.randomUUID(), at: new Date().toISOString(), text: text.trim() };
    if (!entry.text) return;
    save(n => ({ ...n, log: [...n.log, entry] }));
    write('');
  }
  return <div role="region" className="iv-notes" aria-label={'About ' + name}>
    <h3>{name}</h3>
    {error && <p role="alert">{error}</p>}
    {own && <label>Biography
      <Writing rows={4} live={live} value={own.bio} maxLength={longestBio} placeholder={'Who is ' + name + '?'}
        save={bio => save(n => ({ ...n, bio }))} /></label>}
    {own?.bio.trim() && choice(ownBio)}
    {bios.map(b => <div key={b.id} className="iv-entry"><small>{b.by || 'Storyteller'} wrote</small><div>{b.text}</div>{choice(b)}</div>)}
    <h4>Interactions and events</h4>
    {own && <form onSubmit={add}>
      <textarea rows={2} aria-label="New log entry" value={text} maxLength={longestEntry} placeholder="What happened?" onChange={e => write(e.target.value)} />
      <div className="iv-row"><button disabled={!text.trim()}>Add to log</button>
        {show && all.length > 1 && <button type="button" onClick={() => show(all, !all.every(e => e.shown))}>
          {all.every(e => e.shown) ? 'Hide all from players' : 'Show all to players'}</button>}</div>
    </form>}
    {!log.length && <p>Nothing logged yet.</p>}
    {(whole ? log : log.slice(0, 5)).map(e => <div key={(e.own ? 'own ' : '') + e.id} className="iv-entry">
      <div className="iv-row"><small><time dateTime={e.at}>{day(e.at)}</time> · {e.own ? 'You' : e.by || 'Storyteller'}</small>
        {e.own && <span>
          <button type="button" onClick={() => setEditing(editing === e.id ? '' : e.id)}>{editing === e.id ? 'Done' : 'Edit'}</button>{' '}
          <button type="button" onClick={() => { if (window.confirm('Delete this log entry?')) change(e.id, () => []); }}>Delete</button>
        </span>}</div>
      {e.own && editing === e.id ? <Writing aria-label="Log entry" rows={3} live={live} value={e.text} maxLength={longestEntry}
        save={value => change(e.id, was => [{ ...was, text: value }])} /> : <div>{e.text}</div>}
      {choice(e)}
    </div>)}
    {log.length > 5 && <button type="button" onClick={() => setWhole(!whole)}>{whole ? 'Show the latest 5' : 'Show all ' + log.length + ' entries'}</button>}
    {hint && <p>{hint}</p>}
  </div>;
}

// People who are written about but are not on this chart, for example after a new name.
export function OtherPeople({ names, picked, pick }) {
  return names.length > 0 && <label>Others with notes
    <select value={picked} onChange={e => pick(e.target.value)}>
      <option value="">Choose a name</option>
      {names.map(n => <option key={n} value={n}>{n}</option>)}
    </select>
  </label>;
}
