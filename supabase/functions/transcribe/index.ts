// Turns one stretch of audio from a recording into a line of the transcript. Now and
// then it also works out again who said what in the last minutes.
// Paste this file into a Supabase Edge Function named "transcribe", with
// "Verify JWT" off and the secret OPENAI_API_KEY. See supabase/TRANSCRIPTS.md.
//
// The recorder is not signed in, so the database checks its pass and limits how much
// speech one recording may send. What describes people's voices is for this function
// only, which reads it with the project's own secret key (migration 020). It neither
// stores nor logs audio or text.

const MODEL = "gpt-transcribe";
const LIMIT = 1_200_000; // bytes, enough for 30 seconds uncompressed
const TYPES: Record<string, string> = { "audio/mp4": "m4a", "audio/wav": "wav" };
const TERMS = ["Storyteller", "Paradox", "Quintessence", "Arete", "Avatar", "Tellurian", "Consensus", "Technocracy",
  "Traditions", "Nephandi", "Marauder", "Chantry", "Umbra", "Akashic", "Verbena", "Euthanatos", "Hermetic", "Dreamspeaker",
  "Virtual Adept", "Entropy", "Prime", "Correspondence"];

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function handle(request: Request): Promise<Response> {
  // Opening the function's address in a browser shows whether it is set up.
  if (request.method === "GET") return reply(200, { ...(Deno.env.get("OPENAI_API_KEY") ? { ready: true } : { ready: false, missing: "OPENAI_API_KEY" }), voices: !!secretKey() });
  if (request.method !== "POST") return reply(405, { error: "Use POST" });
  const pass = request.headers.get("x-mage-pass") || "", span = request.headers.get("x-mage-span") || "";
  const type = (request.headers.get("content-type") || "").split(";")[0];
  if (!/^[0-9a-f]{64}$/.test(pass) || !/^[0-9a-f-]{36}$/.test(span) || !TYPES[type]) return reply(400, { error: "Unreadable request" });
  if (Number(request.headers.get("content-length")) > LIMIT) return reply(413, { error: "Too long" });

  const call = (name: string, args: unknown) =>
    ask(name, args, { apikey: request.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "" });
  try {
    const audio = await request.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > LIMIT) return reply(413, { error: "Wrong length" });
    const allowed = await call("speech_accept", { p_pass: pass, p_span: span });
    if (allowed.state !== "go") return reply(200, { state: allowed.state });
    // Uncompressed 16 kHz audio is 32,000 bytes a second. More does not match the claim.
    if (audio.byteLength > (allowed.seconds + 3) * 34_000) return reply(413, { error: "Wrong length" });

    // While the speech service writes, there is time to look back. If that fails, the
    // names stay as the database gave them.
    const looking = allowed.look ? lookBack(allowed.look).catch(() => {}) : null;
    if (looking) (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<void>): void } }).EdgeRuntime?.waitUntil(looking);

    const { text, problem } = await transcribe(audio, type, allowed.names || []);
    await call("speech_save", { p_pass: pass, p_span: span, p_text: text, p_problem: problem });
    return problem ? reply(503, { state: "wait", problem }) : reply(200, { state: "done" });
  } catch (error) {
    return (error as { refused?: boolean }).refused ? reply(403, { error: "This recording pass is no longer valid" })
      : reply(502, { error: "Try again" });
  }
}

async function ask(name: string, args: unknown, headers: Record<string, string>) {
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/${name}`, {
    method: "POST", body: JSON.stringify(args), signal: AbortSignal.timeout(15_000), headers: { "Content-Type": "application/json", ...headers },
  });
  const text = await response.text();
  if (!response.ok) throw Object.assign(new Error("database"), { refused: text.includes('"28000"') || response.status === 401 });
  return text ? JSON.parse(text) : null;
}

async function transcribe(audio: ArrayBuffer, type: string, names: string[]) {
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return { text: null, problem: "key" };
  const signal = AbortSignal.timeout(60_000);
  const send = async (hints: boolean) => {
    const form = new FormData();
    form.set("file", new File([audio], `speech.${TYPES[type]}`, { type }));
    form.set("model", MODEL);
    if (hints) {
      form.set("prompt", "People around a table playing the roleplaying game Mage: The Ascension.");
      form.append("languages[]", "en");
      // The service refuses these characters in a keyword.
      for (const word of [...names.map((n) => n.replace(/[<>\p{Cc}]/gu, " ").trim()).filter(Boolean).slice(0, 40), ...TERMS]) form.append("keywords[]", word);
    }
    const response = await fetch(Deno.env.get("TRANSCRIBE_URL") || "https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal,
    });
    return { ok: response.ok, status: response.status, body: await response.text() };
  };
  let answer;
  try {
    answer = await send(true);
    // It refuses the whole request over one hint, such as an unusual name.
    if (answer.status === 400) answer = await send(false);
  } catch { return { text: null, problem: "busy" }; }
  const { ok, status, body } = answer;
  if (ok) return { text: String(JSON.parse(body).text ?? "").trim(), problem: null };
  // Audio the service cannot read never will be. Anything else is tried again.
  if (status === 400 && /audio|file|duration|too short/i.test(body)) return { text: "", problem: null };
  if (/insufficient_quota|billing/i.test(body)) return { text: null, problem: "balance" };
  return { text: null, problem: status === 401 || status === 403 ? "key" : "busy" };
}

// ── Looking back ──────────────────────────────────────────────────────────
// The database names the speaker of every quarter second as it comes in. Several
// minutes as a whole tell more. So now and then this sorts what was said into voices,
// whoever they belong to, and then works out whose voice each one is. That is why
// people read their lines only once, wherever they sit next time, and why names in the
// first minutes of a recording may still change.
function secretKey(): string {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (key) return key;
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || ""; } catch { return ""; }
}

async function lookBack(recording: string) {
  const key = secretKey();
  if (!key) return;
  const headers = { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }) };
  const heard = await ask("speech_heard", { p_transcript: recording }, headers), found = heard?.phones && review(heard);
  if (found) await ask("speech_learned", { p_transcript: recording, p_upto: heard.upto, p_voices: found.voices, p_sure: found.sure, p_names: found.names }, headers);
}

interface Heard {
  phones: { id: string; quiet: number; since: number; kept: Person["kept"]; taught: Pick<Voice, "level" | "sound" | "pitch"> | null }[];
  heard: [frame: number, phone: number, level: number, pitch: number | null, sound: string | null, reading: boolean][];
  lines: [id: string, from: number, to: number, speaker: number, named: boolean, edited: boolean][];
}
// From what `speech_heard` tells to what `speech_learned` wants to know.
export function review({ phones, heard, lines }: Heard) {
  const people: Person[] = phones.map(({ quiet, kept, taught }, who) => ({ quiet, kept, taught: taught && { ...taught, who, frames: 40 } }));
  const frames: Frame[] = [], corrected = lines.filter(([, , , speaker, named]) => named && speaker >= 0);
  for (let i = 0; i < heard.length;) {
    const at = heard[i][0], line = corrected.find(([, from, to]) => at >= from && at <= to);
    const q: Frame = { at, who: line ? line[3] : STRANGER, level: phones.map((p) => at < p.since ? undefined : null), sound: phones.map(() => null), pitch: null };
    let speech = false, lesson = false, clearest = -Infinity;
    for (; i < heard.length && heard[i][0] === at; i++) {
      const [, x, loud, pitch, sound, reading] = heard[i], quiet = phones[x].quiet, level = Math.max(loud, quiet);
      lesson ||= reading;
      if (q.level[x] === undefined) continue;
      q.level[x] = level; speech ||= level > quiet + 6;
      if (sound && level > quiet + 7) q.sound[x] = Array.from(sound, (letter) => (letter.charCodeAt(0) - 80) / 6);
      if (pitch !== null && level - quiet > clearest) { clearest = level - quiet; q.pitch = pitch; }
    }
    // What people read aloud is in `taught`, and not part of the talk.
    if (speech && !lesson && q.level.filter((l) => l !== undefined).length > 1) frames.push(q);
  }
  // Many phones make more work, and the time for it is limited. What the DM corrected
  // comes first, then what was said last.
  const most = Math.floor(20_000 / phones.length) - frames.filter((q) => q.who >= 0).length;
  const recent = frames.filter((q, i) => q.who >= 0 || i >= frames.length - most), found = sortVoices(recent, people);
  if (!found) return null;

  const voices: unknown[] = [], names: { span: string; speaker: string }[] = [], sure: Record<string, boolean> = {};
  for (const { who, frames: spoke, level, sound, pitch, taught } of found.voices) {
    if (who < 0) continue;
    const { id } = phones[who], lead = taught ? Infinity : found.lead[who];
    if (taught || (spoke >= 8 && lead >= CLEAR)) level.forEach((l, x) => { if (l !== null) voices.push({ speaker: id, phone: phones[x].id, level: l, sound: sound[x], pitch: x === who ? pitch : null, frames: spoke }); });
    // Someone whose voice is still in doubt after two minutes of talk is asked to read again.
    if (!taught && spoke >= 24 && lead >= SURE) sure[id] = true;
    if (!taught && spoke >= 40 && lead < DOUBT && frames.length >= 480) sure[id] = false;
  }
  // A line gets another name if that is certain for most of it, unless both people
  // taught their voices here. Then what the database knows is as good. If the DM gave
  // another line at the same moment to someone, that moment tells nothing about this one.
  const moment = new Map(recent.map((q, i) => [q.at, i]));
  for (const [id, from, to, speaker, named, edited] of lines) {
    if (named || edited) continue;
    const votes = Array(phones.length).fill(0);
    let all = 0;
    for (let f = from; f <= to; f++) {
      const i = moment.get(f);
      if (i === undefined) continue;
      all++;
      if (found.who[i] >= 0 && found.margin[i] >= 4 && recent[i].who < 0) votes[found.who[i]]++;
    }
    const best = votes.indexOf(Math.max(...votes));
    if (best !== speaker && votes[best] > all / 2 && found.lead[best] >= CLEAR && !(people[best].taught && speaker >= 0 && people[speaker].taught)) names.push({ span: id, speaker: phones[best].id });
  }
  return { voices, sure, names };
}

const SOUNDS = 12;      // numbers that describe how a voice sounds on a phone
const SPREAD = 2;       // how far loudness strays from what is usual for a voice, in dB
const SENTENCE = 1.5;   // how far a sentence as a whole strays, because people turn their heads
const SOUNDING = 0.6;   // how much the sound of a voice counts next to its loudness
const SWITCH = 5;       // how much better another voice must fit to take over
const STRANGER = -1;    // someone without a phone here
// How much worse the next best answer must be to change anything (CLEAR), to doubt a name
// (below DOUBT) and to be sure of it. In tests where people turned their heads, 1 name in
// 3 was right below 4, and 6 in 7 from 8 on.
const CLEAR = 2, DOUBT = 4, SURE = 8;

type Level = number | null | undefined; // null: too soft to report, undefined: that phone was not listening
type Sound = ArrayLike<number> | null;
// `who` of a frame, and of a voice until it has a name, is who the DM said was speaking.
export interface Frame { at: number; who: number; level: Level[]; sound: Sound[]; pitch: number | null }
export interface Voice { who: number; frames: number; level: (number | null)[]; sound: Sound[]; pitch: number | null; taught?: Voice }
export interface Person { quiet: number; kept: { sound: Sound; pitch: number | null } | null; taught: Voice | null }

const square = (x: number) => x * x;
const total = (list: ArrayLike<number>) => { let sum = 0; for (let i = 0; i < list.length; i++) sum += list[i]; return sum; };
const mean = (list: number[]) => list.length ? total(list) / list.length : 0;
const some = <T>(list: (T | null)[]) => list.filter((x): x is T => x !== null);
const differ = (a: number[], b: number[]) => { let sum = 0; for (let x = 0; x < a.length; x++) sum += square(a[x] - b[x]); return sum / a.length; };
const unlike = (a: ArrayLike<number>, b: ArrayLike<number>) => { let sum = 0; for (let d = 0; d < SOUNDS; d++) sum += square(a[d] - b[d]); return sum; };
function middle(list: number[]) {
  const s = [...list].sort((a, b) => a - b), i = (s.length - 1) / 2;
  return s.length ? (s[Math.floor(i)] + s[Math.ceil(i)]) / 2 : null;
}

// Moments that may be one voice, added up by phone.
class Pile {
  who = STRANGER;
  frames = 0;
  pieces = 1;
  pitches: number[] = [];
  level: number[]; heard: number[]; // heard: how many moments that phone was listening
  sound: number[][]; clear: number[]; // clear: how many it heard well enough to describe
  constructor(n: number) {
    this.level = Array(n).fill(0); this.heard = Array(n).fill(0); this.clear = Array(n).fill(0);
    this.sound = Array.from({ length: n }, () => Array(SOUNDS).fill(0));
  }
  add(q: Frame, quiet: number[]) {
    this.frames++;
    if (q.pitch !== null) this.pitches.push(q.pitch);
    for (let x = 0; x < quiet.length; x++) {
      const level = q.level[x], sound = q.sound[x];
      if (level !== undefined) { this.heard[x]++; this.level[x] += level ?? quiet[x] + 3; }
      if (sound) { this.clear[x]++; for (let d = 0; d < SOUNDS; d++) this.sound[x][d] += sound[d]; }
    }
  }
  join(other: Pile) {
    this.who = Math.max(this.who, other.who);
    this.frames += other.frames; this.pieces += other.pieces; this.pitches.push(...other.pitches);
    for (let x = 0; x < this.level.length; x++) {
      this.level[x] += other.level[x]; this.heard[x] += other.heard[x]; this.clear[x] += other.clear[x];
      for (let d = 0; d < SOUNDS; d++) this.sound[x][d] += other.sound[x][d];
    }
  }
  voice(): Voice {
    return { who: this.who, frames: this.frames, pitch: middle(this.pitches), level: this.level.map((l, x) => this.heard[x] ? l / this.heard[x] : null),
      sound: this.sound.map((s, x) => this.clear[x] >= 3 ? s.map((v) => v / this.clear[x]) : null) };
  }
}

// How much worse one voice explains two piles than two voices do. What the DM said
// comes first.
function apart(a: Pile, b: Pile) {
  if (a.who >= 0 && b.who >= 0) return a.who === b.who ? -1 : Infinity;
  let shift = 0, phones = 0, level = 0, sound = 0, clear = 0;
  for (let x = 0; x < a.level.length; x++) if (a.heard[x] && b.heard[x]) { shift += a.level[x] / a.heard[x] - b.level[x] / b.heard[x]; phones++; }
  shift /= phones || 1;
  for (let x = 0; x < a.level.length; x++) {
    if (a.heard[x] && b.heard[x]) level += square(a.level[x] / a.heard[x] - b.level[x] / b.heard[x] - shift);
    if (!a.clear[x] || !b.clear[x]) continue;
    for (let d = 0; d < SOUNDS; d++) sound += square(a.sound[x][d] / a.clear[x] - b.sound[x][d] / b.clear[x]);
    clear++;
  }
  return level / (square(SPREAD) * (1 / a.frames + 1 / b.frames) + square(SENTENCE) * (1 / a.pieces + 1 / b.pieces))
    + (clear ? SOUNDING * sound / clear : 0) / (1 / a.frames + 1 / b.frames);
}

// Sorts pieces of up to a second and a half into voices, by joining the two most
// alike again and again.
function gather(frames: Frame[], quiet: number[], count: number): Voice[] {
  const piles: Pile[] = [];
  frames.forEach((q, i) => {
    const last = piles[piles.length - 1];
    const goesOn = last && last.frames < 6 && q.at - frames[i - 1].at <= 1 && last.who === q.who;
    const pile = goesOn ? last : new Pile(quiet.length);
    if (!goesOn) { pile.who = q.who; piles.push(pile); }
    pile.add(q, quiet);
  });
  const n = piles.length, left = new Set(piles.keys()), near = new Int32Array(n);
  const far = piles.map(() => new Float64Array(n).fill(Infinity));
  const look = (i: number) => { near[i] = i; for (const j of left) if (far[i][j] < far[i][near[i]]) near[i] = j; };
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) far[i][j] = far[j][i] = apart(piles[i], piles[j]);
  for (const i of left) look(i);
  while (left.size > count) {
    let i = -1;
    for (const k of left) if (i < 0 || far[k][near[k]] < far[i][near[i]]) i = k;
    const j = near[i];
    piles[i].join(piles[j]); left.delete(j);
    for (const k of left) if (k !== i) far[i][k] = far[k][i] = apart(piles[i], piles[k]);
    for (const k of left) {
      if (k === i || near[k] === i || near[k] === j) look(k);
      else if (far[k][i] < far[k][near[k]]) near[k] = i;
    }
  }
  return [...left].map((i) => piles[i].voice());
}

// Who speaks when, if these are the voices. Also says how much worse the second best
// answer is at each moment.
function divide(frames: Frame[], quiet: number[], voices: Voice[]) {
  const n = quiet.length, m = voices.length, count = frames.length, cost = new Float64Array(count * m);
  frames.forEach((q, i) => voices.forEach((voice, p) => {
    let louder = 0, phones = 0.02, away = 0, clear = 0; // louder: than usual for this voice
    for (let x = 0; x < n; x++) {
      const level = q.level[x], usual = voice.level[x];
      if (level != null && usual !== null && level > quiet[x] + 2) { louder += level - usual; phones++; }
    }
    louder /= phones;
    let c = square(louder / 9);
    for (let x = 0; x < n; x++) {
      const level = q.level[x], usual = voice.level[x], a = q.sound[x], b = voice.sound[x];
      if (level === undefined) continue;
      if (usual === null) c++;
      else {
        const expected = usual + louder; // a phone reports what is 7 dB above its noise
        c += Math.log(1 + square((level === null ? Math.max(0, expected - quiet[x] - 6) : level - Math.max(expected, quiet[x])) / SPREAD));
      }
      if (a && b) { away += unlike(a, b); clear++; }
    }
    c += SOUNDING * (clear ? Math.min(away / clear, 30) : 14);
    c += q.pitch !== null && voice.pitch !== null ? Math.min(square((q.pitch - voice.pitch) / 5), 3) : 1;
    cost[i * m + p] = c;
  }));
  // What follows a moment counts as much as what came before it.
  const change = (i: number) => frames[i].at - frames[i - 1].at > 2 ? SWITCH / 2 : SWITCH, ahead = new Float64Array(count * m);
  for (let i = count - 2; i >= 0; i--) {
    let low = Infinity;
    for (let p = 0; p < m; p++) low = Math.min(low, ahead[(i + 1) * m + p] + cost[(i + 1) * m + p]);
    for (let p = 0; p < m; p++) ahead[i * m + p] = Math.min(ahead[(i + 1) * m + p] + cost[(i + 1) * m + p] - low, change(i + 1));
  }
  const past = new Float64Array(m), voice = new Int32Array(count), margin = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const low = Math.min(...past);
    let best = Infinity, next = Infinity;
    for (let p = 0; p < m; p++) {
      past[p] = Math.min(past[p] - low, i ? change(i) : SWITCH) + cost[i * m + p];
      const c = past[p] + ahead[i * m + p];
      if (c < best) { next = best; best = c; voice[i] = p; } else next = Math.min(next, c);
    }
    margin[i] = next - best;
  }
  return { voice, margin };
}

// Finds what the voices are like from who speaks when, and the other way round.
function refine(frames: Frame[], quiet: number[], voices: Voice[], rounds: number) {
  let found = divide(frames, quiet, voices);
  for (; rounds > 0; rounds--) {
    const piles = voices.map(() => new Pile(quiet.length));
    frames.forEach((q, i) => { if (found.margin[i] >= 2) piles[found.voice[i]].add(q, quiet); });
    voices = voices.map((old, p) => {
      if (piles[p].frames < 4) return old;
      const now = piles[p].voice(), taught = old.taught;
      if (!taught) return { ...old, level: now.level.map((l, x) => l ?? old.level[x]), sound: now.sound.map((s, x) => s ?? old.sound[x]), pitch: now.pitch ?? old.pitch };
      // A voice stays as it was taught, except on phones that joined later.
      const louder = mean(some(taught.level.map((l, x) => l === null || now.level[x] === null ? null : l - now.level[x]!)));
      return { ...old, level: taught.level.map((l, x) => l ?? (now.level[x] === null ? null : now.level[x]! + louder)), sound: taught.sound.map((s, x) => s ?? now.sound[x]) };
    });
    found = divide(frames, quiet, voices);
  }
  return { voices, ...found };
}

// How loud each voice is on every phone, next to its average. What a phone missed is
// filled in with how it hears the others.
function patterns(voices: Voice[], n: number) {
  const phone = Array(n).fill(0), loud = voices.map(() => 0);
  for (let round = 0; round < 5; round++) {
    voices.forEach((v, i) => { loud[i] = mean(some(v.level.map((l, x) => l === null ? null : l - phone[x]))); });
    for (let x = 0; x < n; x++) phone[x] = mean(some(voices.map((v, i) => v.level[x] === null ? null : v.level[x]! - loud[i])));
  }
  return voices.map((v, i) => { const all = v.level.map((l, x) => l ?? loud[i] + phone[x]), m = mean(all); return all.map((l) => l - m); });
}

// How a voice sounds, without what each phone does to all voices alike.
function sounds(voices: Voice[], n: number) {
  let phone: number[][] = Array.from({ length: n }, () => Array(SOUNDS).fill(0));
  const alone = (v: Voice) => {
    const here = some(v.sound.map((s, x) => s && phone[x].map((p, d) => s[d] - p)));
    return here.length ? phone[0].map((_, d) => mean(here.map((s) => s[d]))) : null;
  };
  for (let round = 0; round < 4; round++) {
    const sum = phone.map((p) => p.map(() => 0)), heard = phone.map(() => 20);
    for (const v of voices) {
      const usual = alone(v)!;
      if (some(v.sound).length > 1) v.sound.forEach((s, x) => { if (s) { heard[x] += v.frames; for (let d = 0; d < SOUNDS; d++) sum[x][d] += v.frames * (s[d] - usual[d]); } });
    }
    phone = sum.map((s, x) => s.map((v) => v / heard[x]));
  }
  return alone;
}

// Whose voice is each of these? People are louder on their own phone, sound as they did
// when they read their lines, and are who the DM said they are (`said`: how much that
// counts). For every way to name the voices, `price` works out how unlikely they would
// be, and the least unlikely wins. How much people, phones and rooms differ was measured
// with recorded meetings, where people also turned their heads and phones differed.
function whose(voices: Voice[], people: Person[], said: number[]) {
  const n = people.length, count = voices.length, both = n + count, size = n + SOUNDS + 1; // `both`: a voice without a name is a person of its own
  const taught = people.map((p) => p.taught), level = patterns([...voices, ...some(taught)], n), sound = sounds(voices, n);

  // One row of numbers for each voice: how loud it is on every phone, how it sounds and
  // its pitch. The more was heard of it, the more its numbers count.
  const value = new Float64Array(count * size), counts = new Float64Array(count * size), frames = voices.map((v) => v.frames);
  voices.forEach((v, i) => {
    const row = i * size, heard = sound(v), put = (d: number, x: number, moment: number, always: number) => { value[row + d] = x; counts[row + d] = 1 / (square(moment) / v.frames + square(always)); };
    level[i].forEach((l, x) => put(x, l, 5, 0.8));
    heard?.forEach((s, d) => put(n + d, s, 2.1, 0.34));
    if (v.pitch !== null) put(size - 1, v.pitch, 4.5, 2.5);
  });
  // The same for each person, as expected, and how much that may be off.
  const expected = new Float64Array(both * size), off = new Float64Array(both * size), known = people.map((p) => p.taught ? sound(p.taught) : p.kept?.sound ?? null);
  const everyone = Array.from({ length: SOUNDS }, (_, d) => { let s = 0, k = 1e-9; voices.forEach((_, i) => { if (counts[i * size + n + d]) { s += frames[i] * value[i * size + n + d]; k += frames[i]; } }); return s / k; });
  const pitch = middle(some(voices.map((v) => v.pitch))) ?? 0;
  for (let p = 0, lesson = count; p < both; p++) {
    const row = p * size, here = taught[p], shape = here && level[lesson++], heard = known[p] ?? null, tone = here ? here.pitch : people[p]?.kept?.pitch ?? null;
    for (let x = 0; x < n; x++) { expected[row + x] = shape ? shape[x] : 0; off[row + x] = square(shape ? 1 : 0.5); }
    for (let d = 0; d < SOUNDS; d++) { expected[row + n + d] = (heard ?? everyone)[d]; off[row + n + d] = square(!heard ? 0.68 : here ? 0.15 : 0.25); }
    expected[row + size - 1] = tone ?? pitch; off[row + size - 1] = square(tone === null ? 6.8 : here ? 1 : 2);
  }

  const sum = new Float64Array(both * size), weight = new Float64Array(both * size), phone = new Float64Array(n), silent = 10 * Math.min(1, total(frames) / 960);
  const price = (who: number[]) => {
    let c = 0;
    sum.fill(0); weight.fill(0);
    for (let i = 0; i < count; i++) {
      const p = who[i], to = (p < 0 ? n + i : p) * size, from = i * size;
      if (p < 0) c += 12 * Math.min(1, frames[i] / 6);
      if (voices[i].who !== p) c += said[i];
      for (let d = 0; d < size; d++) { const k = counts[from + d], v = value[from + d]; weight[to + d] += k; sum[to + d] += k * v; c += k * v * v / 2; }
    }
    // How sensitive each phone is and how much louder people are on their own: 7.5 dB or so.
    let closer = 7.5;
    phone.fill(0);
    for (let round = 0; round < 4; round++) {
      for (let x = 0; x < n; x++) {
        let s = 0, k = 1 / square(2.3);
        for (let p = 0; p < both; p++) {
          const at = p * size + x, w = weight[at];
          if (w && !taught[p]) { const sure = 1 / (off[at] + 1 / w); s += sure * (sum[at] / w - (p < n ? (x === p ? closer : 0) - closer / n : 0)); k += sure; }
        }
        phone[x] = s / k;
      }
      const middle = total(phone) / n;
      let s = 7.5 / 4, k = 1 / 4;
      for (let x = 0; x < n; x++) {
        phone[x] -= middle;
        const at = x * size + x, w = weight[at];
        if (w && !taught[x]) { const sure = 1 / (off[at] + 1 / w); s += sure * (sum[at] / w - phone[x]) * n / (n - 1); k += sure; }
      }
      closer = Math.max(0, s / k);
    }
    c += square((closer - 7.5) / 2) / 2;
    for (let x = 0; x < n; x++) c += square(phone[x] / 2.3) / 2;
    for (let p = 0; p < both; p++) {
      if (p < n && !weight[p * size]) { c += silent; continue; }
      if (!taught[p]) for (let x = 0; x < n; x++) expected[p * size + x] = phone[x] + (p < n ? (x === p ? closer : 0) - closer / n : 0);
    }
    for (let d = 0; d < size; d++) {
      // What this room does to everyone's voice does not count.
      let room = 0;
      if (d >= n && d < size - 1) {
        let k = 1 / square(0.2);
        for (let p = 0; p < n; p++) { const at = p * size + d, w = weight[at]; if (w && known[p] && !taught[p]) { const sure = 1 / (off[at] + 1 / w); room += sure * (sum[at] / w - expected[at]); k += sure; } }
        room /= k; c += square(room / 0.2) / 2;
      }
      for (let p = 0; p < both; p++) {
        const at = p * size + d, w = weight[at];
        if (!w) continue;
        const e = expected[at] + (p < n && known[p] && !taught[p] ? room : 0), away = sum[at] - w * e;
        c += (Math.log(1 + off[at] * w) - off[at] * away * away / (1 + off[at] * w)) / 2 + w * e * e / 2 - e * sum[at];
      }
    }
    return c;
  };

  // Starts from several guesses, and changes one name or swaps two while that helps.
  let best: number[] = [], low = Infinity, seed = 12345;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let guess = 0; guess < 12; guess++) {
    const who = voices.map((_, i) => guess ? Math.floor(random() * n) : level[i].indexOf(Math.max(...level[i])));
    let c = price(who);
    for (let better = true; better;) {
      better = false;
      const attempt = (change: (w: number, i: number, was: number[]) => number) => {
        const was = [...who];
        was.forEach((w, i) => { who[i] = change(w, i, was); });
        const z = price(who);
        if (z < c - 1e-9) { c = z; better = true; } else was.forEach((w, i) => { who[i] = w; });
      };
      for (let i = 0; i < count; i++) for (let p = STRANGER; p < n; p++) if (p !== who[i]) attempt((w, k) => k === i ? p : w);
      for (let i = 0; i < count; i++) for (let j = 0; j < i; j++) if (who[i] !== who[j]) attempt((w, k, was) => k === i ? was[j] : k === j ? was[i] : w);
      for (let p = 0; p < n; p++) for (let q = 0; q < p; q++) attempt((w) => w === p ? q : w === q ? p : w);
    }
    if (c < low - 1e-6) { low = c; best = who; }
  }
  // How much worse the best other answer is, for each person
  const lead = people.map((_, p) => {
    let next = Infinity;
    if (best.includes(p)) for (let q = STRANGER; q < n; q++) if (q !== p)
      for (const back of [q, p]) next = Math.min(next, price(best.map((w) => w === p ? q : w === q && q >= 0 ? back : w)));
    return next - low;
  });
  return { who: best, lead };
}

// Sorts what was said between the people whose phones listen.
export function sortVoices(frames: Frame[], people: Person[]) {
  const n = people.length, quiet = people.map((p) => p.quiet);
  if (n < 2 || frames.length < 8) return null;
  const first = refine(frames, quiet, gather(frames, quiet, n + (n > 3 ? 2 : 1)), 8), count = first.voices.map(() => 0);
  for (const v of first.voice) count[v]++;
  const lasting = [...count.keys()].filter((v) => count[v] >= 6);
  if (!lasting.length) return null;
  // One line that the DM gave to someone settles a doubt, but may be a mistake. Several
  // are not, so they count for much more than their number.
  const said = first.voices.map(({ who }, v) => {
    const at = frames.filter((q, i) => who >= 0 && q.who === who && first.voice[i] === v).map((q) => q.at);
    const lines = at.filter((f, i) => !i || f - at[i - 1] > 4).length;
    return lines * Math.min(at.length, 6 * lines);
  });
  const parts = lasting.map((v) => ({ ...first.voices[v], frames: count[v] })), { who, lead } = whose(parts, people, lasting.map((v) => said[v]));

  // One voice for each person now, and once more who speaks when.
  const voices: Voice[] = parts.filter((_, i) => who[i] < 0).map((v) => ({ ...v, who: STRANGER }));
  people.forEach(({ taught }, p) => {
    const mine = parts.filter((_, i) => who[i] === p), frames = total(mine.map((v) => v.frames));
    if (taught) { voices.push({ ...taught, taught }); return; }
    if (!mine.length) return;
    const blend = (list: [number, number][]) => list.length ? total(list.map(([k, v]) => k * v)) / total(list.map(([k]) => k)) : null;
    voices.push({ who: p, frames, pitch: mine.reduce((a, b) => b.pitch !== null && (a.pitch === null || b.frames > a.frames) ? b : a).pitch,
      level: quiet.map((_, x) => blend(mine.flatMap((v) => v.level[x] === null ? [] : [[v.frames, v.level[x]!]]))),
      sound: quiet.map((_, x) => { const h = mine.filter((v) => v.sound[x]); return h.length ? Array.from({ length: SOUNDS }, (_, d) => blend(h.map((v) => [v.frames, v.sound[x]![d]]))!) : null; }) });
  });
  const last = refine(frames, quiet, voices, 3), spoke = voices.map(() => 0);
  for (const v of last.voice) spoke[v]++;
  return { voices: last.voices.map((v, i) => ({ ...v, frames: spoke[i] })), who: Array.from(last.voice, (v) => voices[v].who), margin: last.margin, lead };
}

Deno.serve(handle);
