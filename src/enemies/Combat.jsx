import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { describeCharacter } from '../lib/characterEdition.js';
import { cabalError } from '../lib/cabalEditor.js';
import { Popup, action, controls } from '../editions/Popup.jsx';
import { quick } from '../command/QuickCard.jsx';
import { Custom, Rolls, Stats, Timeline, Vitals, Weapons } from '../combat/Parts.jsx';
import { fighter, formsOf } from '../combat/pools.js';
import { applyChange, condition, levelsOf, readTracks, tracksOf } from '../tracks/tracks.js';
import { atAGlance, copyEnemy, describeEnemy, enemyEditions, intoFight, newEnemy, usualEdition } from './enemies.js';
import { START, groups, shown, step } from './fight.js';
import EnemySheet from './EnemySheet.jsx';
import './enemies.css';

const LOOK_FOR = 7; // with this many enemies in the library, there is a field to find one

// While it is typed the number stays in the field, so that the row doesn't move at the first digit.
// Before the fight nothing moves, and it is kept at once.
function Initiative({ name, value, change, still }) {
  const [typed, setTyped] = useState(null);
  const keep = (text) => change(text === '' ? null : Math.max(-99, Math.min(999, Math.round(Number(text)) || 0)));
  return <input type="number" inputMode="numeric" enterKeyHint="next" min={-99} max={999} className="en-initiative" aria-label={`Initiative of ${name}`} placeholder="–"
    value={typed ?? value ?? ''}
    onChange={(e) => { setTyped(e.target.value); if (still) keep(e.target.value); }}
    onBlur={() => { if (typed !== null && !still) keep(typed); setTyped(null); }}
    onKeyDown={(e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const fields = [...e.currentTarget.closest('.en').querySelectorAll('.en-initiative')];
      const next = fields[fields.indexOf(e.currentTarget) + 1];
      if (next) { next.focus(); next.select(); } else e.currentTarget.blur();
    }} />;
}

// Everything about whoever is chosen in the turn order, and what the DM can do with them. `known` is
// false for a sheet that this app can't change.
function Card({ name, about, edition, sheet, values, off, change, form, setForm, known, note, children, actions }) {
  const who = known && fighter(edition, sheet, { form }), forms = formsOf(edition);
  return <article className="cc-card ft-card" aria-label={name}>
    <div className="ft-row ft-head"><div><h3>{name}</h3><small>{about}</small></div>{children}</div>
    {!known ? <p>{note || 'This sheet cannot be shown.'}</p> : <div className="ft-halves">
      <div>
        <Vitals {...{ edition, sheet, values, off, change }} />
        {note}
      </div>
      <div>
        <h3>Actions</h3>
        {forms.length > 0 && <label className="ft-row ft-form">Form<select value={form || forms[0]} onChange={(e) => setForm(e.target.value)}>{forms.map((f) => <option key={f}>{f}</option>)}</select></label>}
        {who.penalty > 0 && <p className="ft-bad">Wounds take {who.penalty} {who.penalty === 1 ? 'die' : 'dice'}. It is counted already.</p>}
        <Weapons who={who} by={name} />
        {who.armour && <p>Armour: {who.armour}</p>}
        <Rolls who={who} by={name} />
        <details><summary>Custom action</summary><Custom who={who} by={name} /></details>
        <details><summary>Stats and other rolls</summary><Stats who={who} by={name} />
          <dl>{atAGlance(sheet).filter(([label]) => !['Attributes', 'Abilities', 'Weapons', 'Armour', 'Arete'].includes(label)).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></details>
      </div>
    </div>}
    <div className="ft-row ft-buttons">{actions}</div>
  </article>;
}

const matches = (library, find) => library.map((row) => ({ row, ...describeEnemy(row) })).filter((e) => (e.name + ' ' + e.about).toLowerCase().includes(find.trim().toLowerCase()))
  .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || (a.row.id < b.row.id ? -1 : 1));

function Find({ library, find, setFind }) {
  return library.length >= LOOK_FOR && <input type="search" className="en-note" aria-label="Find an enemy" placeholder="Find an enemy" value={find} onChange={(e) => setFind(e.target.value)} />;
}

// What just happened, with a way back.
const Said = ({ said }) => <div role="status">{said && <p className="cc-note en-said">{said.text}{said.undo && <button type="button" onClick={said.undo}>Undo</button>}</p>}</div>;

// Brings enemies from the library into the fight without leaving it.
function AddEnemies({ library, add, close, toLibrary }) {
  const [find, setFind] = useState('');
  const shown = matches(library, find);
  return <div className="cc-card en-add" role="group" aria-label="Add enemies">
    <div className="cc-line"><h3>Add enemies</h3>{close && <button type="button" onClick={close}>Done</button>}</div>
    <Find {...{ library, find, setFind }} />
    {!library.length && <p className="cc-note">Your library is empty. Make an enemy there once, and add it to as many fights as you like.</p>}
    {library.length > 0 && !shown.length && <p className="cc-note">No enemy matches.</p>}
    <ul>{shown.map(({ row, known, name, about }) => <li key={row.id}><span><strong>{name}</strong><small>{known ? about : 'This sheet cannot be shown.'}</small></span>
      <button type="button" disabled={!known} aria-label={`Add ${name}`} onClick={() => add(row)}>Add</button></li>)}</ul>
    <button type="button" className="en-wide" onClick={toLibrary}>{library.length ? 'Make or edit enemies' : 'Make an enemy'}</button>
  </div>;
}

function Library({ library, players, put, open, add, said, say }) {
  const [edition, setEdition] = useState(null);
  const [find, setFind] = useState('');
  const chosen = edition ?? usualEdition(players);
  const shown = matches(library, find);
  return <>
    <form className="cc-card en-new" onSubmit={(e) => { e.preventDefault(); const row = newEnemy(chosen); say(null); put(row); open(row.id); }}>
      <label>Character sheet<select value={chosen} onChange={(e) => setEdition(e.target.value)}>
        {enemyEditions.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></label>
      <button className="cc-main">New enemy</button>
    </form>
    <Find {...{ library, find, setFind }} />
    <Said said={said} />
    {!library.length && <p className="cc-note">Your library is empty. Make an enemy once, then add it to as many fights as you like, in every chronicle you run.</p>}
    {library.length > 0 && !shown.length && <p className="cc-note">No enemy matches.</p>}
    {shown.map(({ row, known, name, about }) => <article key={row.id} className="cc-card en-card" aria-label={name}>
      <button type="button" className="cc-who" disabled={!known} onClick={() => open(row.id)} aria-label={`Edit ${name}`}>
        <span><strong>{name}</strong><small>{known ? about : 'This sheet cannot be shown.'}</small></span><span className="cc-go" aria-hidden="true">›</span></button>
      <div className="cc-line">
        <button type="button" className="cc-main" disabled={!known} onClick={() => add(row)}>Add to fight</button>
        <button type="button" disabled={!known} onClick={() => { const next = copyEnemy(row, library); put(next); say({ text: `Copied as ${describeEnemy(next).name}.` }); }}>Copy</button>
        <button type="button" onClick={() => { put({ id: row.id, removed: true }); say({ text: `${name} was deleted.`, undo: () => { put({ ...row, removed: false }); say(null); } }); }}>Delete</button>
      </div>
    </article>)}
  </>;
}

// The database returns the keys of an object in its own order.
const ordered = (line) => line.map(({ id, name, player }) => [id, name, player ?? null]);

// The Combat section of the command centre: the fight of this chronicle, and the DM's enemies.
export default function Combat({ session, players, records, editor, openPlayer, under }) {
  const { enemies, combats, turns: order } = records;
  const all = enemies.all(), library = all.filter((e) => !e.session_id), fighters = all.filter((e) => e.session_id === session.id);
  // The enemies of another device arrive a moment later, so this is open until the DM chooses.
  const [tab, setView] = useState(null), view = tab ?? (fighters.length || library.length ? 'fight' : 'library');
  const [sheet, setSheet] = useState(null);
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState(false);
  const [said, say] = useState(null);
  const [picked, pick] = useState(null); // whose card is open, or null for whoever acts
  const [ofPlayer, setOfPlayer] = useState({}); // the form each player's werewolf is in
  const combat = combats.get(session.id) ?? { id: session.id, ...START, initiative: {}, removed: false };
  const put = (row) => enemies.put(row);
  const everyone = [
    ...players.map((player) => ({ id: player.id, name: describeCharacter(player).name, initiative: combat.initiative[player.id] ?? null, out: false, player })),
    ...fighters.map((row) => ({ id: row.id, name: describeEnemy(row).name, initiative: row.fight.initiative ?? null, out: !!row.fight.out, row })),
  ];
  const started = fighters.length > 0 && !!combat.turn;
  const current = everyone.find((e) => e.id === combat.turn && !e.out);
  const after = step(everyone, combat), next = everyone.find((e) => e.id === after.turn);
  const { turns, waiting, out } = groups(everyone, started);
  const open = everyone.find((e) => e.id === picked) ?? current ?? turns[0];

  // The players' apps show the same order. It is only written once this device knows the newest fight.
  const seen = JSON.stringify(shown(everyone, started ? combat : START)), known = [enemies, combats, order].every((r) => r.state().synced);
  useEffect(() => {
    if (!known) return;
    const old = order.get(session.id), now = JSON.parse(seen);
    if (old ? JSON.stringify([old.round, old.turn, ordered(old.line)]) !== JSON.stringify([now.round, now.turn, ordered(now.line)]) : now.turn) order.put({ id: session.id, ...now });
  }, [seen, known]);

  // Below the turn order, the card starts at its top for everyone. A running fight
  // also opens there, past the tabs.
  const start = useRef(null);
  function toTop() {
    const at = start.current?.getBoundingClientRect().top;
    if (Math.abs(at - under) > 1) window.scrollBy(0, at - under);
  }
  const running = started && view === 'fight';
  useLayoutEffect(() => { if (running && under) toTop(); }, [running, under > 0, combat.turn, open?.id]);

  const move = (way) => { pick(null); say(null); combats.put({ ...combat, ...step(everyone, combat, way) }); };
  function add(row) {
    const one = intoFight(row, session.id, fighters);
    put(one);
    say({ text: `${describeEnemy(one).name} is in the fight.`, undo: () => { put({ id: one.id, removed: true }); say(null); } });
  }
  function remove(row) {
    if (combat.turn === row.id) move(1);
    pick(null);
    put({ id: row.id, removed: true });
    say({ text: `${describeEnemy(row).name} was removed.`, undo: () => { put({ ...row, removed: false }); say(null); } });
  }
  function end(clear) {
    for (const row of fighters) put(clear ? { id: row.id, removed: true } : { id: row.id, fight: { ...row.fight, initiative: null } });
    combats.put({ ...combat, ...START, initiative: {} });
    setEnding(false); pick(null); say(null);
  }
  function look(id) { setView(id); setAdding(false); say(null); }
  const setInitiative = ({ id, row }) => (n) => {
    if (row) return put({ id, fight: { ...row.fight, initiative: n } });
    const { [id]: _, ...others } = combat.initiative;
    return combats.put({ ...combat, initiative: n === null ? others : { ...others, [id]: n } });
  };
  // How someone stands, as [words, whether they are hurt].
  function stands({ id, row, player }) {
    const { edition_id: edition } = row ?? player, track = tracksOf(edition).health;
    if (!track || (row && !describeEnemy(row).known) || (player && !describeCharacter(player).supported)) return ['', false];
    const marks = row ? row.sheet.health : quick(player, editor(id)).values.health, levels = levelsOf((row ?? player).sheet, track);
    return [condition(marks, levels), levels.some(([i]) => marks[i])];
  }
  const mark = (one) => { const [state, hurt] = stands(one); return { id: one.id, name: one.name, kind: one.row ? 'enemy' : 'player', number: one.initiative ?? '–', state: one.out ? 'Defeated' : state, hurt: hurt && !one.out, out: one.out, idle: one.initiative === null }; };

  function card({ id, name, initiative, row, player, out: gone }) {
    const late = <label className="ft-late"><small>Initiative</small><Initiative name={name} value={initiative} change={setInitiative({ id, row })} /></label>;
    if (player) {
      const { tracks, values, off, note, set } = quick(player, editor(id)), able = tracks.length > 0;
      return <Card key={id} name={name} about={['Player', player.profiles?.handle].filter(Boolean).join(' · ')} edition={player.edition_id} known={able}
        sheet={able ? { ...player.sheet, health: values.health } : player.sheet} values={values} off={off} change={(key, value) => set(key)(value)}
        form={ofPlayer[id]} setForm={(form) => setOfPlayer({ ...ofPlayer, [id]: form })} note={note && <p role="status">{note}</p>}
        actions={<button type="button" onClick={() => openPlayer(player)}>Open sheet</button>}>{late}</Card>;
    }
    const { known: able, about } = describeEnemy(row), { edition_id: edition, sheet, fight } = row;
    const change = (more) => put({ id, fight: { ...fight, ...more } });
    return <Card key={id} name={name} about={about} edition={edition} sheet={sheet} known={able} values={able ? readTracks(edition, sheet) : {}}
      change={(key, value) => put({ id, sheet: applyChange(edition, sheet, { [key]: value }) })} form={fight.form} setForm={(form) => change({ form })}
      note={able && <input className="en-note" aria-label={`Note about ${name}`} placeholder="Note, such as stunned or behind cover" maxLength={500} value={fight.note || ''} onChange={(e) => change({ note: e.target.value })} />}
      actions={<>
        <button type="button" disabled={!able} onClick={() => setSheet(id)}>Open sheet</button>
        {gone ? <button type="button" onClick={() => change({ out: false })}>Bring back</button>
          : <button type="button" onClick={() => { change({ out: true }); pick(null); say({ text: `${name} is defeated.`, undo: () => { put({ id, fight }); say(null); } }); }}>Defeated</button>}
        <button type="button" onClick={() => remove(row)}>Remove</button>
      </>}>{late}</Card>;
  }

  const states = [enemies.state(), combats.state()], is = (what) => states.some((s) => s[what]);
  const problem = states.find((s) => s.error)?.error;
  const note = is('full') ? 'This device has no room left, so changes are lost if you close the app without a connection.'
    : is('missing') ? 'Enemies need database update 036. Until then they stay on this device.'
    : problem ? cabalError(problem, '') + ' Your changes are kept on this device and sent later.' : is('waiting') ? 'Saving…'
    : order.state().missing ? 'Saved. Players see the turn order after database update 037.'
    : 'Saved. Players see the names in turn order. Only you see health and stats of enemies.';
  const opened = sheet && enemies.get(sheet);
  return <section className="en ft" aria-label="Combat" style={{ '--under': `${under}px` }}>
    <div className="cc-tabs" role="group" aria-label="Combat">
      {[['fight', 'Fight', fighters.length], ['library', 'Enemy library', library.length]].map(([id, label, count]) =>
        <button key={id} type="button" aria-pressed={view === id} onClick={() => look(id)}>{label}{count > 0 && ` · ${count}`}</button>)}
    </div>
    {view === 'library' ? <Library {...{ library, players, said, say }} put={(row) => { setView('library'); put(row); }} add={(row) => { setView('library'); add(row); }} open={setSheet} />
    : !fighters.length ? <><Said said={said} /><AddEnemies {...{ library, add }} toLibrary={() => look('library')} /></> : <>
      <div ref={start} />
      <div className="en-turns" data-running={started ? '' : undefined} role="group" aria-label="Turns">
        <div className="ft-row"><p role="status">{current ? <><strong>{current.name}</strong>
          <small>Round {combat.round}{next && next.id !== current.id && `. Next: ${next.name}`}</small></>
          : started ? <><strong>{next ? `Next: ${next.name}` : 'Nobody is left'}</strong><small>Round {combat.round}</small></>
          : <><strong>Set initiative</strong><small>The highest acts first</small></>}</p>
        {started && <button type="button" className="en-back" aria-label="Previous turn" onClick={() => move(-1)}>‹</button>}
        <button type="button" className="ft-main" disabled={started && !next} onClick={() => move(1)}>{started ? 'Next turn' : 'Start'}</button></div>
        {started && <Timeline line={[...turns, ...waiting, ...out].map(mark)} turn={current?.id} picked={open?.id} pick={pick} />}
      </div>
      <Said said={said} />
      {started ? <>
        {waiting.length > 0 && <p>{waiting.map((e) => e.name).join(', ')} {waiting.length === 1 ? 'gets' : 'get'} no turn without an initiative. Tap the name above to enter one.</p>}
        {open && card(open)}
      </> : <ul className="cc-card en-list">{turns.map((one) => { const [state, hurt] = stands(one); return <li key={one.id}><span><strong>{one.name}</strong>
        <small>{one.player ? 'Player' : 'Enemy'}{state && ' · '}{state && <b className={hurt ? 'ft-bad' : ''}>{state}</b>}</small></span>
        {one.row && <button type="button" aria-label={`Remove ${one.name}`} onClick={() => remove(one.row)}>✕</button>}
        <Initiative still name={one.name} value={one.initiative} change={setInitiative(one)} /></li>; })}</ul>}
      {adding ? <AddEnemies {...{ library, add }} close={() => setAdding(false)} toLibrary={() => look('library')} />
        : <div className="ft-row ft-buttons"><button type="button" onClick={() => setAdding(true)}>Add enemies</button><button type="button" onClick={() => setEnding(true)}>End fight</button></div>}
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
