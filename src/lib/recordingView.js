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

// kind: none, ask (join?), missed (this phone dropped out), on, paused, sending
export function recordingView({ uid, list, phone, later }, native) {
  const entry = list.find((t) => t.id === phone.transcript) || list.find((t) => t.dm) || list[0] || null;
  if (['on', 'paused'].includes(phone.state)) {
    const me = entry?.people.find((p) => p.id === uid);
    const notice = phone.silent && phone.state === 'on' ? 'No sound is reaching Mage. Another app may be using the microphone.'
      : !phone.online ? 'No connection. Speech stays on this phone until it returns.'
      : problemText(entry?.problem || phone.problem);
    return { kind: phone.state, entry, notice, taught: !!me?.ready, unsure: !!me?.unsure };
  }
  if (entry && native && !later.includes(entry.id)) {
    const me = entry.people.find((p) => p.id === uid);
    if (!me) return { kind: 'ask', entry, notice: '' };
    if (phone.lost === entry.id || (me.state !== 'left' && !me.live))
      return { kind: 'missed', entry, notice: 'This phone stopped listening, so your speech is not being written down.' };
  }
  if (phone.state === 'sending' && phone.waiting > 0) return { kind: 'sending', entry, notice: problemText(phone.problem) };
  return { kind: 'none', entry, notice: '' };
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
