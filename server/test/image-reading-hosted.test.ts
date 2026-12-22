import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Hosted mode: a picture sent to a text-only model is read at most once per model of the account, whatever provider a
// reference ends up on (the account's own « Mon service » in place of the server's, a free model in place of a paid one).
// Every call is counted, on a fake endpoint of this machine.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-imghosted-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.HOSTED_MODE = "1";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.ALLOW_PRIVATE_FETCH = "1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "IMAGE_READER_MODEL", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "OPENROUTER_API_KEY", "FREE_MODELS"]) delete process.env[k];

const TEXT_FREE = "maker/text-only:free";
const calls: { model: string; image: boolean; auth: string }[] = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    if (req.method === "GET") return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: TEXT_FREE, name: "Text only", pricing: { prompt: "0", completion: "0" }, architecture: { input_modalities: ["text"] }, supported_parameters: ["tools"] }] }));
    calls.push({ model: JSON.parse(raw).model, image: raw.includes("image_url"), auth: String(req.headers.authorization ?? "") });
    // Past 40 calls the endpoint refuses, so a loop ends and the count is told instead of the test hanging.
    if (calls.length > 40) return void res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "too many calls" } }));
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
after(() => { fake.close(); });
const ORIGIN = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
process.env.MONSERVICE_BASE_URL = `${ORIGIN}/v1`;
process.env.MONSERVICE_API_KEY = "ms-server-key-0123456789abcdefgh";
process.env.MONSERVICE_MODELS = "service-model";

const { registerProvider, resolveModel } = await import("../src/llm/index.js");
const { readsImages, resetReadings } = await import("../src/llm/imagetext.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { saveMonService } = await import("../src/monservice.js");
const { refreshFreeToolModels } = await import("../src/freemodels.js");
const { setFreeService } = await import("../src/freeservice.js");
import type { ChatMessage, TurnRequest, TurnResult } from "../src/llm/types.js";

const signup = async (email: string) => {
  const r = await api.request("/auth/signup", { method: "POST", body: JSON.stringify({ name: "Test", email, password: "example-only-Pass123", acceptTerms: true, terms: true }), headers: { "content-type": "application/json", origin: "https://bots.example.test", host: "bots.example.test" } });
  assert.ok(r.status < 300, await r.clone().text());
  return ((await r.json()) as { user: { id: string } }).user.id;
};
const ask = (bytes: string): ChatMessage[] => [{ role: "user", content: [{ type: "text", text: "What is this?" }, { type: "image", mediaType: "image/png", data: Buffer.from(bytes).toString("base64") }] }];
await signup("owner@example.com"); // the first account runs the server

test("the server's « Mon service » and the account's own: one picture, one call, on the account's text model only", { timeout: 30_000 }, async () => {
  const userId = await signup("own@example.com");
  await saveMonService(userId, { baseUrl: `${ORIGIN}/v1`, key: "ms-own-key-0123456789abcdefghijkl", models: ["service-model"] });
  const { provider, model } = resolveModel("monservice:service-model", userId);
  resetReadings(); calls.length = 0;
  await provider.runTurn({ model, system: "s", tools: [], effort: "low", messages: ask("picture-one") });
  assert.deepEqual(calls.map((c) => ({ image: c.image, own: c.auth.includes("ms-own-key") })), [{ image: false, own: true }]);
  assert.equal(readsImages(provider, model), false, "the hosted wrapper says what the model reads");
});

test("a free text-only model answering in place of a paid one: the picture is not read in a loop", { timeout: 30_000 }, async () => {
  process.env.OPENROUTER_BASE_URL = `${ORIGIN}/api/v1`;
  process.env.OPENROUTER_API_KEY = "sk-or-v1-server-0123456789abcdefghijk";
  process.env.FREE_MODELS = TEXT_FREE;
  let paid = 0;
  registerProvider({ id: "opx", label: "Paid", models: ["op-1"], available: () => true, async runTurn(req: TurnRequest): Promise<TurnResult> { paid++; return { content: [{ type: "text", text: "paid" }], stopReason: "end", model: req.model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } }; } });
  await refreshFreeToolModels();
  const userId = await signup("free@example.com");
  setFreeService(userId, { OpenRouter: true }); // nothing leaves for an external free service before this (freeservice.ts)
  q.run("UPDATE plans SET ai_budget_eur = 0 WHERE id = 'free'");
  const { provider, model } = resolveModel("opx:op-1", userId);
  assert.equal(model, TEXT_FREE, "the paid model gives way to the free one");
  resetReadings(); calls.length = 0;
  await provider.runTurn({ model, system: "s", tools: [], effort: "low", messages: ask("picture-two") });
  assert.equal(paid, 0, "nothing is paid by the operator");
  assert.deepEqual(calls.map((c) => c.image), [false]);
});

test("a reader that turns out not to read pictures is left for the next one, and no reading starts inside a reading", { timeout: 30_000 }, async () => {
  const userId = await signup("nested@example.com");
  await saveMonService(userId, { baseUrl: `${ORIGIN}/v1`, key: "ms-own-key-0123456789abcdefghijkl", models: ["service-model"] });
  // Says it reads pictures, then hands them to the text-only model (a group can do that).
  let relayed = 0;
  registerProvider({ id: "relay", label: "Relay", models: ["r"], available: () => true, async runTurn(req): Promise<TurnResult> { relayed++; const inner = resolveModel("monservice:service-model", userId); return inner.provider.runTurn({ ...req, model: inner.model }); } });
  registerProvider({ id: "vision", label: "Vision", models: ["v"], available: () => true, async runTurn(): Promise<TurnResult> { return { content: [{ type: "text", text: "A red bicycle." }], stopReason: "end", model: "v", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } }; } });
  q.run("UPDATE plans SET ai_budget_eur = 5 WHERE id = 'free'");
  process.env.IMAGE_READER_MODEL = "relay:r,vision:v";
  delete process.env.OPENROUTER_API_KEY;
  try {
    const { provider, model } = resolveModel("monservice:service-model", userId);
    resetReadings(); calls.length = 0;
    await provider.runTurn({ model, system: "s", tools: [], effort: "low", messages: ask("picture-three") });
    assert.equal(relayed, 1);
    assert.equal(calls.length, 1, "only the answer itself reaches the text model");
    assert.equal(q.get<{ text: string }>("SELECT text FROM image_readings WHERE user_id = ?", userId)?.text, "A red bicycle.");
  } finally { delete process.env.IMAGE_READER_MODEL; }
});
