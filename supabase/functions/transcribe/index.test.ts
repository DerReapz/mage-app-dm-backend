// deno test --allow-net=127.0.0.1 --allow-env supabase/functions/transcribe/index.test.ts
// The function serves as soon as it is loaded, so catch what it would serve.
let handle!: (request: Request) => Promise<Response>;
const { serve } = Deno;
Deno.serve = ((served: typeof handle) => { handle = served; }) as unknown as typeof Deno.serve;
const { review } = await import("./index.ts");
Deno.serve = serve;
const equal = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); };

let allowed: unknown, service: () => Response, sent: FormData | null, calls: [string, Record<string, unknown>][], refuse = false, auth = "";
let heard: () => Response | Promise<Response>, keys: Record<string, (string | null)[]>, looking: Promise<void> | null; // for looking back
Object.assign(globalThis, { EdgeRuntime: { waitUntil(work: Promise<void>) { looking = work; } } });
const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, async (r) => {
  const path = new URL(r.url).pathname;
  if (path === "/openai") { auth = r.headers.get("authorization") || ""; sent = await r.formData(); return service(); }
  if (refuse) return Response.json({ code: "28000" }, { status: 403 });
  const name = path.split("/").pop()!;
  calls.push([name, await r.json()]); keys[name] = [r.headers.get("apikey"), r.headers.get("authorization")];
  if (name === "speech_heard") return heard();
  return name === "speech_accept" ? Response.json(allowed) : new Response(null, { status: 204 });
});
const base = `http://127.0.0.1:${server.addr.port}`;
const pass = "a".repeat(64), span = "11111111-1111-4111-8111-111111111111";
const go = { state: "go", seconds: 2, names: ["Mara <Voss>", "Ada\nL"] };
async function send(body: BodyInit = new Uint8Array(900), headers: Record<string, string> = {}, method = "POST") {
  sent = null; calls = []; keys = {}; looking = null;
  const r = await handle(new Request("http://x/", { method, headers: { "x-mage-pass": pass, "x-mage-span": span, "content-type": "audio/mp4", apikey: "k", ...headers }, ...(method === "POST" && { body }) }));
  return [r.status, await r.json()];
}
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn: async () => {
  Deno.env.set("SUPABASE_URL", base); Deno.env.set("TRANSCRIBE_URL", base + "/openai"); Deno.env.set("OPENAI_API_KEY", "sk-test");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "secret"); Deno.env.delete("SUPABASE_SECRET_KEYS"); heard = () => Response.json(null);
  allowed = go; refuse = false; service = () => Response.json({ text: " The door creaks open. " }); await fn(); } });

test("saves what was said, with names as hints", async () => {
  equal(await send(), [200, { state: "done" }]);
  equal(calls[1], ["speech_save", { p_pass: pass, p_span: span, p_text: "The door creaks open.", p_problem: null }]);
  equal([sent!.get("model"), (sent!.get("file") as File).name, (sent!.get("file") as File).size, auth], ["gpt-transcribe", "speech.m4a", 900, "Bearer sk-test"]);
  equal(sent!.getAll("keywords[]").slice(0, 3), ["Mara  Voss", "Ada L", "Storyteller"]);
});
test("an unusual name does not hold up the transcript", async () => {
  service = () => sent!.has("keywords[]") ? Response.json({ error: { message: "Invalid keywords in audio request" } }, { status: 400 }) : Response.json({ text: "Hello." });
  equal(await send(), [200, { state: "done" }]); equal((calls[1][1] as { p_text: string }).p_text, "Hello.");
  equal([...sent!.keys()], ["file", "model"]); equal((sent!.get("file") as File).size, 900);
});
test("does nothing for speech that belongs to someone else or is done", async () => {
  for (const state of ["done", "wait"]) { allowed = { state }; equal(await send(), [200, { state }]); equal([sent, calls.length], [null, 1]); }
});
test("refuses a bad pass before paying for anything", async () => {
  refuse = true; equal((await send())[0], 403); equal(sent, null);
  equal((await send(undefined, { "x-mage-pass": "short" }))[0], 400);
  equal((await send(undefined, { "content-type": "text/html" }))[0], 400);
  equal((await send(undefined, {}, "PUT"))[0], 405);
});
test("opening its address tells whether setup is complete", async () => {
  equal(await send(undefined, {}, "GET"), [200, { ready: true, voices: true }]);
  Deno.env.delete("OPENAI_API_KEY");
  equal(await send(undefined, {}, "GET"), [200, { ready: false, missing: "OPENAI_API_KEY", voices: true }]); equal([sent, calls.length], [null, 0]);
});
test("refuses more audio than was claimed", async () => {
  equal((await send(new Uint8Array(400_000)))[0], 413); equal(sent, null);
  equal((await send(new Uint8Array(1_300_000)))[0], 413); equal((await send(new Uint8Array(0)))[0], 413);
});
test("explains problems and keeps the speech for later", async () => {
  const problem = async (status: number, body: string) => { service = () => new Response(body, { status }); const r = await send(); return [r[0], (calls[1][1] as { p_problem: string }).p_problem]; };
  equal(await problem(401, "{}"), [503, "key"]);
  equal(await problem(429, '{"error":{"code":"insufficient_quota"}}'), [503, "balance"]);
  equal(await problem(429, "{}"), [503, "busy"]); equal(await problem(500, "x"), [503, "busy"]);
  equal(await problem(400, '{"error":"audio too short"}'), [200, null]);
  Deno.env.delete("OPENAI_API_KEY"); equal((await send())[0], 503); equal(sent, null);
});

// Three people taking turns around a table. Every phone hears everyone, and its owner
// `closer` dB louder. The database got every fifth line wrong.
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, stray = (by: number) => by * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
const voice = [0, 1, 2].map(() => Array.from({ length: 12 }, () => stray(0.6)));
function table({ closer = 8, kept = true, turns = 40, voices = voice } = {}) {
  const heard: Parameters<typeof review>[0]["heard"] = [], lines: Parameters<typeof review>[0]["lines"] = [];
  for (let turn = 0, at = 1000; turn < turns; turn++, at += 20) {
    const who = Math.floor(random() * 3);
    for (let f = at; f < at + 16; f++) {
      const word = voices[who].map((v) => v + stray(0.85)), loud = -38 + stray(3);
      for (let x = 0; x < 3; x++) heard.push([f, x, loud + (x === who ? closer : 0) + stray(1.5), 14 + 4 * who + stray(1.5),
        String.fromCharCode(...word.map((v) => Math.max(40, Math.min(120, 80 + Math.round(6 * (v + stray(0.3))))))), false]);
    }
    lines.push([`${who}${turn % 5 ? "" : "!"}${turn}`, at, at + 15, turn % 5 ? who : (who + 1) % 3, false, false]);
  }
  return { upto: 1000 + turns * 20, phones: [0, 1, 2].map((p) => ({ id: `p${p}`, quiet: -62, since: 0, kept: kept ? { sound: voices[p], pitch: 14 + 4 * p } : null, taught: null as Parameters<typeof review>[0]["phones"][0]["taught"] })), heard, lines };
}
const wrong = (t: ReturnType<typeof table>) => t.lines.filter(([id]) => id[1] === "!").map(([id]) => ({ span: id, speaker: `p${id[0]}` }));

test("looks back with the project's own key while the speech service writes", async () => {
  const t = table(); allowed = { ...go, look: "recording" }; heard = () => Response.json(t);
  equal(await send(), [200, { state: "done" }]); await looking;
  equal(calls.map(([name]) => name).sort(), ["speech_accept", "speech_heard", "speech_learned", "speech_save"]);
  equal([keys.speech_accept, keys.speech_save], [["k", null], ["k", null]]);
  equal([keys.speech_heard, keys.speech_learned], [["secret", "Bearer secret"], ["secret", "Bearer secret"]]);
  const { p_transcript, p_upto, p_names, p_sure, p_voices } = calls.find(([name]) => name === "speech_learned")![1];
  equal([p_transcript, p_upto, p_names, p_sure, (p_voices as unknown[]).length], ["recording", t.upto, wrong(t), { p0: true, p1: true, p2: true }, 9]);
  equal((p_voices as { speaker: string; phone: string; pitch: number | null }[]).every((v) => (v.pitch !== null) === (v.speaker === v.phone)), true); // kept once, on their own phone
});
test("the text does not wait for looking back, and is safe if that fails", async () => {
  let answer!: (r: Response) => void;
  allowed = { ...go, look: "recording" }; heard = () => new Promise((done) => { answer = done; });
  const began = Date.now();
  equal([await send(), Date.now() - began < 5000], [[200, { state: "done" }], true]); answer(new Response("{}")); await looking;
  for (const bad of [() => new Response("x", { status: 500 }), () => Response.json(null), () => Response.json({ phones: null }), () => Response.json({ upto: 5, phones: [], heard: [], lines: [] }), () => new Response("{")]) {
    heard = bad; equal(await send(), [200, { state: "done" }]); await looking;
    equal(calls.map(([name]) => name).sort(), ["speech_accept", "speech_heard", "speech_save"]);
  }
});
test("knows both kinds of project keys, and works without", async () => {
  allowed = { ...go, look: "recording" }; Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY"); Deno.env.set("SUPABASE_SECRET_KEYS", '{"default":"sb_secret_x"}');
  await send(); await looking; equal(keys.speech_heard, ["sb_secret_x", null]);
  for (const none of ["", "{", "{}"]) {
    Deno.env.set("SUPABASE_SECRET_KEYS", none); equal(await send(), [200, { state: "done" }]); await looking; equal(keys.speech_heard, undefined);
    equal(await send(undefined, {}, "GET"), [200, { ready: true, voices: false }]);
  }
});
test("knows a kept voice by its sound alone", async () => {
  const t = table({ closer: 0 }), found = review(t)!;
  equal([found.names, found.sure], [wrong(t), { p0: true, p1: true, p2: true }]);
  // A phone next to the wrong person does not change whose voice it is.
  const moved = table({ closer: 0 }); for (const h of moved.heard) if (h[1] === 1) h[2] += 6;
  equal(review(moved)!.names, wrong(moved));
});
test("goes by the nearest phone where no voice is known yet", async () => {
  const t = table({ kept: false }); equal(review(t)!.names, wrong(t));
});
test("leaves alone what the DM or a lesson settled", async () => {
  const t = table();
  for (const l of t.lines) if (l[0][1] === "!") { l[4] = l[0].endsWith("0"); l[5] = l[0].endsWith("5"); } // named by the DM, or edited
  const nobody = t.lines.find(([id]) => id[1] !== "!")!; nobody[3] = -1; nobody[4] = true; // the DM said that it was none of them
  equal(review(t)!.names, []);
  // Two people read their lines here, so between them the names stay.
  const taught = table(), lesson = (p: number) => ({ level: [0, 1, 2].map((x) => x === p ? -30 : -38), sound: [0, 1, 2].map(() => voice[p]), pitch: 14 + 4 * p });
  for (const p of [0, 1]) taught.phones[p].taught = lesson(p);
  const both = (id: string) => { const [, , , speaker] = taught.lines.find((l) => l[0] === id)!; return +id[0] < 2 && speaker < 2; };
  equal(review(taught)!.names, wrong(taught).filter(({ span }) => !both(span))); equal(wrong(taught).some(({ span }) => both(span)), true);
  equal(Object.keys(review(taught)!.sure), ["p2"]);
  // The words they read aloud are not part of the talk.
  const reading = table(); for (const h of reading.heard) h[5] = true;
  equal(review(reading), null);
});
// The first `count` lines of each of these people, corrected by the DM.
const correct = (t: ReturnType<typeof table>, count: number, people = [0, 1, 2]) => {
  for (const p of people) for (const l of t.lines.filter(([id]) => +id[0] === p).slice(0, count)) { l[3] = p; l[4] = true; }
  return wrong(t).filter(({ span }) => !t.lines.find(([id]) => id === span)![4]);
};
test("one corrected line settles whose voice it is, however long ago it was", async () => {
  // Phones in the middle of the table, nobody has ever read their lines, and more was said
  // than there is time to look at.
  const t = table({ closer: 0, kept: false, turns: 500 }); equal(review(t)!.names, []);
  const rest = correct(t, 1), found = review(t)!, late = ({ span }: { span: string }) => +span.slice(2) > 100;
  equal(found.names.filter(late), rest.filter(late)); equal(found.sure, { p0: true, p1: true, p2: true });
});
test("several corrected lines count more than whose phone is loudest", async () => {
  // Everyone sits in front of their neighbour's phone.
  const t = table({ kept: false }); for (const h of t.heard) h[1] = (h[1] + 1) % 3;
  equal(review(t)!.names.some(({ span, speaker }) => speaker === `p${span[0]}`), false);
  equal(review(t)!.names.length > 20, true); const rest = correct(t, 4); equal(review(t)!.names, rest);
});
test("a corrected line leaves the name of someone who spoke at the same time", async () => {
  const t = table(), line = t.lines.find(([id]) => id[1] === "!")!, p = +line[0][0], other = [0, 1, 2].find((x) => x !== p && x !== line[3])!;
  line[3] = p; line[4] = true; t.lines.push(["other", line[1], line[2], other, false, false]);
  equal(review(t)!.names, wrong(t).filter(({ span }) => span !== line[0]));
});
test("corrected lines tell two people apart who sound alike", async () => {
  const t = table({ closer: 1, kept: false, turns: 100, voices: [voice[0], voice[0].map((v) => v + stray(0.1)), voice[2]] });
  for (const h of t.heard) h[3] = 14; // the same pitch, too
  correct(t, 4); const found = new Map(review(t)!.names.map(({ span, speaker }) => [span, speaker]));
  const lines = t.lines.filter(([id, , , , named]) => !named && id[0] !== "2"), right = lines.filter(([id, , , speaker]) => (found.get(id) ?? `p${speaker}`) === `p${id[0]}`);
  equal(right.length > lines.length * 0.85, true);
});
test("short replies that run into what someone else says tell whose voice it is, too", async () => {
  // The first person says three short words, each right before the second one speaks. The DM
  // corrects only these.
  for (let round = 0; round < 5; round++) {
    const t = table({ closer: 0, kept: false, turns: 60 }), next = t.lines.filter(([id]) => id[0] === "1").slice(0, 3), from = t.lines.find(([id]) => id[0] === "0")![1];
    for (const [k, l] of next.entries()) {
      for (const h of t.heard) if (h[0] >= l[1] && h[0] < l[1] + 3) { const word = t.heard.find((x) => x[0] === from + 3 * k + h[0] - l[1] && x[1] === h[1])!; h[3] = word[3]; h[4] = word[4]; }
      t.lines.push([`reply ${k}`, l[1], l[1] + 2, 0, true, false]); l[1] += 3;
    }
    const theirs = (names: { speaker: string }[]) => names.filter(({ speaker }) => speaker === "p0");
    equal(theirs(review(t)!.names), theirs(wrong(t)));
  }
});
test("one corrected line does not make a guest without a phone someone else", async () => {
  const t = table({ voices: [voice[0], voice[1], voice[2].map((v) => 2 * v)] }); t.phones.pop(); t.heard = t.heard.filter((h) => h[1] < 2);
  for (const l of t.lines) if (l[0][0] === "2") l[3] = -1; else l[3] = +l[0][0];
  const guest = t.lines.filter(([id]) => id[0] === "2"); guest[0][3] = 0; guest[0][4] = true;
  equal(review(t)!.names, []);
});
test("one mistake by the DM does not turn a clear voice around", async () => {
  const t = table(), line = t.lines.find(([id]) => id[0] === "0" && id[1] !== "!")!; line[3] = 1; line[4] = true;
  equal(review(t)!.names, wrong(t));
});
test("is not sure of anyone after a few words", async () => {
  const t = table({ turns: 1 });
  equal(review(t)!.sure, {});
  equal(review({ ...t, heard: t.heard.slice(0, 9) }), null);
});
Deno.test({ name: "stop", fn: () => server.shutdown() , sanitizeOps: false, sanitizeResources: false });
