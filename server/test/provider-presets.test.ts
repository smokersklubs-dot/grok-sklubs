import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Magpie audit item 2 (docs/audits/AUDIT-MAGPIE.md line 1): ready-made API-key providers, each from the vendor's official
// documentation, with a « Créer une clé » link and « Tester ». Item 6: xAI's own price fields read from its model list.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-presets-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
delete process.env.ALLOW_PRIVATE_FETCH;

const { api } = await import("../src/routes.js");
const { PRESETS } = await import("../src/apimodels.js");
const { CLOUDFLARE_FREE_MODEL, CLOUDFLARE_FREE_PRESET, CLOUDFLARE_WORKERS_URL } = await import("../src/cloudflare-config.js");

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
assert.equal((await call("POST", "/auth/signup", { email: "pia@example.com", name: "Pia", password: "motdepasse-test" })).status, 200);

// A fake provider: /models answers 404 (like providers without a list), or the xAI list with its documented price fields.
let mode: "nolist" | "xai" = "nolist";
const http: Server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/openai/v1/models" && req.headers.authorization === "Bearer novita-test") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "example/model", object: "model" }] }));
    return;
  }
  if (req.url === "/v1/models" && mode === "xai") {
    res.writeHead(200, { "content-type": "application/json" });
    // https://docs.x.ai/developers/rest-api-reference/inference/models: prices in USD cents per 100 million tokens.
    res.end(JSON.stringify({ data: [{ id: "grok-test", context_length: 256000, prompt_text_token_price: 20000, cached_prompt_text_token_price: 2000, completion_text_token_price: 80000 }] }));
    return;
  }
  if (req.url === "/v1/chat/completions") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "." } }] })); return; }
  res.writeHead(404); res.end();
});
await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
const BASE = `http://127.0.0.1:${(http.address() as { port: number }).port}/v1`;
after(() => http.close());

const { NVIDIA_BUILD_URL, NVIDIA_FREE_MODELS, NVIDIA_FREE_PRESET } = await import("../src/nvidia-build-config.js");

const DEC_27 = ["baseten", "novita"];
const IDS = ["deepseek", "openrouter", "openai", "xai", "meta", "mistral", "groq", "together", "fireworks", "gemini", "cerebras", "moonshot", "zai", "perplexity", "qwen", "minimax", "ollama", "lmstudio", "sambanova", ...DEC_27];
/** Added on 2026-12-09 (Perplexity, Qwen, MiniMax): no model list documented, names suggested from the official page. */
const ADDED = new Set(["perplexity", "qwen", "minimax"]);

test("ten or more verified presets: an official address, a key page, a cited source and date, no invented model or price", () => {
  assert.deepEqual(Object.keys(PRESETS).sort(), [...IDS, CLOUDFLARE_FREE_PRESET, NVIDIA_FREE_PRESET].sort());
  for (const id of IDS) {
    if (id === "deepseek" || id === "openrouter") continue;
    const p = (PRESETS as Record<string, any>)[id];
    assert.equal(p.preset, id);
    assert.match(p.keysUrl, /^https:\/\//, `${id}: « Créer une clé »`);
    assert.match(p.source, /^https:\/\//, `${id}: the official page it was read on`);
    const checkedOn = id === "meta" ? "2026-12-28" : DEC_27.includes(id) ? "2026-12-27" : id === "sambanova" || ADDED.has(id) ? "2026-12-09" : "2026-11-30";
    assert.equal(p.checkedOn, checkedOn, id);
    if (id === "zai") assert.ok(p.models.every((m: any) => m.input === 0 && m.output === 0), "zai: only its free models, at price 0");
    else if (id === "meta") {
      // Official Standard-mode pricing: https://dev.meta.ai/docs/pricing-rate-limits
      assert.deepEqual(p.models, [
        { id: "muse-wonder-1.0", contextWindow: 1048576, input: 4, output: 20, cached: 0.2, images: true },
        { id: "muse-spark-1.3", contextWindow: 1048576, input: 1.25, output: 4.25, cached: 0.15, images: true },
      ]);
      assert.equal(p.baseUrl, "https://api.meta.ai/v1");
      assert.equal(p.keysUrl, "https://dev.meta.ai");
      assert.equal(p.source, "https://dev.meta.ai/docs/coding-agents");
      assert.equal(p.listsModels, false);
      assert.equal(p.keyName, "MODEL_API_KEY");
      assert.deepEqual(p.modelIds, p.models.map((m: any) => m.id));
      assert.notEqual(p.free, true, "pay-as-you-go, never shown as a free service");
    } else assert.deepEqual(p.models, [], `${id}: models come from the provider's own list, never written here`);
    assert.equal(typeof p.listsModels, "boolean");
    if (!p.listsModels) assert.match(p.modelsUrl, /^https:\/\//, `${id}: where to read the model names`);
    if (p.local) assert.match(p.baseUrl, /^http:\/\/localhost:\d+\/v1$/);
    else if (id === "perplexity") assert.equal(p.baseUrl, "https://api.perplexity.ai", "Perplexity documents POST https://api.perplexity.ai/chat/completions");
    else assert.match(p.baseUrl, /^https:\/\/[a-z0-9.-]+\//);
    if (ADDED.has(id)) {
      assert.equal(p.listsModels, false, `${id}: no documented model list, the name is typed`);
      assert.ok(p.modelIds.length >= 2 && p.modelIds.every((m: string) => /^[A-Za-z0-9._-]+$/.test(m)), `${id}: suggested names, never a price`);
      assert.match(p.keyName, /^[A-Z_]+_API_KEY$/);
    } else if (id !== "meta") assert.equal(p.modelIds, undefined, `${id}: names come from its own list`);
  }
  assert.equal(PRESETS.qwen.baseUrl, "https://dashscope-intl.aliyuncs.com/compatible-mode/v1");
  assert.equal(PRESETS.minimax.baseUrl, "https://api.minimax.io/v1");
  // The one model eligible for Cloudflare's free relay is prefilled from its official model card.
  const cloudflare = PRESETS[CLOUDFLARE_FREE_PRESET];
  assert.ok(CLOUDFLARE_WORKERS_URL.test(cloudflare.baseUrl.replace("ACCOUNT_ID", "a".repeat(32))));
  assert.match(cloudflare.keysUrl ?? "", /^https:\/\/dash\.cloudflare\.com\//);
  assert.match(cloudflare.source ?? "", /^https:\/\/developers\.cloudflare\.com\/workers-ai\//);
  assert.match(cloudflare.checkedOn ?? "", /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(cloudflare.models, [{ id: CLOUDFLARE_FREE_MODEL, contextWindow: 131072, input: null, output: null, cached: null }]);
  const nvidia = PRESETS[NVIDIA_FREE_PRESET];
  assert.equal(nvidia.baseUrl, NVIDIA_BUILD_URL);
  assert.equal(nvidia.keysUrl, "https://build.nvidia.com/settings/api-keys");
  assert.deepEqual(nvidia.models.map(({ id }) => id), NVIDIA_FREE_MODELS);
});

test("Baseten uses its hosted model slugs and Novita lists remote IDs without invented prices", async () => {
  const { baseten, novita } = (await call("GET", "/api-providers")).json.presets;
  assert.equal(baseten.baseUrl, "https://inference.baseten.co/v1");
  assert.equal(baseten.keysUrl, "https://app.baseten.co/settings/api_keys");
  assert.equal(baseten.listsModels, false);
  assert.equal(baseten.modelsUrl, "https://docs.baseten.co/inference/model-apis/overview#supported-models");
  assert.equal(novita.baseUrl, "https://api.novita.ai/openai/v1");
  assert.equal(novita.keysUrl, "https://novita.ai/settings/key-management");
  assert.equal(novita.listsModels, true);
  process.env.ALLOW_PRIVATE_FETCH = "1";
  try {
    const baseUrl = new URL(BASE).origin + new URL(novita.baseUrl).pathname;
    const result = await call("POST", "/api-providers/models", { baseUrl, key: "novita-test" });
    assert.equal(result.status, 200);
    assert.equal(result.json.ok, true);
    assert.deepEqual(result.json.models, [{ id: "example/model", contextWindow: null, input: null, output: null, cached: null }]);
  } finally { delete process.env.ALLOW_PRIVATE_FETCH; }
});

test("free tiers: each « Gratuit » mark cites the vendor's own page; a trial or pay-as-you-go offer is not marked", () => {
  const all = PRESETS as Record<string, any>;
  const free = Object.keys(all).filter((id) => all[id].free).sort();
  assert.deepEqual(free, [CLOUDFLARE_FREE_PRESET, NVIDIA_FREE_PRESET, "groq", "lmstudio", "ollama", "sambanova", "zai"].sort());
  for (const id of free) if (!all[id].local) assert.match(all[id].freeSource, /^https:\/\//, `${id}: where the free tier is written`);
  assert.equal(all.cerebras.free, undefined, "Cerebras gives a 30-day trial, not a free tier");
  for (const id of ["gemini", "mistral"]) assert.equal(all[id].free, undefined, `${id}: no free API tier usable for this app (EEA terms / no API in free mode)`);
  assert.deepEqual(all.zai.models.map((m: any) => m.id), ["glm-4.7-flash", "glm-4.5-flash"]);
  assert.equal(all.sambanova.baseUrl, "https://api.sambanova.ai/v1");
  assert.equal(all.sambanova.keysUrl, "https://cloud.sambanova.ai/apis");
});

test("the list sent to the browser: local programs only when the server may reach private addresses", async () => {
  const hosted = (await call("GET", "/api-providers")).json.presets;
  assert.ok(hosted.groq && hosted.mistral && hosted.gemini && hosted.sambanova.free);
  assert.equal(hosted.ollama, undefined, "no local program on a server that does not reach private addresses");
  process.env.ALLOW_PRIVATE_FETCH = "1";
  try {
    const own = (await call("GET", "/api-providers")).json.presets;
    assert.equal(own.ollama.baseUrl, "http://localhost:11434/v1");
  } finally { delete process.env.ALLOW_PRIVATE_FETCH; }
});

test("a preset is saved with its id; « Tester » on a provider without a model list asks for one model name", async () => {
  process.env.ALLOW_PRIVATE_FETCH = "1";
  try {
    const made = await call("POST", "/api-providers", { name: "Groq", baseUrl: BASE, key: "gsk-test", preset: "groq", models: [] });
    assert.equal(made.status, 200);
    assert.equal(made.json.provider.preset, "groq");
    assert.equal(made.json.provider.images, false);
    mode = "nolist";
    const noModel = (await call("POST", "/api-providers/test", { baseUrl: BASE, key: "k" })).json;
    assert.equal(noModel.ok, false);
    assert.match(noModel.detail, /model name/, "says what to do, not just « answered 404 »");
    assert.equal((await call("POST", "/api-providers/test", { baseUrl: BASE, key: "k", model: "glm-test" })).json.ok, true, "one-token call on the typed model");
  } finally { delete process.env.ALLOW_PRIVATE_FETCH; }
});

test("item 6: xAI's model list carries its prices; they are read in USD per million tokens", async () => {
  process.env.ALLOW_PRIVATE_FETCH = "1";
  try {
    mode = "xai";
    const listed = (await call("POST", "/api-providers/models", { baseUrl: BASE, key: "k" })).json;
    assert.equal(listed.ok, true);
    assert.deepEqual(listed.models[0], { id: "grok-test", contextWindow: 256000, input: 2, output: 8, cached: 0.2 });
  } finally { delete process.env.ALLOW_PRIVATE_FETCH; }
});
