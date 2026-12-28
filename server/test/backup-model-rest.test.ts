import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Modèle de secours automatique » (agent/primaryrest.ts): the main model's provider says its limit or credit is used up,
// or it is down → the bot carries on with its backup in the same conversation, one calm line in the chat, the next turns
// start straight on the backup while the main model rests, and it comes back on its own once the rest is over.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-backup-rest-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "mainp:m1";
process.env.RETRY_BASE_MS = "10";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
delete process.env.FALLBACK_MODELS;
// A developer machine may hold these: the free OpenRouter models or an Anthropic token would answer instead of the path
// under test (CI has neither).
for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[k];
delete process.env.FALLBACK_MODEL;
delete process.env.MAX_BOTS;
delete process.env.FREELLMAPI_ENABLED;

const { registerProvider } = await import("../src/llm/index.js");
const { ProviderError } = await import("../src/llm/types.js");
const { api } = await import("../src/routes.js");
const loop = await import("../src/agent/loop.js");
const rest = await import("../src/agent/primaryrest.js");
const { modelChain } = await import("../src/agent/reliability.js");
const { setFailureTiming } = await import("../src/agent/failures.js");
const store = await import("../src/store.js");
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot, Row } from "../src/shared.js";

setFailureTiming({ retryBaseMs: 10, retryMaxMs: 20, breakerOpenMs: 60_000 });

type MainMode = "ok" | "credit" | "limit" | "bad" | "key";
let mainMode: MainMode = "ok";
const calls: string[] = [];
let backupSeen: string[] = [];
let backupFails = false;
const answer = (model: string, text: string): TurnResult => ({ content: [{ type: "text", text }], stopReason: "end", model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } });
const lastText = (req: TurnRequest) => req.messages.flatMap((m) => m.content).filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
const mainp: LlmProvider = {
  id: "mainp", label: "MainCo", models: ["m1"], available: () => true,
  async runTurn(req) {
    calls.push("main");
    // Error shapes as the providers document them: Anthropic "credit balance is too low" (HTTP 400, invalid_request_error)
    // and HTTP 429 rate_limit_error with a retry-after header (platform.claude.com/docs/en/api/errors).
    if (mainMode === "credit") throw new ProviderError("Your credit balance is too low to access the Anthropic API.", { status: 400, transient: false });
    if (mainMode === "limit") throw new ProviderError("rate_limit_error: This request would exceed the rate limit.", { status: 429, transient: true, retryAfterMs: null });
    if (mainMode === "bad") throw new ProviderError("invalid_request_error: messages: field required", { status: 400, transient: false });
    if (mainMode === "key") throw new ProviderError(`MainCo API error 401: {"error":{"message":"Incorrect API key provided: sk-fake","type":"invalid_request_error"}}`, { status: 401, transient: false });
    req.onText?.("main ok");
    return answer("m1", "main ok");
  },
};
const backp: LlmProvider = {
  id: "backp", label: "BackCo", models: ["b1"], available: () => true,
  async runTurn(req) {
    calls.push("backup");
    if (backupFails) throw new ProviderError("Service Unavailable", { status: 503, transient: false });
    backupSeen.push(lastText(req));
    req.onText?.("backup ok");
    return answer("b1", "backup ok");
  },
};
registerProvider(backp);
registerProvider(mainp); // the last one registered answers when the chosen model is not on this server

let jar = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jar = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function idle(id: string) { for (let i = 0; i < 500; i++) { if (!loop.isBusy(id)) return; await sleep(20); } throw new Error("not idle"); }
const rowsOf = async (id: string): Promise<Row[]> => (await call("GET", `/bots/${id}/rows?limit=500`)).json.rows;
const notices = async (id: string) => (await rowsOf(id)).filter((r) => r.body.kind === "notice" || (r.body.kind === "event" && r.body.quiet)).map((r) => (r.body as { text: string }).text);
const replies = async (id: string) => (await rowsOf(id)).filter((r) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming).map((r) => (r.body as { text: string }).text);
const say = async (id: string, text: string) => { await call("POST", `/bots/${id}/messages`, { text }); await sleep(30); await idle(id); };

let bot: Bot & { userId: string };
test("setup: a bot on the main model with one backup", async () => {
  await call("POST", "/auth/signup", { email: "rest@example.com", password: "password-123", locale: "fr" });
  const made: Bot = (await call("POST", "/bots", { name: "Lumi" })).json.bot;
  bot = { ...made, userId: store.bots.byId(made.id)!.userId };
  assert.equal((await call("PATCH", `/bots/${bot.id}`, { model: "mainp:m1", fallbackModels: ["backp:b1"] })).status, 200);
});

test("credit used up: the turn carries on with the backup, same conversation, one calm line naming the provider", async () => {
  mainMode = "credit"; calls.length = 0; backupSeen = [];
  await say(bot.id, "bonjour, prépare le rapport");
  assert.deepEqual(calls, ["main", "backup"], "no new try of a model whose credit is used up");
  assert.ok(backupSeen[0].includes("bonjour, prépare le rapport"), "the backup gets the same conversation");
  assert.deepEqual((await replies(bot.id)).slice(-1), ["backup ok"], "the message is answered, never dropped");
  const lines = (await notices(bot.id)).filter((t) => t.includes("Retour automatique"));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Lumi continue sur .*b1 : le crédit de MainCo est épuisé\. Retour automatique dès que possible\.$/);
});

test("while the main model rests, the next turns start straight on the backup, with no new line", async () => {
  calls.length = 0;
  await say(bot.id, "et la suite ?");
  assert.deepEqual(calls, ["backup"], "the resting main model is not called again");
  assert.equal((await notices(bot.id)).filter((t) => t.includes("Retour automatique")).length, 1, "said once, not at every turn");
  assert.ok(rest.resting(bot.userId, "mainp:m1"));
});

test("the rest is over: the main model is tried first again, and one line says the bot is back", async () => {
  rest.clearRest(bot.userId, "mainp:m1"); // the rest's time is up (as if its minutes had passed)
  mainMode = "ok"; calls.length = 0;
  await say(bot.id, "on reprend ?");
  assert.deepEqual(calls, ["main"]);
  assert.deepEqual((await replies(bot.id)).slice(-1), ["main ok"]);
  const back = (await notices(bot.id)).filter((t) => t.startsWith("Lumi reprend avec"));
  assert.equal(back.length, 1);
  assert.match(back[0], /m1\.$/);
});

test("a rate limit after a recent rest goes to the backup at once (no long wait), and the rest grows", async () => {
  mainMode = "limit"; calls.length = 0;
  rest.restModel(bot.userId, "mainp:m1", new ProviderError("rate limit", { status: 429, transient: true }));
  rest.clearRest(bot.userId, "mainp:m1");
  const before = rest.restModel(bot.userId, "mainp:m1", new ProviderError("rate limit", { status: 429, transient: true }))!;
  rest.clearRest(bot.userId, "mainp:m1");
  // Rests are remembered after they end: a model that failed lately gets no new tries.
  rest.restModel(bot.userId, "mainp:m1", new ProviderError("rate limit", { status: 429, transient: true }), Date.now() - rest.REST_MAX_MS.limit - 1);
  await say(bot.id, "encore une question");
  assert.deepEqual(calls, ["main", "backup"], "one call to the main model, then the backup");
  assert.ok(before.until - before.lastAt >= rest.REST_BASE_MS.limit);
  const now = rest.resting(bot.userId, "mainp:m1");
  assert.ok(now && now.cause === "limit" && now.strikes >= 2, "resting, longer than the first time");
});

test("an error that is not a limit or an outage keeps the usual line and puts nothing to rest", async () => {
  rest.resetRests(); mainMode = "bad"; calls.length = 0;
  await say(bot.id, "test erreur");
  assert.deepEqual(calls, ["main", "backup"]);
  assert.equal(rest.resting(bot.userId, "mainp:m1"), null);
  assert.ok((await notices(bot.id)).some((t) => t.startsWith("Mon modèle")), "the loop's usual line");
});

test("the usual line names the model really called and a simple cause; the provider's raw words stay in the activity log", async () => {
  // No model chosen, and a server default this account cannot use: another provider (MainCo) answers in its place.
  const made: Bot = (await call("POST", "/bots", { name: "Nova" })).json.bot;
  assert.equal((await call("PATCH", `/bots/${made.id}`, { model: null, fallbackModels: ["backp:b1"] })).status, 200);
  process.env.DEFAULT_MODEL = "absentco:big-model";
  rest.resetRests(); mainMode = "key"; calls.length = 0;
  try { await say(made.id, "bonjour"); } finally { process.env.DEFAULT_MODEL = "mainp:m1"; mainMode = "ok"; }
  assert.deepEqual(calls, ["main", "backup"]);
  const line = (await notices(made.id)).find((t) => t.startsWith("Mon modèle"));
  assert.equal(line, "Mon modèle mainp:m1 ne répond pas (clé ou compte refusé). Je continue avec le modèle de secours backp:b1.");
  assert.ok(store.auditList(bot.userId).some((e) => /API error 401/.test(e.text)), "the raw words are in the activity log");
});

test("every model failing: the resting main model is still tried last, then the failure card (never a silent end)", async () => {
  rest.resetRests(); mainMode = "credit"; backupFails = true; calls.length = 0;
  rest.restModel(bot.userId, "mainp:m1", new ProviderError("credit balance is too low", { status: 400, transient: false }));
  const chain = ["mainp:m1", "backp:b1"];
  rest.startOnBackup(store.bots.byId(bot.id)!, 0, "fr", chain, () => 0);
  assert.deepEqual(chain, ["backp:b1", "mainp:m1"], "the resting model goes last, it is not dropped");
  await say(bot.id, "tout est en panne ?");
  assert.deepEqual(calls.slice(0, 1), ["backup"]);
  assert.ok(calls.includes("main"), "the resting main model is tried before giving up");
  for (let i = 0; i < 100 && !(await rowsOf(bot.id)).some((r) => r.body.kind === "card" && r.body.card.type === "failure"); i++) await sleep(20);
  assert.ok((await rowsOf(bot.id)).some((r) => r.body.kind === "card" && r.body.card.type === "failure"), "a card with a remedy");
  backupFails = false;
});

test("the rest follows the provider's Retry-After within the ceiling; causes are read from the failure classes", () => {
  rest.resetRests();
  const r = rest.restModel("u", "x:y", new ProviderError("rate limit", { status: 429, transient: true, retryAfterMs: 90_000 }), 1000)!;
  assert.equal(r.until, 91_000);
  const huge = rest.restModel("u", "x:z", new ProviderError("rate limit", { status: 429, transient: true, retryAfterMs: 99 * 3600_000 }), 0)!;
  assert.equal(huge.until, rest.REST_MAX_MS.limit);
  assert.equal(rest.restCauseOf(new ProviderError("Service Unavailable", { status: 503, transient: true })), "down");
  assert.equal(rest.restCauseOf(new ProviderError("insufficient_quota", { status: 429, transient: false })), "credit");
  assert.equal(rest.restCauseOf(new ProviderError("bad request", { status: 400, transient: false })), null);
  assert.equal(rest.switchLine("en", "limit", "Lumi", "Kilo", "Anthropic"), "Lumi is carrying on with Kilo: the Anthropic limit has been reached. Automatic return as soon as possible.");
  for (const loc of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"] as const) for (const c of ["limit", "credit", "down"] as const) assert.ok(!/[{}]/.test(rest.switchLine(loc, c, "A", "B", "C")), `${loc} ${c}`);
  const cause = (message: string, status: number) => rest.simpleCause("fr", new ProviderError(message, { status, transient: false }));
  assert.deepEqual([cause("Too many requests", 429), cause("Service Unavailable", 503), cause("Payment required", 402), cause("bad request", 400), rest.simpleCause("fr", new Error("strange"))],
    ["trop de demandes", "service en panne", "plus de crédit", "demande refusée", "erreur inattendue"]);
  for (const loc of ["es", "de", "it", "pt", "zh", "ja", "ar", "hi"] as const) assert.notEqual(rest.simpleCause(loc, new ProviderError("x", { status: 401, transient: false })), rest.simpleCause("en", new ProviderError("x", { status: 401, transient: false })), loc);
});

test("nothing chosen anywhere: the chain ends with the server's free models only when there are some and the free relay is on", async () => {
  const chainOf = (b: { model: string; fallbackModels: string[] | null }) => modelChain({ ...b, userId: bot.userId });
  assert.deepEqual(chainOf({ model: "mainp:m1", fallbackModels: null }), ["mainp:m1"], "no free model on this server: nothing invented");
  assert.deepEqual(chainOf({ model: "mainp:m1", fallbackModels: [] }), ["mainp:m1"], "an empty list on the bot means no backup");
  const r = await call("GET", "/reliability");
  assert.deepEqual(r.json.freeDefaults, [], "the settings say which free models would be used");
});
