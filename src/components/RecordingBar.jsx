import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { answerText } from '../lib/recordingView.js';
import {
  answerRecording, askAgain, askLater, canRecord, currentView, endRecording, joinRecording, markAbsent, pausePhone, pollPhone, recordingState,
  refreshRecording, showTeaching, showWho, startRecordingFeed, stopPhone, subscribeRecording, teachVoice, transcriptError,
} from '../lib/transcripts.js';

// Keep this file identical in the player and DM apps.
export const useRecording = () => useSyncExternalStore(subscribeRecording, recordingState);
export function useRecordingFeed(uid) { useEffect(() => startRecordingFeed(uid), [uid]); }

const ENOUGH = 24; // quarter seconds of speech
const LINES = [
  'The night is quiet, but this city never truly sleeps.',
  'I have walked this road before, and I know where it ends.',
  'Listen closely, for I will only say this once.',
];

export function RecButton({ children, onClick, disabled, danger, solid, compact, wide }) {
  const G = useTheme();
  const c = danger ? G.red : G.gold;
  return (
    <button type="button" onClick={onClick} disabled={disabled} style={{
      fontFamily: 'Cinzel,serif', fontSize: compact ? 10 : 11, letterSpacing: compact ? 0 : '.08em', minHeight: 40, padding: compact ? '6px 9px' : '8px 14px', whiteSpace: 'nowrap', borderRadius: 3, width: wide ? '100%' : undefined,
      border: `1px solid ${c}`, background: solid ? `${c}2e` : 'transparent', color: danger ? G.text : c,
      cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
    }}>{children}</button>
  );
}

// Android's Back button closes the topmost dialog the same way Escape does.
export function RecDialog({ title, onClose, children }) {
  const G = useTheme();
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} style={{
      background: G.card, color: G.text, border: `1px solid ${G.gold}66`, borderRadius: 4, padding: '18px 18px 16px', margin: 'auto',
      width: 'min(92vw, 420px)', maxHeight: '92dvh', overflowY: 'auto', boxSizing: 'border-box',
      fontFamily: 'EB Garamond,serif', fontSize: 15, lineHeight: 1.5,
    }}>
      <h2 style={{ fontFamily: 'Cinzel,serif', fontSize: 16, color: G.gold, margin: '0 0 10px' }}>{title}</h2>
      {children}
    </dialog>
  );
}
const row = { display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: 16 };

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = (action) => async () => {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(transcriptError(e)); }
    setBusy(false);
  };
  return { busy, error, run, forget: () => setError('') };
}

// One of several choices, and what it does.
function Choice({ note, ...button }) {
  const G = useTheme();
  return (
    <div style={{ marginTop: 10 }}>
      <RecButton wide {...button} />
      {note && <p style={{ color: G.muted, fontSize: 13, lineHeight: 1.3, margin: '2px 4px 0' }}>{note}</p>}
    </div>
  );
}

// `action` belongs to the bar, so that it can say what went wrong after the question has closed.
function Ask({ entry, action: { busy, error, run } }) {
  const G = useTheme();
  const everyone = entry.asks && !entry.dm; // recordings by older apps do not wait for anyone
  // The question opens by itself. A key or a tap that was meant for something else must not answer it.
  const text = useRef(null), opened = useRef(Date.now());
  useEffect(() => { text.current.focus(); }, []);
  const deliberate = (action) => () => { if (Date.now() - opened.current > 600) run(action)(); };
  const answer = (value) => deliberate(() => answerRecording(entry.id, value));
  // Someone who only looked at their answer keeps it.
  const close = run(() => (everyone && entry.answer ? askAgain('') : askLater(entry.id)));
  return (
    <RecDialog title={entry.dm ? 'Record with this phone?' : 'Record this session?'} onClose={() => !busy && close()}>
      <p ref={text} tabIndex={-1} style={{ margin: '0 0 10px', outline: 'none' }}>
        {entry.dm ? <>A recording of <b>{entry.campaign}</b> is under way.</> : <>The Storyteller wants to record <b>{entry.campaign}</b>.</>}{' '}
        {everyone ? 'Mage starts once everyone has accepted, and writes down who says what.'
          : 'Mage will listen through this phone and write down who says what.'}
      </p>
      <ul style={{ margin: 0, paddingLeft: 18, color: G.textDim }}>
        <li>Speech is sent to OpenAI to be written down. Mage deletes the sound afterwards.</li>
        <li>Everyone in the chronicle can read the transcript. You can correct or delete your own lines.</li>
        {!everyone ? <li>It also hears people near this phone, and keeps listening with the screen off. You can pause or stop at any time.</li>
          : canRecord() ? <li>This phone also hears people nearby, even with the screen off.</li>
          : <li>This device does not listen: that needs the Android app. The other phones still hear you.</li>}
      </ul>
      {error && <p role="alert" style={{ color: G.red, margin: '12px 0 0' }}>{error}</p>}
      {everyone ? <>
        <Choice solid disabled={busy} onClick={answer('yes')}>Accept</Choice>
        <Choice disabled={busy} onClick={answer('no')} note="Then nobody is recorded until you accept.">Don't record me</Choice>
        <Choice disabled={busy} onClick={answer('away')} note="Then Mage does not wait for you.">I'm not at the table</Choice>
        <p style={{ color: G.muted, fontSize: 13, margin: '10px 0 0' }}>Only the Storyteller sees your answer. You can change it at any time.</p>
      </> : (
        <div style={row}>
          <RecButton disabled={busy} onClick={close}>Not now</RecButton>
          <RecButton solid disabled={busy} onClick={deliberate(() => joinRecording(entry.id))}>{busy ? 'Joining…' : 'Join'}</RecButton>
        </div>
      )}
    </RecDialog>
  );
}

// Whom Mage waits for. Only the DM sees this.
function Who({ entry }) {
  const G = useTheme();
  const { busy, error, run } = useAction();
  const open = entry.asked.some((p) => !p.answer);
  return (
    <RecDialog title="Waiting for everyone" onClose={() => showWho(false)}>
      <p style={{ margin: 0 }}>Nothing is being recorded until everyone has accepted.</p>
      <ul aria-label="Answers" style={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }}>
        {[{ id: '', name: 'You', answer: 'yes' }, ...entry.asked].map((p) => (
          <li key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, padding: '4px 0', borderTop: `1px solid ${G.goldFaint}` }}>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 10 }}>
              <span style={{ overflowWrap: 'anywhere' }}>{p.name}</span>
              <span style={{ color: p.answer === 'yes' ? G.teal : p.answer === 'no' ? G.red : G.muted }}>{answerText(p.answer)}</span>
            </span>
            {(!p.answer || p.answer === 'absent') && (
              <RecButton compact disabled={busy} onClick={run(() => markAbsent(entry.id, p.id, !p.answer))}>{p.answer ? 'Undo' : 'Not here'}</RecButton>
            )}
          </li>
        ))}
      </ul>
      {open && <p style={{ color: G.muted, fontSize: 13, margin: '10px 0 0' }}>
        Tap <b>Not here</b> only for someone who is absent. If they answer after all, their own answer counts.
      </p>}
      {error && <p role="alert" style={{ color: G.red, margin: '12px 0 0' }}>{error}</p>}
      <div style={row}>
        <RecButton danger disabled={busy} onClick={run(() => endRecording(entry.id))}>End recording</RecButton>
        <RecButton solid onClick={() => showWho(false)}>Close</RecButton>
      </div>
    </RecDialog>
  );
}

function Teach({ view, phone, uid }) {
  const G = useTheme();
  const { busy, error, run } = useAction();
  const people = view.entry?.people.filter((p) => p.state !== 'left') || [];
  const heard = Math.min(1, (phone.taught || 0) / ENOUGH);
  const [read, setRead] = useState(false); // the lines, just now
  const [failed, setFailed] = useState(false);
  const learning = read && !view.taught && !failed;
  useEffect(() => { // show progress while reading
    if (!phone.teaching) return undefined;
    const timer = setInterval(pollPhone, 500);
    return () => clearInterval(timer);
  }, [phone.teaching]);
  useEffect(() => { // the database needs a few seconds to hear from every phone
    if (!learning) return undefined;
    const timer = setInterval(refreshRecording, 2000), last = setTimeout(() => setFailed(true), 25000);
    return () => { clearInterval(timer); clearTimeout(last); };
  }, [learning]);
  const start = run(async () => { setRead(false); setFailed(false); await teachVoice(true); });
  const close = run(async () => { if (phone.teaching) await teachVoice(false); showTeaching(false); });
  return (
    <RecDialog title="Teach the phones your voice" onClose={close}>
      {!phone.teaching ? <>
        <p style={{ margin: '0 0 8px' }}>All the phones hear everyone. This is how Mage learns who is who. {view.taught
          ? 'It knows your voice, so you only need to read again if it often gets you wrong.'
          : view.unsure ? 'It knew your voice, but cannot tell which one it is in this room.' : 'You only need to do it once.'}</p>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>Put this phone on the table in front of you, where it will stay.</li>
          <li>Wait until everyone below has joined.</li>
          <li>One person at a time, tap <b>{view.taught ? 'Read again' : 'Read aloud'}</b>. Everyone else stays quiet.</li>
        </ol>
        <ul aria-label="Joined" style={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }}>
          {people.map((p) => (
            <li key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '4px 0', borderTop: `1px solid ${G.goldFaint}` }}>
              <span style={{ overflowWrap: 'anywhere' }}>{p.name}{p.id === uid ? ' (you)' : ''}</span>
              <span style={{ color: p.ready ? G.teal : G.muted, whiteSpace: 'nowrap' }}>{p.ready ? '✓ Voice known' : learning && p.id === uid ? 'Learning…' : p.live ? 'Joined' : 'Connecting…'}</span>
            </li>
          ))}
        </ul>
        <p style={{ color: G.muted, fontSize: 13, margin: '10px 0 0' }}>
          Mage remembers your voice for next time as a few numbers, never as a recording. You can delete them under Transcripts.
        </p>
        {failed && !view.taught && <p role="alert" style={{ color: G.red, margin: '12px 0 0' }}>{phone.online
          ? 'Mage did not learn your voice. Read the lines again, a little louder, while everyone else is quiet.'
          : 'No connection. Mage learns your voice once it returns.'}</p>}
      </> : <>
        <p style={{ margin: '0 0 8px' }}>Read these aloud in your normal voice, each to a different side of the table:</p>
        {LINES.map((line) => <p key={line} style={{ margin: '0 0 8px', fontSize: 18, color: G.gold }}>“{line}”</p>)}
        <div role="progressbar" aria-label="Voice heard" aria-valuenow={Math.round(heard * 100)} aria-valuemin={0} aria-valuemax={100}
          style={{ height: 6, background: G.goldFaint, borderRadius: 3, overflow: 'hidden' }}>
          <div style={{ width: `${heard * 100}%`, height: '100%', background: G.teal, transition: 'width .3s' }} />
        </div>
        <p style={{ color: G.muted, margin: '8px 0 0' }}>{heard < 1 ? 'Listening…' : 'Heard you clearly.'}</p>
      </>}
      {error && <p role="alert" style={{ color: G.red, margin: '12px 0 0' }}>{error}</p>}
      <div style={row}>
        {phone.teaching ? <>
          <RecButton disabled={busy} onClick={start}>Start again</RecButton>
          <RecButton solid disabled={busy || heard < 1} onClick={run(async () => { await teachVoice(false); setRead(true); })}>Done</RecButton>
        </> : <>
          <RecButton disabled={busy} onClick={close}>{view.taught || learning ? 'Close' : 'Later'}</RecButton>
          <RecButton solid disabled={busy || learning || phone.state !== 'on'} onClick={start}>{view.taught ? 'Read again' : 'Read aloud'}</RecButton>
        </>}
      </div>
    </RecDialog>
  );
}

function Leave({ entry, waiting, onClose }) {
  const { busy, error, run } = useAction();
  const G = useTheme();
  const keep = waiting ? 'Keep waiting' : 'Keep recording';
  const stop = run(async () => { await stopPhone(); onClose(); });
  const problem = error && <p role="alert" style={{ color: G.red, margin: '12px 0 0' }}>{error}</p>;
  if (entry?.asks && !entry.dm) return (
    <RecDialog title="Stop recording?" onClose={() => !busy && onClose()}>
      <Choice danger disabled={busy} onClick={stop}
        note="This phone stops listening. The others carry on, and their phones still hear you.">Stop this phone</Choice>
      <Choice danger solid disabled={busy} onClick={run(async () => { await answerRecording(entry.id, 'no'); onClose(); })}
        note="Mage stops for the whole table until you accept again. What it has not written down yet is deleted. Earlier lines stay, and you can delete your own.">Don't record me</Choice>
      {problem}
      <Choice disabled={busy} onClick={onClose}>{keep}</Choice>
    </RecDialog>
  );
  return (
    <RecDialog title="Stop recording?" onClose={() => !busy && onClose()}>
      <p style={{ margin: 0 }}>{entry?.dm
        ? 'You can end the recording for everyone, or only stop this phone. Then your own lines are no longer written down properly.'
        : 'This phone stops listening. The others carry on, and you can join again from Transcripts in the Chronicle.'}</p>
      {problem}
      <div style={row}>
        <RecButton disabled={busy} onClick={onClose}>{keep}</RecButton>
        <RecButton danger disabled={busy} onClick={stop}>Stop this phone</RecButton>
        {entry?.dm && <RecButton danger solid disabled={busy} onClick={run(async () => { await endRecording(entry.id); onClose(); })}>End for everyone</RecButton>}
      </div>
    </RecDialog>
  );
}

const LIGHT = { on: '#ff4040', paused: '#ffb000', waiting: '#ffb000' };
const LABEL = { on: 'Recording', paused: 'Paused', waiting: 'Waiting for everyone', missed: 'Not recording',
  unanswered: 'Mage is waiting for your answer', declined: 'You chose not to be recorded' };

// Shown on every screen while a recording concerns this phone.
export default function RecordingBar({ style }) {
  const G = useTheme();
  const state = useRecording();
  const action = useAction();
  const { busy, error, run, forget } = action;
  const [leaving, setLeaving] = useState(false);
  const view = currentView(state);
  const { kind, entry } = view, { phone } = state;
  const on = kind === 'on' || kind === 'paused';
  const here = on || (kind === 'waiting' && phone.state === 'waiting');
  const asked = entry?.dm && entry.waiting;
  useEffect(() => { forget(); setLeaving(false); }, [entry?.id]); // what concerned another recording
  useEffect(() => { if (state.who && !asked) showWho(false); }, [state.who, asked]); // it must not open by itself later
  if (kind === 'none') return null;
  if (kind === 'ask') return <Ask key={entry.id} entry={entry} action={action} />;
  const notice = error || view.notice || (kind === 'on' && !view.taught && !state.teaching
    ? view.unsure ? 'Mage cannot tell which voice is yours. Please read your lines again.' : 'Mage does not know your voice yet.' : '');
  return (
    <section aria-label="Session recording" style={{
      background: G.surface, borderBottom: `1px solid ${G.goldFaint}`, color: G.text, flexShrink: 0,
      padding: 'max(6px, env(safe-area-inset-top)) 12px 6px', fontFamily: 'EB Garamond,serif', fontSize: 14, ...style,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={{
          width: 10, height: 10, borderRadius: '50%', flexShrink: 0, background: LIGHT[kind] || G.muted,
          boxShadow: kind === 'on' ? '0 0 7px #ff4040' : 'none',
        }} />
        <span role="status" style={{ flex: '1 1 66px', minWidth: 0 }}>
          {view.starting ? 'Starting…' : LABEL[kind] || `Sending the last lines (${phone.waiting})`}
        </span>
        {kind === 'on' && !view.taught && <RecButton compact solid onClick={() => showTeaching(true)}>Teach voice</RecButton>}
        {kind === 'on' && view.taught && <RecButton compact onClick={() => showTeaching(true)}>Voices</RecButton>}
        {on && <RecButton compact disabled={busy} onClick={run(() => pausePhone(kind === 'on'))}>{kind === 'on' ? 'Pause' : 'Resume'}</RecButton>}
        {asked && ['waiting', 'paused'].includes(kind) && <RecButton compact solid onClick={() => showWho(true)}>See who</RecButton>}
        {here && <RecButton compact danger disabled={busy} onClick={() => setLeaving(true)}>Stop</RecButton>}
        {kind === 'unanswered' && <RecButton compact solid onClick={() => askAgain(entry.id)}>Answer</RecButton>}
        {kind === 'declined' && <RecButton compact onClick={() => askAgain(entry.id)}>Change</RecButton>}
        {kind === 'missed' && <RecButton compact disabled={busy} onClick={run(() => askLater(entry.id))}>Dismiss</RecButton>}
        {kind === 'missed' && <RecButton compact solid disabled={busy} onClick={run(() => joinRecording(entry.id))}>Join again</RecButton>}
      </div>
      {notice && <div role="alert" style={{ color: G.textDim, fontSize: 13, marginTop: 2 }}>{notice}</div>}
      {on && !entry?.waiting && state.teaching && <Teach view={view} phone={phone} uid={state.uid} />}
      {state.who && asked && <Who entry={entry} />}
      {leaving && here && <Leave entry={entry} waiting={kind === 'waiting'} onClose={() => setLeaving(false)} />}
    </section>
  );
}
