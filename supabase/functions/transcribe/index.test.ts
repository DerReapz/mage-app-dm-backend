// deno test --allow-net=127.0.0.1 --allow-env supabase/functions/transcribe/index.test.ts
// The function serves as soon as it is loaded, so catch what it would serve.
let handle!: (request: Request) => Promise<Response>;
const { serve } = Deno;
Deno.serve = ((served: typeof handle) => { handle = served; }) as unknown as typeof Deno.serve;
await import("./index.ts");
Deno.serve = serve;
const equal = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); };

let allowed: unknown, service: () => Response, sent: FormData | null, calls: [string, Record<string, unknown>][], refuse = false, auth = "";
const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, async (r) => {
  const path = new URL(r.url).pathname;
  if (path === "/openai") { auth = r.headers.get("authorization") || ""; sent = await r.formData(); return service(); }
  if (refuse) return Response.json({ code: "28000" }, { status: 403 });
  calls.push([path.split("/").pop()!, await r.json()]);
  return path.endsWith("speech_accept") ? Response.json(allowed) : new Response(null, { status: 204 });
});
const base = `http://127.0.0.1:${server.addr.port}`;
const pass = "a".repeat(64), span = "11111111-1111-4111-8111-111111111111";
const go = { state: "go", seconds: 2, names: ["Mara <Voss>", "Ada\nL"] };
async function send(body: BodyInit = new Uint8Array(900), headers: Record<string, string> = {}, method = "POST") {
  sent = null; calls = [];
  const r = await handle(new Request("http://x/", { method, headers: { "x-mage-pass": pass, "x-mage-span": span, "content-type": "audio/mp4", apikey: "k", ...headers }, ...(method === "POST" && { body }) }));
  return [r.status, await r.json()];
}
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn: async () => {
  Deno.env.set("SUPABASE_URL", base); Deno.env.set("TRANSCRIBE_URL", base + "/openai"); Deno.env.set("OPENAI_API_KEY", "sk-test");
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
  equal(await send(undefined, {}, "GET"), [200, { ready: true }]);
  Deno.env.delete("OPENAI_API_KEY");
  equal(await send(undefined, {}, "GET"), [200, { ready: false, missing: "OPENAI_API_KEY" }]); equal([sent, calls.length], [null, 0]);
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
Deno.test({ name: "stop", fn: () => server.shutdown() , sanitizeOps: false, sanitizeResources: false });
