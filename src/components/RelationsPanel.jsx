import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { chartOf, readAll } from '../lib/cabalEditor.js';
import { describeCharacter } from '../lib/characterEdition.js';
import { usePeopleNotes } from '../lib/peopleNotes.js';
import { lootMissing } from '../lib/loot.js';
import { applyPatch, chartColours } from '../cabal/cabal.js';
import { gather, joinCharts, partsOf } from '../cabal/massChart.js';
import MassChart from '../cabal/MassChart.jsx';

const key = (id, item) => id + '/' + item;

// Every player's Cabal chart joined into one map. Players see only what is chosen here:
// the relationship_map function in migration 022 leaves out the rest.
export default function RelationsPanel({ sessionId, rows, onOpenChart }) {
  const G = useTheme();
  const [choices, setChoices] = useState(null); // rows of map_shown
  const [edits, setEdits] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, reload] = useState(0);
  const people = usePeopleNotes(sessionId);
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (document.hidden) return;
      const [shown, waiting] = await Promise.all([
        readAll(() => supabase.from('map_shown').select('character_id,source_id,item').eq('session_id', sessionId)
          .order('character_id').order('source_id').order('item')),
        readAll(() => supabase.from('cabal_edits').select('id,character_id,source_id,patch').eq('session_id', sessionId).order('id')),
      ]);
      if (!active) return;
      const failed = shown.error || waiting.error;
      setError(!failed ? '' : lootMissing(failed) ? 'Choosing what players see needs database update 022.' : 'Could not refresh. Trying again.');
      if (failed) return;
      setChoices(shown.data.filter(s => !s.item.startsWith('!'))); // those are about biographies and logs
      setEdits(waiting.data);
    };
    void load();
    const timer = setInterval(load, 15000);
    document.addEventListener('visibilitychange', load);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [sessionId, rows, tick]);

  const characters = useMemo(() => rows.map(r => ({ id: r.id, source: r.source_char_id || '', name: describeCharacter(r).name,
    chart: edits.filter(e => e.character_id === r.id && e.source_id === r.source_char_id)
      .reduce((chart, e) => applyPatch(chart, e.patch), chartOf(r.sheet)) })), [rows, edits]);
  const map = useMemo(() => {
    const source = new Map(characters.map(c => [c.id, c.source]));
    return joinCharts(gather(characters, new Set((choices || []).filter(s => source.get(s.character_id) === s.source_id)
      .map(s => key(s.character_id, s.item)))));
  }, [characters, choices]);

  // parts: [character, item] pairs. The screen follows what the server confirms.
  async function set(parts, on) {
    setBusy(true);
    const source = new Map(characters.map(c => [c.id, c.source]));
    let failed;
    if (on) {
      const unique = new Map(parts.map(([id, item]) => [key(id, item), { session_id: sessionId, character_id: id, source_id: source.get(id), item }]));
      ({ error: failed } = await supabase.from('map_shown')
        .upsert([...unique.values()], { onConflict: 'character_id,source_id,item', ignoreDuplicates: true }));
    } else for (const id of new Set(parts.map(p => p[0]))) {
      const result = await supabase.from('map_shown').delete().eq('character_id', id).eq('source_id', source.get(id))
        .in('item', parts.filter(p => p[0] === id).map(p => p[1]));
      failed ||= result.error;
    }
    if (failed) window.alert('That choice was not saved. ' + failed.message);
    reload(n => n + 1);
    setBusy(false);
  }
  async function hideAll() {
    if (!window.confirm('Hide the whole map from players?')) return;
    setBusy(true);
    const { error: failed } = await supabase.from('map_shown').delete().eq('session_id', sessionId).not('item', 'like', '!%');
    if (failed) window.alert('Not hidden. ' + failed.message);
    reload(n => n + 1);
    setBusy(false);
  }
  const choose = !!choices;
  const seen = map.nodes.filter(n => n.shown).length;
  const check = (id, label, on, change) => <label key={id} className="iv-choice">
    <input type="checkbox" checked={on} disabled={busy} onChange={e => change(e.target.checked)} />{label}</label>;
  return <div className="history-iv" style={{ ...chartColours(G), fontFamily: 'EB Garamond,serif', fontSize: 16 }}>
    <h2>Relationship map</h2>
    {error && <p role="alert">{error}</p>}
    {!rows.length ? <p>The map grows from your players’ Cabal charts. No characters have joined yet.</p> : <>
      <p>Everyone’s Cabal charts, joined where they name the same person. {choose &&
        (seen ? 'Players see ' + seen + ' of ' + map.nodes.length + ' people. ' : 'Players see nothing yet. ')}
        {choose && 'Dashed means hidden. Tap someone to choose.'}</p>
      {choose && <div className="iv-row">
        <button disabled={busy} onClick={() => {
          if (window.confirm('Show everyone and every connection on the map to players? People added later stay hidden until you show them.'))
            void set([...map.nodes, ...map.edges].flatMap(c => partsOf(c, map)), true);
        }}>Show all to players</button>
        <button disabled={busy || !choices.length} onClick={hideAll}>Hide all</button>
      </div>}
      <MassChart map={map} keep={'mage_web_' + sessionId} choose={choose} people={people} details={(person, ties, other) => <>
        {choose && check(person.id, 'Players see ' + person.name, person.shown, on => set(partsOf(person, map), on))}
        {ties.length > 0 && <p>{choose ? 'Connections players see. Showing one also shows both people.' : 'Connections'}</p>}
        {ties.map(e => {
          // A line without a label runs from a character to someone on their chart.
          const text = e.label ? e.label + ' · ' + other(e).name
            : e.parts[0].from === person.parts[0].id ? other(e).name + ' is on their Cabal chart' : 'On ' + other(e).name + '’s Cabal chart';
          return choose ? check(e.id, text, e.shown, on => set(on ? partsOf(e, map) : e.parts.map(p => [p.owner, p.item]), on)) : <p key={e.id}>{text}</p>;
        })}
        <div className="iv-row" style={{ justifyContent: 'flex-start' }}>
          {[...new Set(person.parts.map(p => p.owner))].map(id => <button key={id} onClick={() => onOpenChart(rows.find(r => r.id === id))}>
            Open {characters.find(c => c.id === id).name}’s chart</button>)}
        </div>
      </>} />
    </>}
  </div>;
}
