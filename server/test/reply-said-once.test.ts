import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

// What a bot answers reaches the owner once, as it was written: a reply that speaks of a reminder is not asked again
// (nor thrown away with « said it would do it, but did not »), and a numbered plan is not held back for a second try
// that may fail.
const dir = mkdtempSync(join(tmpdir(), "sklubot-said-once-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-reply-said-once", NO_SCHEDULER: "1",
  COMPUTER: "browser", HOSTED_MODE: "0", DEFAULT_MODEL: "saidonce:local" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS"]) delete process.env[k];
globalThis.fetch = async () => { throw new Error("no network in this test"); };
const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { apiKeys } = await import("../src/botapi.js");
const { users, bots, rows, history } = await import("../src/store.js");
const { routines } = await import("../src/routines.js");
const { onTurnEvent, enqueue } = await import("../src/agent/loop.js");
const { db } = await import("../src/db.js");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const owner = users.create("said-once@example.test", "Test", "unused");
const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
let calls = 0;
let answer: (n: number, req: TurnRequest) => TurnResult["content"] = () => [];
for (const id of ["saidonce", "qwenprive"]) registerProvider({
  id, label: "Local", models: ["local"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const content = answer(++calls, req);
    for (const b of content) if (b.type === "text") req.onText?.(b.text);
    return { model: "local", stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", usage, content };
  },
});
const say = (text: string) => { calls = 0; answer = () => [{ type: "text", text }]; };
function make(model = "saidonce:local") {
  const bot = bots.create(owner.id, { name: "Rappel", model });
  const headers = { authorization: "Bearer " + apiKeys.create(owner, bot, "Fixture", ["read", "write"]).secret, "content-type": "application/json" };
  return { bot, ask: async (text: string) => {
    const sent = await api.request("/v1/bot/messages", { method: "POST", headers, body: JSON.stringify({ text }) });
    const { seq } = await sent.json() as { seq: number };
    return await (await api.request(`/v1/bot/messages/${seq}/wait?timeout=5`, { headers })).json() as { status: string; reply: string };
  } };
}
const written = (bot: { id: string; generation: number }) => rows.list(bot.id, bot.generation).flatMap((r) => (r.body.kind === "message" && r.body.role === "assistant" ? [r.body.text] : []));
const warned = (bot: { id: string; generation: number }) => JSON.stringify(rows.list(bot.id, bot.generation)).includes("said it would do it");

test("a reply that speaks of a reminder already planned is said once", async () => {
  const { bot, ask } = make();
  routines.create(bot.id, { name: "Rappel", prompt: "Rappeler le rendez-vous", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  const text = "Avec plaisir. Le rappel est programmé, je te rappellerai demain à 9 h.";
  say(text);
  assert.equal((await ask("Merci !")).reply, text);
  assert.equal(calls, 1, "the model is not asked again");
  assert.deepEqual(written(bot), [text]);
  assert.equal(warned(bot), false);
});

test("a draft for a customer that promises a call back is said once, with nothing under it", async () => {
  const { bot, ask } = make();
  const text = "Voici le message :\n\nBonjour, je vous rappellerai lundi pour confirmer la date.";
  say(text);
  assert.equal((await ask("Écris un message court pour un client.")).reply, text);
  assert.equal(calls, 1);
  assert.deepEqual(written(bot), [text]);
  assert.equal(warned(bot), false);
});

test("a reply about a reminder reaches the messaging app it came from", async () => {
  const { bot } = make();
  const text = "Le rappel est bien programmé, je te rappellerai demain.";
  say(text);
  const reply = new Promise<string>((resolve) => {
    const late = setTimeout(() => resolve(""), 10_000);
    onTurnEvent((e) => { if (e.bot.id === bot.id && e.type === "reply") { clearTimeout(late); resolve(e.text); } });
  });
  enqueue(bot.id, { kind: "user", text: "Merci !", channel: "telegram" });
  assert.equal(await reply, text);
});

test("a numbered plan is shown as written, whatever a second try would have given", async () => {
  const { bot, ask } = make("qwenprive:local");
  const text = "Voici le plan :\n\n1. Choisir le lieu\n2. Signer le bail\n3. Ouvrir la boutique\n\nBon courage !";
  calls = 0;
  answer = (n) => { if (n > 1) throw Object.assign(new Error("daily budget used up"), { status: 429 }); return [{ type: "text", text }]; };
  assert.equal((await ask("Donne un plan en 3 étapes numérotées pour ouvrir ma boutique.")).reply, text);
  assert.equal(calls, 1);
  assert.deepEqual(written(bot), [text]);
  assert.match(JSON.stringify(history.load(bot.id, bot.generation, 0)), /Bon courage/);
});
