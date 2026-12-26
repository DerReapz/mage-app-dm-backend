import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { canReward, chartName, describeCharacter, rewardEditions } from '../lib/characterEdition.js';
import { homeKey } from '../lib/home.js';
import { supabase } from '../lib/supabase.js';
import RelationsPanel from '../components/RelationsPanel.jsx';
import { ChartEditor } from '../screens/CabalScreen.jsx';
import CharacterSheetView from '../screens/CharacterSheetView.jsx';
import GroupXp from './GroupXp.jsx';
import Notes from './Notes.jsx';
import QuickCard, { standing } from './QuickCard.jsx';
import { Details, History } from './PlayerFile.jsx';
import { useTracks } from './useTracks.js';
import './command.css';

const GROUP = [['quick', 'Quick'], ['map', 'Relationships'], ['notes', 'Notes']];
const PLAYER = [['quick', 'Quick'], ['sheet', 'Sheet'], ['details', 'Details'], ['history', 'History'], ['map', 'Relationships'], ['notes', 'Notes']];
const wide = window.matchMedia('(min-width: 900px)');

// Coming back from another tab returns to the same player and section.
let last = {};

// The DM's main screen: every player at a glance, with the one chosen beside them.
export default function CommandCentre({ session, rows, loading, refresh, bar }) {
  const G = useTheme();
  const [chosen, setChosen] = useState(last.session === session.id ? last.chosen : null);
  const [section, setSection] = useState(last.session === session.id ? last.section : 'quick');
  const [xp, setXp] = useState(null);
  const [split, setSplit] = useState(wide.matches);
  const [top, setTop] = useState(0);
  const [editions, setEditions] = useState(['mage-ascension-2e']);
  const [home, setHome] = useState(() => localStorage.getItem(homeKey(session.dm_id)) === session.id);
  const root = useRef(null);
  useEffect(() => {
    const change = () => setSplit(wide.matches);
    wide.addEventListener('change', change);
    return () => wide.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    let live = true;
    rewardEditions(supabase).then((list) => { if (live && list) setEditions(list); });
    return () => { live = false; };
  }, [session.id]);
  // The player strip stays below the chronicle's own tabs, whose height follows the text size.
  useLayoutEffect(() => {
    const tabs = bar.current;
    if (!tabs) return undefined;
    const watch = new ResizeObserver(() => setTop(tabs.offsetHeight));
    watch.observe(tabs);
    return () => watch.disconnect();
  }, []);

  // By name, because the roster itself moves whoever changed last to the front.
  const players = useMemo(() => rows.slice().sort((a, b) => describeCharacter(a).name.localeCompare(describeCharacter(b).name) || (a.id < b.id ? -1 : 1)), [rows]);
  const editor = useTracks(players, session.id);
  const player = players.find((p) => p.id === chosen);
  const supported = player && describeCharacter(player).supported;
  const sections = (player ? PLAYER : GROUP).filter(([id]) => (id !== 'quick' || !split) && (supported || !['details', 'history'].includes(id) || !player));
  const view = sections.some(([id]) => id === section) ? section : split && player ? 'sheet' : sections[0][0];
  useEffect(() => { last = { session: session.id, chosen, section }; }, [session.id, chosen, section]);

  function go(id, next = section) {
    setChosen(id); setSection(next);
    // Start at the top of what was opened, without hiding the strip.
    const place = root.current.getBoundingClientRect().top + window.scrollY - top;
    if (window.scrollY > place) window.scrollTo(0, place);
  }
  const award = (p) => { setXp([p.id]); if (!split) go(null, 'quick'); };
  const rewardable = players.filter((p) => canReward(p, editions));
  const quick = (list) => list.map((p) => <QuickCard key={p.id} row={p} editor={editor(p.id)} chosen={split && p.id === chosen}
    onOpen={() => go(p.id, split || player ? (section === 'quick' ? 'sheet' : section) : 'sheet')} onXp={rewardable.includes(p) ? () => award(p) : null} />);
  const group = <>
    <GroupXp session={session} players={rewardable} open={xp} setOpen={setXp} onDone={refresh} />
    {loading && !rows.length && <p className="cc-note">Loading…</p>}
    {!loading && !rows.length && <p className="cc-note">No characters yet. Tap the copy symbol beside the invite code above, then send the code to your players so they can join from Mage Player.</p>}
    {quick(players)}
  </>;

  const colours = { '--accent': G.gold, '--ink': G.text, '--base': G.surface, '--card': G.card, '--line': G.border, '--dim': G.textDim, '--page': G.bg, '--bad': '#e0706a' };
  return <div ref={root} className="cc" style={colours}>
    <nav className="cc-strip" aria-label="Players" style={{ top }}>
      <button type="button" data-back={player ? '' : undefined} aria-pressed={!player} onClick={() => go(null, 'quick')}>Everyone<small>{players.length} {players.length === 1 ? 'player' : 'players'}</small></button>
      {players.map((p) => { const state = standing(p, editor(p.id)); return <button key={p.id} type="button" aria-pressed={p.id === chosen} onClick={() => go(p.id)}>
        {describeCharacter(p).name}<small className={state && state !== 'Unhurt' ? 'cc-hurt' : ''}>{state || 'View only'}</small></button>; })}
    </nav>
    <div className={split ? 'cc-split' : ''}>
      {split && <aside aria-label="Quick access">{group}</aside>}
      <main>
        <div className="cc-tabs" role="group" aria-label={player ? describeCharacter(player).name : 'Everyone'}>{sections.map(([id, name]) =>
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setSection(id)}>{name}</button>)}</div>
        {view === 'quick' && (player ? quick([player]) : group)}
        {view === 'sheet' && player && <div className="cc-sheet"><CharacterSheetView character={player} /></div>}
        {view === 'details' && player && <Details row={player} />}
        {view === 'history' && player && <History key={player.id} row={player} sessionId={session.id} />}
        {view === 'map' && (!player ? <RelationsPanel sessionId={session.id} rows={rows} onOpenChart={(p) => go(p.id, 'map')} />
          : supported ? <><h2>{chartName(player)}</h2><ChartEditor key={player.id} character={player} sessionId={session.id} /></>
          : <p className="cc-note">This sheet can only be looked at.</p>)}
        {view === 'notes' && <Notes key={player ? player.source_char_id || player.id : ''} userId={session.dm_id} sessionId={session.id}
          subject={player ? player.source_char_id || player.id : ''} label={player ? `Your notes on ${describeCharacter(player).name}` : 'Your notes on this chronicle'} />}
      </main>
    </div>
    <label className="cc-home"><input type="checkbox" checked={home} onChange={(e) => {
      setHome(e.target.checked);
      if (e.target.checked) localStorage.setItem(homeKey(session.dm_id), session.id); else localStorage.removeItem(homeKey(session.dm_id));
    }} />Open the app on this screen</label>
  </div>;
}
