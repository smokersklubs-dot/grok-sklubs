import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// « Mon service » (monservice.ts, monserviceroutes.ts): the owner's own OpenAI-compatible service, against a fake local
// one. Off and invisible until configured; the base URL checked (https, private addresses only with ALLOW_PRIVATE_FETCH);
// the key sealed and never sent back; « Tester la connexion » says ok or the exact error; a bot turn on
// "monservice:<model>" goes to it; another account sees and uses nothing of it.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-monservice-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.ALLOW_PRIVATE_FETCH = "1";
for (const k of ["HOSTED_MODE", "MONSERVICE_BASE_URL", "MONSERVICE_API_KEY", "MONSERVICE_MODELS", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const KEY = "ms-test-key-0123456789abcdefghijkl";
const seen: { method: string; path: string; auth: string; body: any }[] = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const url = req.url ?? "";
    seen.push({ method: req.method ?? "", path: url, auth: String(req.headers.authorization ?? ""), body: raw ? JSON.parse(raw) : null });
    if (req.headers.authorization !== `Bearer ${KEY}`) { res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Invalid API key" } })); return; }
    if (req.method === "GET" && url === "/v1/models") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: "mon-modele", object: "model" }, { id: "mon-modele-pro", object: "model" }] })); return; }
    if (req.method === "POST" && url === "/v1/chat/completions") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      send({ choices: [{ index: 0, delta: { content: "Bonjour depuis mon service" } }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
      send({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(404).end("{}");
  });
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
const BASE = `http://127.0.0.1:${(fake.address() as { port: number }).port}/v1`;
after(() => { fake.close(); });

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

const scripted: LlmProvider = {
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> { return { content: [{ type: "text", text: "ok" }], stopReason: "end", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 }, model: req.model }; },
};
registerProvider(scripted);

/** Every answer the browser got, to prove the key is in none of them. */
const answers: string[] = [];
function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    answers.push(text);
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text };
  };
}
const me = client();
const other = client();
async function until<T>(probe: () => Promise<T | undefined | false | null>, label: string): Promise<T> {
  for (let i = 0; i < 800; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}
const rowsOf = async (who: ReturnType<typeof client>, botId: string): Promise<Row[]> => (await who("GET", `/bots/${botId}/rows?limit=500`)).json.rows;
const idle = (who: ReturnType<typeof client>, botId: string) => until(async () => !(await who("GET", "/bots")).json.live[botId]?.running, "idle");
const msRefs = async (who: ReturnType<typeof client>) => (await who("GET", "/models")).json.models.filter((m: any) => m.ref.startsWith("monservice:"));
let mainBot = "";
let otherBot = "";

test("setup", async () => {
  assert.equal((await me("POST", "/auth/signup", { email: "ms@example.com", password: "password-123", locale: "fr" })).status, 200);
  assert.equal((await other("POST", "/auth/signup", { email: "ms2@example.com", password: "password-123", locale: "en" })).status, 200);
  mainBot = (await me("GET", "/bots")).json.bots.find((b: any) => b.primary).id;
  otherBot = (await other("GET", "/bots")).json.bots.find((b: any) => b.primary).id;
});

test("off and invisible until configured", async () => {
  const r = await me("GET", "/monservice");
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.slot, null);
  assert.equal(r.json.server, false, "no MONSERVICE_* on this server");
  assert.deepEqual(await msRefs(me), []);
});

test("the base URL is checked: https, a private address only with ALLOW_PRIVATE_FETCH", async () => {
  assert.equal((await me("PUT", "/monservice", { baseUrl: "ftp://example.com", key: KEY, models: ["x"] })).status, 400);
  assert.equal((await me("PUT", "/monservice", { baseUrl: "not a url", key: KEY, models: ["x"] })).status, 400);
  delete process.env.ALLOW_PRIVATE_FETCH;
  try {
    assert.equal((await me("PUT", "/monservice", { baseUrl: BASE, key: KEY, models: ["x"] })).status, 400, "http to this machine");
    assert.equal((await me("PUT", "/monservice", { baseUrl: "https://127.0.0.1:9/v1", key: KEY, models: ["x"] })).status, 400, "a private address");
    assert.equal((await me("PUT", "/monservice", { baseUrl: "https://10.1.2.3/v1", key: KEY, models: ["x"] })).status, 400, "a private address");
  } finally { process.env.ALLOW_PRIVATE_FETCH = "1"; }
  assert.equal((await me("PUT", "/monservice", { baseUrl: BASE, models: ["x"] })).status, 400, "a key first");
  assert.equal((await me("GET", "/monservice")).json.slot, null, "nothing saved by a refused try");
});

test("« Tester la connexion » and the model list: ok, or the exact error, never the key", async () => {
  const bad = await me("POST", "/monservice/test", { baseUrl: BASE, key: "wrong-key" });
  assert.equal(bad.status, 200, bad.text);
  assert.equal(bad.json.ok, false);
  assert.match(bad.json.detail, /401/);
  assert.match(bad.json.detail, /Invalid API key/, "the service's own words");
  const ok = await me("POST", "/monservice/test", { baseUrl: BASE, key: KEY });
  assert.equal(ok.json.ok, true, ok.text);
  assert.equal(seen.at(-1)!.path, "/v1/models", "GET {base}/models: no tokens used");
  const list = await me("POST", "/monservice/models", { baseUrl: BASE, key: KEY });
  assert.equal(list.json.ok, true, list.text);
  assert.deepEqual(list.json.models.map((m: any) => m.id), ["mon-modele", "mon-modele-pro"]);
});

test("configured: saved sealed, never sent back, its models listed as « Mon service »", async () => {
  const saved = await me("PUT", "/monservice", { baseUrl: `${BASE}/`, key: KEY, models: ["mon-modele", "bad model!", "mon-modele"] });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.slot.baseUrl, BASE);
  assert.equal(saved.json.slot.hasKey, true);
  assert.deepEqual(saved.json.slot.models, ["mon-modele"]);
  assert.ok(!q.all<{ key_enc: string }>("SELECT key_enc FROM user_providers").some((r) => r.key_enc.includes(KEY)), "sealed");
  const refs = await msRefs(me);
  assert.deepEqual(refs.map((m: any) => m.ref), ["monservice:mon-modele"]);
  assert.equal(refs[0].provider, "Mon service");
  // Not a second entry in the generic « Fournisseurs d'API » list of the picker.
  assert.ok(!(await me("GET", "/models")).json.models.some((m: any) => m.ref.startsWith("up-") && m.model === "mon-modele"));
  // The saved key is used when none is typed; models can change without the key.
  assert.equal((await me("POST", "/monservice/test", {})).json.ok, true);
  const more = await me("PUT", "/monservice", { models: ["mon-modele", "mon-modele-pro"] });
  assert.deepEqual(more.json.slot.models, ["mon-modele", "mon-modele-pro"]);
  assert.equal(more.json.slot.hasKey, true);
});

test("a bot chat turn goes to the service (its base URL, Bearer key, the model asked)", async () => {
  const set = await me("PATCH", `/bots/${mainBot}`, { model: "monservice:mon-modele" });
  assert.equal(set.status, 200, set.text);
  seen.length = 0;
  await me("POST", `/bots/${mainBot}/messages`, { text: "Bonjour" });
  await idle(me, mainBot);
  const rows = await rowsOf(me, mainBot);
  assert.ok(rows.some((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes("Bonjour depuis mon service")), JSON.stringify(rows.slice(-3)));
  const call = seen.find((s) => s.path === "/v1/chat/completions")!;
  assert.ok(call, "the call reached the service");
  assert.equal(call.method, "POST");
  assert.equal(call.auth, `Bearer ${KEY}`);
  assert.equal(call.body.model, "mon-modele");
});

test("isolation: another account sees, tests and uses nothing of it", async () => {
  assert.equal((await other("GET", "/monservice")).json.slot, null);
  assert.deepEqual(await msRefs(other), []);
  assert.equal((await other("POST", "/monservice/test", {})).json.ok, false, "no saved key of its own");
  assert.equal((await other("POST", "/monservice/models", {})).json.ok, false);
  await other("PATCH", `/bots/${otherBot}`, { model: "monservice:mon-modele" });
  seen.length = 0;
  await other("POST", `/bots/${otherBot}/messages`, { text: "hello" });
  await idle(other, otherBot);
  assert.equal(seen.filter((s) => s.path === "/v1/chat/completions").length, 0, "never runs on someone else's key");
});

test("the key is in no answer; removing the slot hides it again", async () => {
  assert.ok(!(await me("GET", "/api-providers")).text.includes(KEY));
  assert.ok(answers.every((t) => !t.includes(KEY)), "no API response carries the key");
  assert.equal((await me("DELETE", "/monservice")).status, 200);
  assert.equal((await me("GET", "/monservice")).json.slot, null);
  assert.deepEqual(await msRefs(me), []);
});
