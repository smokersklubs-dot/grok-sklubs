import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// « Mon service », server-wide fallback (MONSERVICE_BASE_URL / MONSERVICE_API_KEY / MONSERVICE_MODELS in .env): every
// account may use it as "monservice:<model>", its key never reaches the browser, and an account's own slot (Settings →
// Models) answers "monservice:…" before it.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-monservice-env-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.ALLOW_PRIVATE_FETCH = "1";
for (const k of ["HOSTED_MODE", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const KEY = "ms-env-key-0123456789abcdefghijkl";
const OWN = "ms-own-key-0123456789abcdefghijkl";
const seen: { method: string; path: string; auth: string; body: any }[] = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const url = req.url ?? "";
    seen.push({ method: req.method ?? "", path: url, auth: String(req.headers.authorization ?? ""), body: raw ? JSON.parse(raw) : null });
    if (req.headers.authorization !== `Bearer ${KEY}` && req.headers.authorization !== `Bearer ${OWN}`) { res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Invalid API key" } })); return; }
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
process.env.MONSERVICE_BASE_URL = BASE;
process.env.MONSERVICE_API_KEY = KEY;
process.env.MONSERVICE_MODELS = "mon-modele, mon-modele-pro";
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

test("the server's « Mon service »: listed for every account, used by a bot turn, its key never sent back", async () => {
  assert.equal((await me("POST", "/auth/signup", { email: "mse@example.com", password: "password-123", locale: "fr" })).status, 200);
  mainBot = (await me("GET", "/bots")).json.bots.find((b: any) => b.primary).id;
  const st = await me("GET", "/monservice");
  assert.equal(st.json.slot, null);
  assert.equal(st.json.server, true);
  const refs = await msRefs(me);
  assert.deepEqual(refs.map((m: any) => m.ref), ["monservice:mon-modele", "monservice:mon-modele-pro"]);
  assert.equal(refs[0].provider, "Mon service");
  assert.equal((await me("PATCH", `/bots/${mainBot}`, { model: "monservice:mon-modele-pro" })).status, 200);
  seen.length = 0;
  await me("POST", `/bots/${mainBot}/messages`, { text: "Bonjour" });
  await idle(me, mainBot);
  assert.ok((await rowsOf(me, mainBot)).some((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes("Bonjour depuis mon service")));
  const call = seen.find((s) => s.path === "/v1/chat/completions")!;
  assert.equal(call.auth, `Bearer ${KEY}`);
  assert.equal(call.body.model, "mon-modele-pro");
});

test("an account's own slot answers \"monservice:…\" before the server's", async () => {
  const saved = await me("PUT", "/monservice", { baseUrl: BASE, key: OWN, models: ["mon-modele"] });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual((await msRefs(me)).map((m: any) => m.ref), ["monservice:mon-modele"], "its own models only, once");
  assert.equal((await me("PATCH", `/bots/${mainBot}`, { model: "monservice:mon-modele" })).status, 200);
  seen.length = 0;
  await me("POST", `/bots/${mainBot}/messages`, { text: "Encore" });
  await idle(me, mainBot);
  assert.equal(seen.find((s) => s.path === "/v1/chat/completions")!.auth, `Bearer ${OWN}`);
  assert.ok(answers.every((t) => !t.includes(KEY) && !t.includes(OWN)), "no API response carries a key");
});
