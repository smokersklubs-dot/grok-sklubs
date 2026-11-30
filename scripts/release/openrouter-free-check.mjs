#!/usr/bin/env node
// REAL check of the free path on OpenRouter (docs/release/RECETTE.md, « Comptes gratuits »): to run on the server, or
// anywhere, once a real key is in the environment. It costs nothing: free models only, a few requests of the day's pool.
//
//   OPENROUTER_API_KEY=sk-or-… node scripts/release/openrouter-free-check.mjs
//   (optional) FREE_CHECK_MODELS=a:free,b:free,c:free   the 3 ":free" models to try (default: the first 3 live ones)
//
// What it does, with only documented calls (read 2026-11-30):
//  1. GET /api/v1/key → the pool: `free_model_daily_requests` { used, limit, remaining } (https://openrouter.ai/docs/api-reference/limits)
//  2. GET /api/v1/models?supported_parameters=tools → the live free models that use tools: id ending ":free" and
//     pricing.prompt = pricing.completion = "0" (https://openrouter.ai/docs/api-reference/list-available-models)
//  3. On `openrouter/free` (the Free Models Router, https://openrouter.ai/docs/guides/routing/routers/free-router.md) and
//     on 3 ":free" models: a short scripted bot turn — POST /api/v1/chat/completions with one tool; the model must call
//     it with valid JSON arguments; the tool's answer goes back; the model must answer in words
//     (https://openrouter.ai/docs/features/tool-calling). Prints PASS/FAIL, latency and which model answered (`model`).
//  4. The privacy setting's effect: the router once more with `provider: { data_collection: "deny" }`
//     (https://openrouter.ai/docs/guides/routing/provider-selection.md) — reported, not assumed.
// A 429 is retried with backoff (Retry-After honoured). Exit code: 0 all PASS, 1 a FAIL, 2 NOT RUN (no key) — a run
// without a key never counts as a pass.
const KEY = process.env.OPENROUTER_API_KEY?.trim();
const BASE = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
if (!KEY) {
  console.log("\n  ************************************************************");
  console.log("  *  openrouter-free-check: NO KEY — NOT RUN (this is NOT a pass) *");
  console.log("  *  Set OPENROUTER_API_KEY (the server's OpenRouter key) and run  *");
  console.log("  *  again. Status in RECETTE.md stays « test réel à faire ».      *");
  console.log("  ************************************************************\n");
  process.exit(2);
}
const HEADERS = { authorization: `Bearer ${KEY}`, "content-type": "application/json", "HTTP-Referer": "https://github.com/smokersklubs-dot/grok-sklubs", "X-OpenRouter-Title": "Sklubot" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mask = (s) => String(s).split(KEY).join("sk-or-…"); // never print the key

async function call(path, init = {}, tries = 4) {
  for (let i = 0; ; i++) {
    const res = await fetch(`${BASE}${path}`, { ...init, headers: { ...HEADERS, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(90_000) });
    if (res.status !== 429 || i >= tries - 1) return res;
    const ra = Number(res.headers.get("retry-after"));
    await res.body?.cancel().catch(() => {});
    await sleep(Math.min(30_000, Math.max(2000 * 3 ** i, Number.isFinite(ra) ? ra * 1000 : 0)));
  }
}

const TOOL = { type: "function", function: { name: "get_time", description: "Gives the current time in a city.", parameters: { type: "object", properties: { city: { type: "string", description: "The city" } }, required: ["city"] } } };
const SYSTEM = "You are a bot that uses tools. To know the time, ALWAYS call the get_time tool first, then answer in one short sentence.";

/** One scripted bot turn: tool call (valid JSON) → tool result → an answer in words. */
async function botTurn(model, extra = {}) {
  const t0 = Date.now();
  const messages = [{ role: "system", content: SYSTEM }, { role: "user", content: "What time is it in Paris?" }];
  const first = await call("/chat/completions", { method: "POST", body: JSON.stringify({ model, messages, tools: [TOOL], stream: false, ...extra }) });
  const j1 = await first.json().catch(() => null);
  if (!first.ok) return { ok: false, why: `HTTP ${first.status}: ${mask(JSON.stringify(j1?.error ?? j1)).slice(0, 200)}`, ms: Date.now() - t0 };
  const msg = j1?.choices?.[0]?.message;
  const tc = msg?.tool_calls?.[0];
  const answered = j1?.model ?? "?";
  if (!tc) return { ok: false, why: `no tool call (said: ${String(msg?.content ?? "").slice(0, 80)})`, ms: Date.now() - t0, answered };
  let args;
  try { args = JSON.parse(tc.function?.arguments || "{}"); } catch { return { ok: false, why: `malformed tool arguments: ${String(tc.function?.arguments).slice(0, 80)}`, ms: Date.now() - t0, answered }; }
  messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: [tc] }, { role: "tool", tool_call_id: tc.id, content: JSON.stringify({ city: args.city ?? "Paris", time: "14:05" }) });
  const second = await call("/chat/completions", { method: "POST", body: JSON.stringify({ model, messages, tools: [TOOL], stream: false, ...extra }) });
  const j2 = await second.json().catch(() => null);
  if (!second.ok) return { ok: false, why: `second step HTTP ${second.status}: ${mask(JSON.stringify(j2?.error ?? j2)).slice(0, 200)}`, ms: Date.now() - t0, answered };
  const text = String(j2?.choices?.[0]?.message?.content ?? "");
  const cost = Number(j1?.usage?.cost ?? 0) + Number(j2?.usage?.cost ?? 0);
  if (!text.trim()) return { ok: false, why: "no answer after the tool result", ms: Date.now() - t0, answered };
  if (cost > 0) return { ok: false, why: `NOT FREE: cost ${cost} $`, ms: Date.now() - t0, answered };
  return { ok: true, why: `tool ${tc.function.name}(${JSON.stringify(args)}) → "${text.slice(0, 60).replace(/\s+/g, " ")}"`, ms: Date.now() - t0, answered: `${answered} / ${j2?.model ?? "?"}` };
}

const results = [];
const report = (label, r) => { results.push(r.ok); console.log(`${r.ok ? "PASS" : "FAIL"}  ${label.padEnd(44)} ${String(r.ms ?? "-").padStart(6)} ms  answered by ${r.answered ?? "-"}  — ${r.why}`); };

const keyRes = await call("/key");
const keyJson = await keyRes.json().catch(() => null);
if (!keyRes.ok) { console.log(`FAIL  GET /key: HTTP ${keyRes.status} (is the key right?)`); process.exit(1); }
const pool = keyJson?.data?.free_model_daily_requests;
console.log(`Pool (GET /key): ${pool ? `${pool.remaining} of ${pool.limit} free requests left today (used ${pool.used})` : "free_model_daily_requests not reported"}; is_free_tier=${keyJson?.data?.is_free_tier}`);
if (pool && pool.limit < 1000) console.log("  note: limit below 1000 — buy at least 10 credits once on the server's OpenRouter account to raise the pool to 1000/day (docs/DEPLOIEMENT.md).");

const modelsRes = await call("/models?supported_parameters=tools");
const all = (await modelsRes.json().catch(() => null))?.data ?? [];
const free = all.filter((m) => typeof m?.id === "string" && m.id.endsWith(":free") && m.pricing?.prompt === "0" && m.pricing?.completion === "0" && (m.supported_parameters ?? []).includes("tools"));
console.log(`Live free models with tools: ${free.length}`);
for (const m of free.slice(0, 40)) console.log(`  - ${m.id} (${m.context_length ?? "?"} tokens)`);
report("GET /models: free models with tools exist", { ok: free.length > 0, why: `${free.length} found`, ms: 0 });

const pick = (process.env.FREE_CHECK_MODELS ?? "").split(",").map((s) => s.trim()).filter((s) => s.endsWith(":free"));
const three = (pick.length ? pick : free.map((m) => m.id)).slice(0, 3);
report("openrouter/free: bot turn with a tool call", await botTurn("openrouter/free"));
for (const id of three) report(`${id}: bot turn with a tool call`, await botTurn(id));
if (three.length < 3) report("3 ':free' models tried", { ok: false, why: `only ${three.length} available`, ms: 0 });
const deny = await botTurn("openrouter/free", { provider: { data_collection: "deny" } });
console.log(`INFO  openrouter/free with data_collection "deny": ${deny.ok ? "works" : `does not work (${deny.why})`} — set FREE_DATA_COLLECTION=deny only if it works.`);

const failed = results.filter((x) => !x).length;
console.log(failed ? `\n${failed} FAIL — see above.` : "\nAll PASS.");
process.exit(failed ? 1 : 0);
