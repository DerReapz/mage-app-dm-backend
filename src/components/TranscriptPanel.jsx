import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { Toast } from './SharedUI.jsx';
import { RecButton, RecDialog, useRecording } from './RecordingBar.jsx';
import { exportTranscript } from '../lib/chronicleExport.js';
import { answerText, clock, day, groupLines, inRecording, keepLines, mergeLines, problemText, transcriptTitle } from '../lib/recordingView.js';
import {
  askAgain, assignLine, canRecord, currentView, deleteLine, deleteTranscript, editLine, endRecording, forgetVoice, joinRecording, listTranscripts,
  myVoice, readLines, renameTranscript, speakers, startRecording, transcriptError, watchLines,
} from '../lib/transcripts.js';

const COLOURS = ['#e0b341', '#5bb0e6', '#e0787d', '#6cc58b', '#b58be8', '#e8925a', '#5cc9c0', '#d98bc1'];

function EditLine({ line, isDM, sessionId, onClose, onSaved }) {
  const G = useTheme();
  const [text, setText] = useState(line.text);
  const [who, setWho] = useState(line.speaker || '');
  const [people, setPeople] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (isDM) speakers(sessionId).then(setPeople, (e) => setError(transcriptError(e)));
  }, [isDM, sessionId]);
  const run = (action) => async () => {
    setBusy(true); setError('');
    try { await action(); onSaved(); onClose(); } catch (e) { setError(transcriptError(e)); setBusy(false); }
  };
  const field = { width: '100%', boxSizing: 'border-box', background: G.surface, color: G.text, border: `1px solid ${G.gold}66`, borderRadius: 3, padding: 9, fontFamily: 'EB Garamond,serif', fontSize: 16 };
  const known = people.some((p) => p.id === line.speaker);
  return (
    <RecDialog title="Correct this line" onClose={() => !busy && onClose()}>
      {isDM && <label style={{ display: 'block', marginBottom: 12 }}>Who spoke
        <select value={who} disabled={busy || !people.length} onChange={(e) => setWho(e.target.value)} style={{ ...field, marginTop: 4 }}>
          <option value="">Unknown speaker</option>
          {line.speaker && !known && <option value={line.speaker}>{line.name}</option>}
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>}
      <label>What they said
        <textarea value={text} maxLength={4000} rows={4} disabled={busy} onChange={(e) => setText(e.target.value)} style={{ ...field, marginTop: 4, resize: 'vertical' }} />
      </label>
      {error && <p role="alert" style={{ color: G.red }}>{error}</p>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: 14 }}>
        <RecButton danger disabled={busy} onClick={run(() => deleteLine(line.id))}>Delete line</RecButton>
        <RecButton disabled={busy} onClick={onClose}>Cancel</RecButton>
        <RecButton solid disabled={busy || !text.trim()} onClick={run(async () => {
          if (text.trim() !== line.text) await editLine(line.id, text);
          if (isDM && who !== (line.speaker || '')) await assignLine(line.id, who || null);
        })}>Save</RecButton>
      </div>
    </RecDialog>
  );
}

// What one person said in one go. A long session has thousands of these, so each
// is drawn again only when it changes.
const Turn = memo(function Turn({ turn, colour, isDM, userId, onEdit }) {
  const G = useTheme();
  return (
    <div style={{ marginBottom: 10, borderLeft: `3px solid ${colour || G.border}`, paddingLeft: 10 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
        <strong style={{ fontFamily: 'Cinzel,serif', fontSize: 12, color: G.gold, overflowWrap: 'anywhere' }}>{turn.name}</strong>
        <time dateTime={turn.at} style={{ whiteSpace: 'nowrap', fontSize: 12, color: G.muted }}>{clock(turn.at)}</time>
      </div>
      <p style={{ margin: '2px 0 0', fontSize: 16, lineHeight: 1.55, overflowWrap: 'anywhere' }}>
        {turn.lines.map((l) => <Fragment key={l.id}>{isDM || (l.speaker && l.speaker === userId)
          ? <button type="button" title="Tap to correct" onClick={() => onEdit(l)} style={{
            display: 'inline', background: 'none', border: 'none', padding: 0, margin: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer',
          }}>{l.text}</button>
          : l.text}{' '}</Fragment>)}
      </p>
    </div>
  );
}, (a, b) => a.colour === b.colour && a.isDM === b.isDM && a.userId === b.userId
  && a.turn.lines.length === b.turn.lines.length && a.turn.lines.every((l, i) => l === b.turn.lines[i]));

// Everything that was recorded in one chronicle.
// Keep this file identical in the player and DM apps.
export default function TranscriptPanel({ sessionId, sessionName, isDM, userId }) {
  const G = useTheme();
  const recording = useRecording();
  const [list, setList] = useState(null);
  const [chosen, setChosen] = useState('');
  const [lines, setLines] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); // what the last tap ran into
  const [readError, setReadError] = useState(''); // apart, because reading happens again and again
  const [toast, setToast] = useState('');
  const [voice, setVoice] = useState(null); // when this account read the lines Mage knows them by
  const endRef = useRef(null);
  const live = recording.list.find((t) => t.session_id === sessionId);
  const view = currentView(recording);
  const here = live && inRecording(recording.phone, live.id);
  const asked = live?.asks && !isDM; // recordings by older apps do not ask everyone
  const offered = view.entry?.id === live?.id && ['unanswered', 'declined'].includes(view.kind); // by the bar

  const reload = () => listTranscripts(sessionId).then((all) => {
    setList(all); setReadError('');
    setChosen((id) => (all.some((t) => t.id === id) ? id : all[0]?.id || ''));
  }, (e) => setReadError(transcriptError(e)));
  useEffect(() => { setList(null); setChosen(''); setError(''); }, [sessionId]);
  useEffect(() => { if (here) setError(''); }, [here]);
  // A recording that starts, ends or runs into a problem changes this list.
  useEffect(() => { reload(); }, [sessionId, live?.id, live?.problem, recording.error]);
  useEffect(() => { if (live) setChosen(live.id); }, [live?.id]);

  useEffect(() => { myVoice().then(setVoice, () => {}); }, [userId, view.taught]);

  const refreshLines = useRef(() => {});
  useEffect(() => {
    setLines([]); setRenaming(false);
    if (!chosen) return undefined;
    let current = true, asked = 0, shown = 0;
    const changes = [];
    setLoading(true);
    refreshLines.current = () => {
      const turn = ++asked, since = changes.length;
      return readLines(chosen).then((all) => {
        if (!current || turn < shown) return; // a newer answer was faster
        shown = turn;
        // What changed while reading may be missing from the answer.
        setLines((old) => changes.slice(since).reduce(mergeLines, keepLines(old, all)));
        setLoading(false); setReadError('');
      }, (e) => { if (current && turn > shown) { setLoading(false); setReadError(transcriptError(e)); } });
    };
    refreshLines.current();
    const stop = watchLines(chosen, (change) => {
      if (!current) return;
      changes.push(change);
      setLines((old) => mergeLines(old, change));
    }, () => refreshLines.current());
    const again = () => { if (!document.hidden) refreshLines.current(); };
    document.addEventListener('visibilitychange', again);
    return () => { current = false; stop(); document.removeEventListener('visibilitychange', again); };
  }, [chosen]);

  const active = list?.find((t) => t.id === chosen);
  const groups = useMemo(() => groupLines(lines), [lines]);
  const colours = useMemo(() => {
    const ids = [...new Set(lines.map((l) => l.speaker).filter(Boolean))].sort();
    return new Map(ids.map((id, i) => [id, COLOURS[i % COLOURS.length]]));
  }, [lines]);
  // Follow the conversation, unless someone has scrolled back to read.
  const follow = useRef(true);
  useEffect(() => {
    if (chosen === live?.id && follow.current) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [lines, chosen, live?.id]);
  useEffect(() => {
    if (!endRef.current || !('IntersectionObserver' in window)) return undefined;
    const watcher = new IntersectionObserver(([e]) => { follow.current = e.isIntersecting; }, { rootMargin: '0px 0px 120px 0px' });
    watcher.observe(endRef.current);
    return () => watcher.disconnect();
  }, [chosen, !!active]);

  const run = (action) => async () => {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(transcriptError(e)); }
    setBusy(false);
  };
  const say = (message) => { setToast(message); setTimeout(() => setToast(''), 5000); };
  const chip = (on) => ({
    flexShrink: 0, fontFamily: 'Cinzel,serif', fontSize: 11, minHeight: 36, padding: '6px 12px', borderRadius: 3, whiteSpace: 'nowrap', cursor: 'pointer',
    border: `1px solid ${on ? G.gold : G.border}`, background: on ? G.goldFaint : 'transparent', color: on ? G.gold : G.muted,
  });
  const problem = live && live.id === chosen ? problemText(live.problem) : problemText(active?.problem === 'limit' ? 'limit' : '');

  return (
    <div style={{ padding: '10px 12px 16px', color: G.text, fontFamily: 'EB Garamond,serif' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        {isDM && !live && canRecord() && !recording.missing && <RecButton solid disabled={busy} onClick={run(() => startRecording(sessionId))}>● Start recording</RecButton>}
        {live && !here && canRecord() && view.kind !== 'missed' && (!asked || live.answer === 'yes') && <RecButton solid disabled={busy} onClick={run(() => joinRecording(live.id))}>Join recording</RecButton>}
        {live && isDM && <RecButton danger disabled={busy} onClick={run(async () => { await endRecording(live.id); await reload(); })}>End recording</RecButton>}
        {live && <span style={{ color: G.textDim }}>{live.waiting ? 'Waiting for everyone' : `${live.people.filter((p) => p.state !== 'left').length} joined`}</span>}
        {!canRecord() && <span style={{ color: G.muted }}>Recording needs the Android app.</span>}
      </div>
      {asked && !here && !offered && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', margin: '0 0 10px' }}>
          <span>{live.answer ? `Your answer: ${answerText(live.answer)}` : 'Mage is waiting for your answer.'}</span>
          <RecButton compact solid={!live.answer} onClick={() => askAgain(live.id)}>{live.answer ? 'Change' : 'Answer'}</RecButton>
        </div>
      )}
      {isDM && !live && canRecord() && !list?.length && !recording.missing && (
        <p style={{ color: G.muted, margin: '0 0 10px' }}>
          Mage asks every player first, and writes nothing down until everyone has accepted. It cannot ask guests who do not use Mage, so tell them yourself.
          Everyone who talks needs an Android phone on the table, and music has to be quiet.
        </p>
      )}
      {(error || readError) && <p role="alert" style={{ color: G.red, margin: '0 0 10px' }}>{error || readError}</p>}

      {!!list?.length && (
        <div role="group" aria-label="Recordings" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 6 }}>
          {list.map((t) => (
            <button key={t.id} type="button" aria-pressed={t.id === chosen} onClick={() => { follow.current = true; setChosen(t.id); }} style={chip(t.id === chosen)}>
              {t.id === live?.id && <span aria-label={live.waiting ? 'Waiting for everyone' : 'Recording now'} style={{ color: live.waiting ? '#ffb000' : '#ff4040' }}>● </span>}{transcriptTitle(t)}
            </button>
          ))}
        </div>
      )}
      {list && !list.length && !error && !(isDM && canRecord()) && (
        <p style={{ color: G.muted, fontStyle: 'italic', textAlign: 'center', margin: '28px 0' }}>
          {isDM ? 'No recordings yet.' : 'No recordings yet. The Storyteller starts one, and Mage asks you first.'}
        </p>
      )}

      {active && <>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0 10px' }}>
          {renaming ? (
            <input autoFocus aria-label="Recording name" maxLength={120} defaultValue={active.title}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false); }}
              onBlur={(e) => { const name = e.target.value; setRenaming(false); if (name.trim() !== active.title) run(async () => { await renameTranscript(active.id, name); await reload(); })(); }}
              style={{ flex: '1 1 160px', minWidth: 0, minHeight: 40, boxSizing: 'border-box', background: G.surface, color: G.text, border: `1px solid ${G.gold}66`, borderRadius: 3, padding: '6px 9px', fontSize: 15 }} />
          ) : <span style={{ flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere', fontFamily: 'Cinzel,serif', fontSize: 14, color: G.gold }}>{transcriptTitle(active)}</span>}
          {isDM && !renaming && <RecButton disabled={busy} onClick={() => setRenaming(true)}>Rename</RecButton>}
          <RecButton disabled={busy || !lines.length} onClick={run(async () => {
            const all = groupLines(await readLines(active.id));
            say(await exportTranscript(sessionName, transcriptTitle(active), all.map((g) => ({ name: g.name, time: clock(g.at), text: g.lines.map((l) => l.text).join(' ') }))));
          })}>Export</RecButton>
          {isDM && active.id !== live?.id && <RecButton danger disabled={busy} onClick={() => {
            if (window.confirm(`Delete "${transcriptTitle(active)}" and all its lines for everyone? This cannot be undone.`))
              run(async () => { await deleteTranscript(active.id); await reload(); })();
          }}>Delete</RecButton>}
        </div>
        {problem && <p role="alert" style={{ color: G.textDim, border: `1px solid ${G.gold}66`, borderRadius: 3, padding: '8px 10px', margin: '0 0 10px' }}>{problem}</p>}
        {groups.map((g) => <Turn key={g.id} turn={g} colour={colours.get(g.speaker)} isDM={isDM} userId={userId} onEdit={setEditing} />)}
        {!lines.length && !error && <p style={{ color: G.muted, fontStyle: 'italic', textAlign: 'center', margin: '24px 0' }}>
          {loading ? 'Loading…' : active.id !== live?.id ? 'Nothing was said in this recording.'
            : live.waiting ? 'Nothing is being recorded until everyone has accepted.' : 'Listening. Lines appear a few seconds after someone speaks.'}
        </p>}
        {!!lines.length && (isDM || lines.some((l) => l.speaker === userId)) && <p style={{ color: G.muted, fontSize: 13, margin: '14px 0 0' }}>
          {!isDM ? 'Tap one of your own lines to correct or delete it.' : active.id === live?.id
            ? 'Tap a line to correct it or change who spoke. Names you change within a few minutes teach Mage who is who.' : 'Tap a line to correct it or change who spoke.'}
        </p>}
        <div ref={endRef} style={{ height: 1 }} />
      </>}
      {voice && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', color: G.muted, fontSize: 13, borderTop: `1px solid ${G.goldFaint}`, marginTop: 14, paddingTop: 10 }}>
          <span style={{ flex: '1 1 180px' }}>Mage knows your voice from the lines you read on {day(voice)}.</span>
          <RecButton compact disabled={busy} onClick={() => {
            if (window.confirm('Forget your voice? You will be asked to read the lines again the next time you record.'))
              run(async () => { await forgetVoice(); setVoice(null); })();
          }}>Forget my voice</RecButton>
        </div>
      )}
      {editing && <EditLine line={editing} isDM={isDM} sessionId={sessionId} onClose={() => setEditing(null)} onSaved={() => refreshLines.current()} />}
      <Toast msg={toast} />
    </div>
  );
}

export function ChronicleSwitch({ value, onChange, more = [] }) {
  const G = useTheme();
  return (
    <div role="group" aria-label="Chronicle view" style={{ display: 'flex', border: `1px solid ${G.gold}55`, borderRadius: 3, overflow: 'hidden' }}>
      {[['chapters', 'Chapters'], ['transcripts', 'Transcripts'], ['relations', 'Relations'], ...more].map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} style={{
          flex: 1, minHeight: 38, border: 'none', cursor: 'pointer', fontFamily: 'Cinzel,serif', fontSize: 11, letterSpacing: more.length ? 0 : '.08em', padding: '0 4px',
          background: value === id ? G.goldFaint : 'transparent', color: value === id ? G.gold : G.muted,
        }}>{label}</button>
      ))}
    </div>
  );
}
