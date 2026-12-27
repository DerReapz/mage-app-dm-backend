// What the recording bar shows, worked out from the database and this phone.
// Keep this file identical in the player and DM apps.
const PROBLEMS = {
  key: 'Speech is not being written down: the OpenAI key is missing or wrong. The DM can fix it in Supabase.',
  balance: 'Speech is not being written down: the OpenAI account is out of credit.',
  busy: 'The speech service is busy. Lines will arrive late.',
  limit: 'This recording reached its limit of 6 hours of speech. New speech is not written down.',
  function: 'Speech is not being written down: in Supabase, the function "transcribe" is missing or its "Verify JWT" is still on. The DM can fix it.',
  space: 'This phone is out of storage, so some of your speech will be missing.',
};

export function problemText(problem) { return Object.hasOwn(PROBLEMS, problem || '') ? PROBLEMS[problem] : ''; }

const ANSWERS = { yes: 'Accepted', no: 'Declined', away: 'Not at the table', absent: 'Not here' };
export const answerText = (answer) => ANSWERS[answer] || 'No answer yet';

export const inRecording = (phone, id) => phone.transcript === id && ['on', 'paused', 'waiting'].includes(phone.state);

const WAITS = 'Nothing is being recorded until everyone has accepted.';
// Whom Mage waits for. The server only tells the DM.
function waitsFor({ asked }) {
  if (!asked) return WAITS;
  const names = (answer) => asked.filter((p) => p.answer === answer).map((p) => p.name).join(', ');
  const no = names('no'), open = names(null);
  return [no && `Declined: ${no}.`, open && `No answer yet: ${open}.`].filter(Boolean).join(' ');
}

// What a recording that this phone is not in shows. The most urgent one comes first.
const URGENT = ['ask', 'missed', 'unanswered', 'waiting', 'declined', 'none'];
function outside(entry, { uid, phone, later }, native) {
  const me = entry.people.find((p) => p.id === uid), closed = later.includes(entry.id);
  const is = (kind, notice = '') => ({ kind, entry, notice });
  // Recordings by a DM app before 2.4.24 do not ask everyone.
  const player = entry.asks && !entry.dm;
  if (player && !entry.answer) return is(closed ? 'unanswered' : 'ask');
  if (player && entry.answer !== 'yes') return is(entry.answer === 'no' ? 'declined' : 'none');
  if (native && !closed) {
    if (!me) return player ? is('missed', 'You accepted, but this phone is not listening.') : is('ask');
    if (phone.lost === entry.id || (me.state !== 'left' && !me.live))
      return is('missed', 'This phone stopped listening, so your speech is not being written down.');
  }
  return entry.dm && entry.waiting ? is('waiting', waitsFor(entry)) : is('none');
}

// kind: none, ask (may Mage record you?), unanswered (closed without an answer),
// declined, missed (this phone does not listen), waiting (until everyone has
// accepted), on, paused, sending. `asking` is the recording for which someone wants
// to change their answer.
export function recordingView(state, native) {
  const { uid, list, phone, later, asking } = state;
  const wanted = list.find((t) => t.id === asking);
  if (wanted) return { kind: 'ask', entry: wanted, notice: '' };
  if (inRecording(phone, phone.transcript)) {
    const entry = list.find((t) => t.id === phone.transcript) || null;
    if (phone.state === 'waiting') {
      const starting = !!entry && !entry.waiting; // everyone has accepted, but this phone has not heard so yet
      return { kind: 'waiting', entry, starting, notice: !phone.online ? 'No connection. The microphone stays off until it returns.' : starting ? '' : waitsFor(entry || {}) };
    }
    const me = entry?.people.find((p) => p.id === uid);
    const notice = phone.silent && phone.state === 'on' ? 'No sound is reaching Mage. Another app may be using the microphone.'
      : !phone.online ? 'No connection. Speech stays on this phone until it returns.'
      : phone.state === 'paused' && entry?.waiting ? waitsFor(entry)
      : problemText(entry?.problem || phone.problem);
    return { kind: phone.state, entry, notice, taught: !!me?.ready, unsure: !!me?.unsure };
  }
  const views = [...list].sort((a, b) => b.dm - a.dm).map((t) => outside(t, state, native))
    .sort((a, b) => URGENT.indexOf(a.kind) - URGENT.indexOf(b.kind));
  const [first = { kind: 'none', entry: null, notice: '' }] = views;
  if (first.kind === 'none' && phone.state === 'sending' && phone.waiting > 0) return { ...first, kind: 'sending', notice: problemText(phone.problem) };
  return first;
}

export const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const clock = (at) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
export const transcriptTitle = (t) => t.title || `${day(t.started_at)}, ${clock(t.started_at)}`;

const after = (a, b) => new Date(a.at) - new Date(b.at) || (a.id < b.id ? -1 : 1);
export function mergeLines(lines, change) {
  const rest = lines.filter((l) => l.id !== change.id);
  if (change.gone) return rest.length === lines.length ? lines : rest;
  let place = rest.length; // new lines belong at or near the end
  while (place && after(rest[place - 1], change) > 0) place--;
  return [...rest.slice(0, place), change, ...rest.slice(place)];
}

// After reading everything again, lines that did not change stay the same
// objects, so that a long transcript is not drawn again from the start.
export function keepLines(old, all) {
  const before = new Map(old.map((l) => [l.id, l]));
  return all.map((l) => {
    const was = before.get(l.id);
    return was && ['text', 'name', 'speaker', 'at'].every((k) => was[k] === l[k]) ? was : l;
  });
}

// Consecutive lines by one person read as one, unless a few minutes passed.
export function groupLines(lines) {
  const groups = [];
  for (const line of lines) {
    const group = groups.at(-1);
    if (group && group.name === line.name && group.speaker === line.speaker
      && new Date(line.at) - new Date(group.lines.at(-1).at) < 120000) group.lines.push(line);
    else groups.push({ id: line.id, name: line.name, speaker: line.speaker, at: line.at, lines: [line] });
  }
  return groups;
}
