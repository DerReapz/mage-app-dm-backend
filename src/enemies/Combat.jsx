import { useEffect, useRef, useState } from 'react';
import { describeCharacter } from '../lib/characterEdition.js';
import { cabalError } from '../lib/cabalEditor.js';
import { Popup, action, controls } from '../editions/Popup.jsx';
import { Health, Stepper, standing } from '../command/QuickCard.jsx';
import { applyChange, levelsOf, condition, limitOf, readTracks, tracksOf } from '../tracks/tracks.js';
import { atAGlance, copyEnemy, describeEnemy, enemyEditions, intoFight, newEnemy, usualEdition } from './enemies.js';
import { START, inOrder, step } from './fight.js';
import EnemySheet from './EnemySheet.jsx';
import './enemies.css';

const LOOK_FOR = 7; // with this many enemies in the library, there is a field to find one

function Initiative({ name, value, change }) {
  return <label className="en-initiative"><small>Initiative</small>
    <input type="number" inputMode="numeric" min={-99} max={999} aria-label={`Initiative of ${name}`} value={value ?? ''}
      onChange={(e) => change(e.target.value === '' ? null : Math.max(-99, Math.min(999, Math.round(e.target.valueAsNumber) || 0)))} /></label>;
}

function Fighter({ row, turn, put, open, remove }) {
  const { known, name, about } = describeEnemy(row);
  const { edition_id: edition, sheet, fight } = row;
  const tracks = known ? Object.entries(tracksOf(edition)) : [], values = known ? readTracks(edition, sheet) : {};
  const set = (key) => (value) => put({ id: row.id, sheet: applyChange(edition, sheet, { [key]: value }) });
  const mark = (change) => put({ id: row.id, fight: { ...fight, ...change } });
  const [opened, setOpened] = useState(false), more = opened && known && !fight.out;
  const glance = known ? atAGlance(sheet) : [];
  return <article className={'cc-card en-card' + (fight.out ? ' en-out' : '')} aria-current={turn ? 'true' : undefined} aria-label={name}>
    <div className="cc-line en-head">
      <button type="button" className="cc-who" onClick={open} disabled={!known} aria-label={`Open the sheet of ${name}`}>
        <span><strong>{name}</strong><small>{turn && <b>Acting now · </b>}{fight.out ? 'Defeated' : known ? condition(values.health, levelsOf(sheet, tracksOf(edition).health)) : 'This sheet cannot be shown.'} · {about}</small></span>
        <span className="cc-go" aria-hidden="true">›</span></button>
      <Initiative name={name} value={fight.initiative} change={(initiative) => mark({ initiative })} />
    </div>
    {!fight.out && tracks.filter(([, track]) => track.names).map(([key, track]) => <Health key={key} track={track} sheet={sheet} marks={values[key]} change={set(key)} />)}
    {more && <>
      {tracks.filter(([, track]) => !track.names).map(([key, track]) =>
        <Stepper key={key} label={track.label} value={values[key]} limit={limitOf(edition, sheet, key)} change={set(key)} />)}
      <dl>{glance.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <input className="en-note" aria-label={`Note about ${name}`} placeholder="Note, such as stunned or behind cover" maxLength={500} value={fight.note || ''} onChange={(e) => mark({ note: e.target.value })} />
    </>}
    {!more && fight.note && <p className="cc-note">{fight.note}</p>}
    <div className="cc-line">
      <button type="button" onClick={() => mark({ out: !fight.out })}>{fight.out ? 'Back into the fight' : 'Defeated'}</button>
      {!fight.out && known && <button type="button" aria-expanded={more} onClick={() => setOpened(!more)}>{more ? 'Less' : 'Pools and traits'}</button>}
      {(fight.out || more || !known) && <button type="button" onClick={remove}>Remove</button>}
    </div>
  </article>;
}

function Library({ library, fighters, players, session, put, open }) {
  const [edition, setEdition] = useState(null);
  const [find, setFind] = useState('');
  const [said, setSaid] = useState('');
  const [gone, setGone] = useState(null);
  const chosen = edition ?? usualEdition(players);
  const say = (text, removed = null) => { setSaid(text); setGone(removed); };
  const shown = library.map((row) => ({ row, ...describeEnemy(row) })).filter((e) => (e.name + ' ' + e.about).toLowerCase().includes(find.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || (a.row.id < b.row.id ? -1 : 1));
  return <>
    <form className="cc-card en-new" onSubmit={(e) => { e.preventDefault(); const row = newEnemy(chosen); say(''); put(row); open(row.id); }}>
      <label>Character sheet<select value={chosen} onChange={(e) => setEdition(e.target.value)}>
        {enemyEditions.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></label>
      <button className="cc-main">New enemy</button>
    </form>
    {library.length >= LOOK_FOR && <input type="search" className="en-note" aria-label="Find an enemy" placeholder="Find an enemy" value={find} onChange={(e) => setFind(e.target.value)} />}
    <div role="status">{said && <p className="cc-note en-said">{said}{gone && <button type="button" onClick={() => { put({ ...gone, removed: false }); say(''); }}>Undo</button>}</p>}</div>
    {!library.length && <p className="cc-note">Your library is empty. Make an enemy once, then add it to as many fights as you like, in every chronicle you run.</p>}
    {library.length > 0 && !shown.length && <p className="cc-note">No enemy matches.</p>}
    {shown.map(({ row, known, name, about }) => <article key={row.id} className="cc-card en-card" aria-label={name}>
      <button type="button" className="cc-who" disabled={!known} onClick={() => open(row.id)} aria-label={`Edit ${name}`}>
        <span><strong>{name}</strong><small>{known ? about : 'This sheet cannot be shown.'}</small></span><span className="cc-go" aria-hidden="true">›</span></button>
      <div className="cc-line">
        <button type="button" className="cc-main" disabled={!known} onClick={() => { const next = intoFight(row, session.id, fighters); put(next); say(`${describeEnemy(next).name} is in the fight.`); }}>Add to fight</button>
        <button type="button" disabled={!known} onClick={() => { const next = copyEnemy(row, library); put(next); say(`Copied as ${describeEnemy(next).name}.`); }}>Copy</button>
        <button type="button" onClick={() => { put({ id: row.id, removed: true }); say(`${name} was deleted.`, row); }}>Delete</button>
      </div>
    </article>)}
  </>;
}

// The Combat section of the command centre: the fight of this chronicle, and the DM's enemies.
export default function Combat({ session, players, records, editor, openPlayer, under }) {
  const { enemies, combats } = records;
  const all = enemies.all(), library = all.filter((e) => !e.session_id), fighters = all.filter((e) => e.session_id === session.id);
  const [view, setView] = useState(() => (fighters.length ? 'fight' : 'library'));
  const [sheet, setSheet] = useState(null);
  const [ending, setEnding] = useState(false);
  const [removed, setRemoved] = useState(null);
  const combat = combats.get(session.id) ?? { id: session.id, ...START, initiative: {}, removed: false };
  const everyone = inOrder([
    ...fighters.map((row) => ({ id: row.id, name: describeEnemy(row).name, initiative: row.fight.initiative ?? null, out: !!row.fight.out, row })),
    ...players.map((player) => ({ id: player.id, name: describeCharacter(player).name, initiative: combat.initiative[player.id] ?? null, out: false, player })),
  ]);
  const acting = everyone.find((e) => e.id === combat.turn && !e.out);
  const move = (way) => { moved.current = true; combats.put({ ...combat, ...step(everyone, combat, way) }); };
  const put = (row) => enemies.put(row);

  function remove(row) {
    if (combat.turn === row.id) move(1);
    put({ id: row.id, removed: true });
    setRemoved(row);
  }
  function end(clear) {
    for (const row of fighters) put(clear ? { id: row.id, removed: true } : { id: row.id, fight: { ...row.fight, initiative: null } });
    combats.put({ ...combat, ...START, initiative: {} });
    setEnding(false); setRemoved(null);
    if (clear) setView('library');
  }

  // Next turn brings whoever acts into view, unless they are.
  const root = useRef(null), moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    root.current.querySelector('.en-card[aria-current]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [combat.turn, combat.round]);

  const states = [enemies.state(), combats.state()], is = (what) => states.some((s) => s[what]);
  const problem = states.find((s) => s.error)?.error;
  const note = is('full') ? 'This device has no room left, so changes are lost if you close the app without a connection.'
    : is('missing') ? 'Enemies need database update 036. Until then they stay on this device.'
    : problem ? cabalError(problem, '') + ' Your changes are kept on this device and sent later.' : is('waiting') ? 'Saving…' : 'Saved. Only you can see enemies and this fight.';
  const opened = sheet && enemies.get(sheet);
  return <section ref={root} className="en" aria-label="Combat">
    <div className="cc-tabs" role="group" aria-label="Combat">
      {[['fight', 'Fight', fighters.length], ['library', 'Enemy library', library.length]].map(([id, label, count]) =>
        <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{label}{count > 0 && ` · ${count}`}</button>)}
    </div>
    {view === 'library' ? <Library {...{ library, fighters, players, session, put }} open={setSheet} /> : <>
      {!fighters.length ? <p className="cc-note">Nobody to fight yet. Choose “Add to fight” in the enemy library, as often as you need the same enemy.</p>
      : <div className="cc-card en-turns" style={{ top: under }}>
        <div className="cc-line"><strong>Round {combat.round}</strong><span role="status">{acting ? `${acting.name} acts` : 'Not started'}</span></div>
        <div className="cc-line">
          <button type="button" disabled={!acting} onClick={() => move(-1)}>Previous</button>
          <button type="button" className="cc-main" onClick={() => move(1)}>{acting || combat.turn ? 'Next turn' : 'Start'}</button>
          <button type="button" onClick={() => setEnding(true)}>End</button>
        </div>
      </div>}
      {fighters.length > 0 && !combat.turn && <p className="cc-note">The highest initiative acts first. Anyone without one is left out, unless nobody has one.</p>}
      {removed && <p role="status" className="cc-note en-said">{describeEnemy(removed).name} was removed.
        <button type="button" onClick={() => { put({ ...removed, removed: false }); setRemoved(null); }}>Undo</button></p>}
      {fighters.length > 0 && everyone.map(({ id, name, row, player, initiative }) => row
        ? <Fighter key={id} row={row} turn={acting?.id === id} put={put} open={() => setSheet(id)} remove={() => remove(row)} />
        : <article key={id} className="cc-card en-card en-player" aria-current={acting?.id === id ? 'true' : undefined} aria-label={name}>
          <div className="cc-line en-head">
            <button type="button" className="cc-who" onClick={() => openPlayer(player)} aria-label={`Open ${name}`}>
              <span><strong>{name}</strong><small>{acting?.id === id && <b>Acting now · </b>}{['Player', standing(player, editor(id))].filter(Boolean).join(' · ')}</small></span><span className="cc-go" aria-hidden="true">›</span></button>
            <Initiative name={name} value={initiative} change={(n) => {
              const { [id]: _, ...others } = combat.initiative;
              combats.put({ ...combat, initiative: n === null ? others : { ...others, [id]: n } });
            }} />
          </div>
        </article>)}
    </>}
    <p role="status" className="cc-note">{note}</p>
    {ending && <Popup title="End this fight?" close={() => setEnding(false)}>
      <p>The rounds and everyone’s initiative start over. Your enemy library stays as it is.</p>
      <div style={controls}>
        <button type="button" style={action} onClick={() => end(true)}>Remove the enemies</button>
        <button type="button" style={action} onClick={() => end(false)}>Keep them as they are</button>
        <button type="button" style={action} onClick={() => setEnding(false)}>Cancel</button>
      </div>
    </Popup>}
    {opened && !opened.removed && <EnemySheet key={sheet} enemy={opened} enemies={enemies} onBack={() => setSheet(null)}
      place={opened.session_id ? 'In this fight' : 'Library'} />}
  </section>;
}
