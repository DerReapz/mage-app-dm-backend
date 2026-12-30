import { characterSummary, describeCharacter } from '../lib/characterEdition.js';
import { cabalError } from '../lib/cabalEditor.js';
import { xpBalance } from '../lib/quickXp.js';
import { condition, hurt, levelsOf, limitOf, mend, readTracks, tracksOf } from '../tracks/tracks.js';

const MARKS = ['', '/', '×', '✱'];

export function Stepper({ label, value, limit, disabled, change }) {
  return <div className="cc-step" role="group" aria-label={label}>
    <span className="cc-step-name">{label}</span>
    <button type="button" aria-label={`Less ${label}`} disabled={disabled || value <= 0} onClick={() => change(value - 1)}>−</button>
    <output>{value}<small>/{limit}</small></output>
    <button type="button" aria-label={`More ${label}`} disabled={disabled || value >= limit} onClick={() => change(value + 1)}>+</button>
  </div>;
}

export function Health({ track, sheet, marks, disabled, change }) {
  const levels = levelsOf(sheet, track);
  const less = mend(marks, levels), more = hurt(marks, levels);
  return <div className="cc-health" role="group" aria-label={track.label}>
    <div className="cc-line"><span className="cc-step-name">{track.label}</span>
      <strong className={levels.some(([i]) => marks[i]) ? 'cc-hurt' : ''}>{condition(marks, levels)}</strong></div>
    <div className="cc-levels">{levels.map(([i, name]) => <button key={i} type="button" className={marks[i] ? 'cc-marked' : ''} disabled={disabled}
      aria-label={`${name}, ${track.marks[marks[i]]}`} title={`${name} · ${track.marks[marks[i]]}`}
      onClick={() => change(marks.map((v, n) => (n === i ? (v + 1) % track.marks.length : v)))}>{MARKS[marks[i]]}</button>)}</div>
    <div className="cc-line">
      <button type="button" disabled={disabled || !less} onClick={() => change(less)}>Heal 1</button>
      <button type="button" disabled={disabled || !more} onClick={() => change(more)}>Damage 1</button>
    </div>
  </div>;
}

// How a character stands in a few words, for the player strip.
export function standing(row, editor) {
  const track = tracksOf(row.edition_id).health;
  if (!track || !describeCharacter(row).supported) return '';
  const levels = levelsOf(row.sheet, track);
  return condition((editor?.chart() || readTracks(row.edition_id, row.sheet)).health, levels);
}

// What can be changed on a player's sheet from here, and why not if it can't.
export function quick(row, editor) {
  const { supported } = describeCharacter(row);
  const tracks = Object.entries(supported ? tracksOf(row.edition_id) : {});
  const values = editor?.chart() || (tracks.length ? readTracks(row.edition_id, row.sheet) : {});
  const state = editor?.state();
  const off = !state?.ready;
  const note = !supported ? 'This sheet can only be looked at.'
    : !tracks.length ? 'Health of the older Mage profile can only be changed by the player.'
    : !row.source_char_id ? 'Shared by an old version of the player app. Ask the player to use Push Now in Settings.'
    : state?.error ? cabalError(state.error, 'Changing health here needs database update 032.')
    : off ? 'Opening…' : state.pending ? 'Saving…'
    : state.waiting ? 'Saved. It goes onto the sheet when the player has Mage open.' : '';
  return { tracks, values, off, note, set: (key) => (value) => editor.change((now) => ({ ...now, [key]: value })) };
}

function Tracks({ edition, sheet, tracks, values, off, set }) {
  return tracks.map(([key, track]) => track.names
    ? <Health key={key} track={track} sheet={sheet} marks={values[key]} disabled={off} change={set(key)} />
    : <Stepper key={key} label={track.label} value={values[key]} limit={limitOf(edition, sheet, key)} disabled={off} change={set(key)} />);
}

export default function QuickCard({ row, editor, chosen, onOpen, onXp }) {
  const { name, supported, label } = describeCharacter(row);
  const { note, ...tracks } = quick(row, editor);
  const { group, rating } = supported ? characterSummary(row) : {};
  return <article className="cc-card" aria-current={chosen ? 'true' : undefined}>
    <button type="button" className="cc-who" onClick={onOpen} aria-label={`Open ${name}`}>
      <span><strong>{name}</strong><small>{[row.profiles?.handle, group || label].filter(Boolean).join(' · ')}</small></span>
      <span className="cc-go" aria-hidden="true">›</span>
    </button>
    <Tracks edition={row.edition_id} sheet={row.sheet} {...tracks} />
    {supported && <div className="cc-line cc-foot"><span>{rating} · {xpBalance(row.sheet)} XP to spend</span>
      {onXp && <button type="button" onClick={onXp}>Award XP</button>}</div>}
    {note && <p role="status" className="cc-note">{note}</p>}
  </article>;
}
