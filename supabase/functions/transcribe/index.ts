// Turns one stretch of audio from a recording into a line of the transcript.
// Paste this file into a Supabase Edge Function named "transcribe", with
// "Verify JWT" off and the secret OPENAI_API_KEY. See supabase/TRANSCRIPTS.md.
//
// The recorder is not signed in, so its pass is checked by migration 019, which
// also limits how much speech one recording may send. This function has no
// special access to the database, and neither stores nor logs audio or text.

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
  if (request.method === "GET") return reply(200, Deno.env.get("OPENAI_API_KEY") ? { ready: true } : { ready: false, missing: "OPENAI_API_KEY" });
  if (request.method !== "POST") return reply(405, { error: "Use POST" });
  const pass = request.headers.get("x-mage-pass") || "", span = request.headers.get("x-mage-span") || "";
  const type = (request.headers.get("content-type") || "").split(";")[0];
  if (!/^[0-9a-f]{64}$/.test(pass) || !/^[0-9a-f-]{36}$/.test(span) || !TYPES[type]) return reply(400, { error: "Unreadable request" });
  if (Number(request.headers.get("content-length")) > LIMIT) return reply(413, { error: "Too long" });

  const call = async (name: string, args: unknown) => {
    const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/${name}`, {
      method: "POST", body: JSON.stringify(args), signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json", apikey: request.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "" },
    });
    const text = await response.text();
    if (!response.ok) throw Object.assign(new Error("database"), { refused: text.includes('"28000"') || response.status === 401 });
    return text ? JSON.parse(text) : null;
  };

  try {
    const audio = await request.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > LIMIT) return reply(413, { error: "Wrong length" });
    const allowed = await call("speech_accept", { p_pass: pass, p_span: span });
    if (allowed.state !== "go") return reply(200, { state: allowed.state });
    // Uncompressed 16 kHz audio is 32,000 bytes a second. More does not match the claim.
    if (audio.byteLength > (allowed.seconds + 3) * 34_000) return reply(413, { error: "Wrong length" });

    const { text, problem } = await transcribe(audio, type, allowed.names || []);
    await call("speech_save", { p_pass: pass, p_span: span, p_text: text, p_problem: problem });
    return problem ? reply(503, { state: "wait", problem }) : reply(200, { state: "done" });
  } catch (error) {
    return (error as { refused?: boolean }).refused ? reply(403, { error: "This recording pass is no longer valid" })
      : reply(502, { error: "Try again" });
  }
}

async function transcribe(audio: ArrayBuffer, type: string, names: string[]) {
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return { text: null, problem: "key" };
  const signal = AbortSignal.timeout(60_000);
  const ask = async (hints: boolean) => {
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
    answer = await ask(true);
    // It refuses the whole request over one hint, such as an unusual name.
    if (answer.status === 400) answer = await ask(false);
  } catch { return { text: null, problem: "busy" }; }
  const { ok, status, body } = answer;
  if (ok) return { text: String(JSON.parse(body).text ?? "").trim(), problem: null };
  // Audio the service cannot read never will be. Anything else is tried again.
  if (status === 400 && /audio|file|duration|too short/i.test(body)) return { text: "", problem: null };
  if (/insufficient_quota|billing/i.test(body)) return { text: null, problem: "balance" };
  return { text: null, problem: status === 401 || status === 403 ? "key" : "busy" };
}

Deno.serve(handle);
