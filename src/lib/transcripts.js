import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from './supabase.js';
import { watchLoot } from './loot.js';
import { recordingView } from './recordingView.js';

// Recordings under way, and this phone's part in them. The Android side listens
// and sends speech by itself. The database decides who spoke. See migrations 019 and 020.
// Keep this file identical in the player and DM apps.
const Recorder = registerPlugin('Recorder');
export const canRecord = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Recorder');

const OFF = { state: 'off' };
let state = { uid: null, list: [], phone: OFF, error: '', missing: false, teaching: false, later: [] };
const listeners = new Set();
let feed = null;

function set(change) { state = { ...state, ...change }; for (const tell of listeners) tell(); }
export const recordingState = () => state;
export function subscribeRecording(tell) { listeners.add(tell); return () => listeners.delete(tell); }

export const transcriptsMissing = (error) => ['42P01', 'PGRST202', 'PGRST205'].includes(error?.code);
export function transcriptError(error) {
  if (transcriptsMissing(error)) return 'Transcripts need database update 019.';
  if (error?.code || error?.message === 'microphone') return error.message;
  return error?.message && !/fetch|network/i.test(error.message) ? error.message : 'No connection. Check it and try again.';
}

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

async function phoneStatus() {
  if (canRecord()) set({ phone: await Recorder.status() });
}

async function load() {
  await phoneStatus().catch(() => {});
  try {
    set({ list: await rpc('my_transcripts'), error: '', missing: false });
  } catch (e) {
    set({ error: transcriptError(e), missing: transcriptsMissing(e) });
    return state.missing ? 120000 : 10000;
  }
  return state.list.length ? 8000 : 30000;
}

// Call with the signed-in account's id, or null.
export function startRecordingFeed(uid) {
  if (!uid) return () => {};
  set({ uid, list: [], error: '', later: [] });
  feed = watchLoot(supabase, 'transcripts', { table: 'transcripts' }, load);
  const native = canRecord() && Recorder.addListener('change', (phone) => { set({ phone }); feed?.refresh(); });
  return () => {
    feed?.stop();
    feed = null;
    if (native) Promise.resolve(native).then((l) => l.remove());
    set({ uid: null, list: [], teaching: false });
    // Another account must not go on recording for this one.
    supabase.auth.getSession().then(({ data }) => {
      if (canRecord() && data.session?.user?.id !== uid) Recorder.stop({ discard: true });
    });
  };
}

export const refreshRecording = () => feed?.refresh();

export async function joinRecording(id) {
  if (!canRecord()) throw new Error('Recording needs the Android app.');
  const { microphone } = await Recorder.allow();
  if (microphone !== 'granted') throw new Error(microphone === 'blocked'
    ? 'Mage may not use the microphone. Allow it in Android Settings → Apps → this app → Permissions, then join again.'
    : 'Recording needs the microphone. Join again to allow it.');
  const pass = await rpc('join_transcript', { p_transcript: id });
  const phone = await Recorder.start({ url: supabase.supabaseUrl, key: supabase.supabaseKey, pass, transcript: id });
  // Whoever has read their lines before need not read them again.
  const list = await rpc('my_transcripts').catch(() => state.list);
  const known = list.find((t) => t.id === id)?.people.find((p) => p.id === state.uid)?.ready;
  set({ phone, list, teaching: !known, later: state.later.filter((x) => x !== id) });
  refreshRecording();
}

export async function startRecording(sessionId) {
  // Whoever may not record hears so before Android asks for the microphone. The
  // database knows no mode 'ask', so for everyone else this fails without starting anything.
  await rpc('start_transcript', { p_session: sessionId, p_mode: 'ask' }).catch((e) => { if (e.code !== '23514') throw e; });
  const { microphone } = await Recorder.allow();
  if (microphone !== 'granted') throw new Error('Recording needs the microphone. Allow it, then start again.');
  const id = await rpc('start_transcript', { p_session: sessionId });
  askLater(id); // whoever starts it need not be asked as well
  await joinRecording(id);
}

export async function endRecording(id) {
  await rpc('end_transcript', { p_transcript: id });
  if (state.phone.transcript === id) await stopPhone();
  refreshRecording();
}

export async function stopPhone() { if (canRecord()) set({ phone: await Recorder.stop({}), teaching: false }); }
export async function pausePhone(paused) { set({ phone: await Recorder.pause({ paused }) }); }
export async function teachVoice(on) {
  if (on) await rpc('forget_voice', { p_transcript: state.phone.transcript });
  set({ phone: await Recorder.teach({ on }) });
  refreshRecording();
}
// When this account read the lines that Mage knows their voice by, or null.
export async function myVoice() {
  try { return await rpc('my_voice'); } catch (e) { if (transcriptsMissing(e)) return null; throw e; } // before update 020
}
export async function forgetVoice() { await rpc('forget_voice', { p_transcript: null }); refreshRecording(); }
export const askLater = (id) => set({ later: [...state.later, id] });
export const showTeaching = (teaching) => { set({ teaching }); if (teaching) refreshRecording(); };
export const pollPhone = () => phoneStatus().catch(() => {});
export const currentView = (s = state) => recordingView(s, canRecord());

// ── Saved transcripts ─────────────────────────────────────────────────────
export async function listTranscripts(sessionId) {
  const { data, error } = await supabase.from('transcripts').select('id, title, status, started_at, ended_at, problem')
    .eq('session_id', sessionId).order('started_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function readLines(id) {
  const all = [];
  for (const size = 1000; ;) { // the server sends at most 1,000 rows at a time
    const { data, error } = await supabase.from('transcript_lines').select('id, speaker, name, at, text, edited')
      .eq('transcript_id', id).order('at').order('id').range(all.length, all.length + size - 1);
    if (error) throw error;
    all.push(...data);
    if (data.length < size) return all;
  }
}

// `onChange` gets a new or changed line, or { id, gone: true }.
export function watchLines(id, onChange, onReady) {
  const channel = supabase.channel('lines-' + crypto.randomUUID())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transcript_lines', filter: `transcript_id=eq.${id}` },
      ({ eventType, new: row }) => { if (eventType !== 'DELETE') onChange(row); })
    // Deletions carry only the id, so the filter above never matches them.
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'transcript_lines' }, ({ old }) => onChange({ id: old.id, gone: true }))
    .subscribe((status) => { if (status === 'SUBSCRIBED') onReady(); });
  return () => { supabase.removeChannel(channel); };
}

export const editLine = (id, text) => rpc('edit_line', { p_line: id, p_text: text });
export const deleteLine = (id) => rpc('delete_line', { p_line: id });
export const assignLine = (id, speaker) => rpc('assign_line', { p_line: id, p_speaker: speaker });
export const speakers = (sessionId) => rpc('transcript_speakers', { p_session: sessionId });
export const renameTranscript = (id, title) => rpc('rename_transcript', { p_transcript: id, p_title: title });
export const deleteTranscript = (id) => rpc('delete_transcript', { p_transcript: id });
