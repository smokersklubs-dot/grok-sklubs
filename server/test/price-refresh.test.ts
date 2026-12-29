import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Magpie audit item 6 (docs/audits/AUDIT-MAGPIE.md line 40): the price table updates itself from an official
// machine-readable source where one exists (xAI's GET /v1/models; OpenRouter already), else the built-in table keeps its
// "checked on" date and the owner is warned when it is old. Never under-count.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-prices-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PRICE_STALE_DAYS = "7";
delete process.env.XAI_BASE_URL;

const { api } = await import("../src/routes.js");
const { priceInfo, UNKNOWN_ESTIMATE, costEstimate } = await import("../src/usage.js");
const { refreshXaiPrices, priceFreshness } = await import("../src/pricerefresh.js");

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
assert.equal((await call("POST", "/auth/signup", { email: "ola@example.com", name: "Ola", password: "motdepasse-test" })).status, 200);

/** xAI's documented list (https://docs.x.ai/developers/rest-api-reference/inference/models): USD cents per 100M tokens. */
const xaiList = (input: number) => ({ data: [
  { id: "grok-4.7", context_length: 256000, prompt_text_token_price: input, cached_prompt_text_token_price: 6000, completion_text_token_price: 70000, prompt_text_token_price_long_context: 50000, completion_text_token_price_long_context: 140000, cached_prompt_text_token_price_long_context: 12000, long_context_threshold: 200000 },
  { id: "grok-imagine-image", image_price: 200000000 },
] });
const fakeFetch = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;

test("before any refresh: the built-in price, with its date, flagged as old past PRICE_STALE_DAYS", () => {
  const info = priceInfo("grok-4.7")!;
  assert.equal(info.origin, "builtin");
  assert.deepEqual(info.prices, [2, 6, 0.5]);
  const f = priceFreshness("grok-4.7");
  assert.equal(f.checkedOn, "2026-12-28");
  assert.equal(f.stale, Date.now() - Date.parse("2026-12-28") > 7 * 86_400_000);
  assert.equal(priceFreshness("claude-opus-5-5").checkedOn, "2026-12-28", "Anthropic has no price endpoint: built-in date");
});

test("xAI's own list refreshes the price: read as USD per million, tiered, dated, and the change is shown", async () => {
  const r = await refreshXaiPrices({ key: "xai-test", fetch: fakeFetch(xaiList(30000)) });
  assert.equal(r.ok, true);
  const info = priceInfo("grok-4.7")!;
  assert.equal(info.origin, "live");
  assert.deepEqual(info.prices, [3, 7, 0.6]);
  assert.deepEqual(info.over, { atPrompt: 200000, prices: [5, 14, 1.2] });
  const f = priceFreshness("grok-4.7");
  assert.equal(f.checkedOn, new Date().toISOString().slice(0, 10));
  assert.equal(f.stale, false);
  assert.deepEqual(f.changedFrom, [2, 6, 0.5], "the owner sees that the built-in price changed");
  assert.equal(priceInfo("grok-imagine-image"), null, "an image model has no token price: nothing invented");
  // The estimate for unknown prices is never below a known price.
  assert.ok(UNKNOWN_ESTIMATE[1] >= 14);
  const page = (await call("GET", "/model-prices")).json;
  assert.ok(page.staleDays === 7);
});

test("never under-count: a failed or empty refresh keeps the last known price", async () => {
  assert.equal((await refreshXaiPrices({ key: "xai-test", fetch: fakeFetch({ error: "no" }, 401) })).ok, false);
  assert.equal((await refreshXaiPrices({ key: "xai-test", fetch: fakeFetch({ data: [] }) })).ok, false);
  assert.deepEqual(priceInfo("grok-4.7")!.prices, [3, 7, 0.6]);
  assert.equal((await refreshXaiPrices({ key: "", fetch: fakeFetch(xaiList(1)) })).ok, false, "no server key: nothing asked");
  // An unknown model still counts at the cautious estimate.
  const e = costEstimate("some-unknown-model", { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 0 });
  assert.equal(e.status, "unknown");
  assert.ok(e.estimate >= 5);
});

test("a server pointed at another address for xAI keeps neither the built-in nor the refreshed price", async () => {
  process.env.XAI_BASE_URL = "https://proxy.example.com/v1";
  try {
    assert.equal((await refreshXaiPrices({ key: "xai-test", fetch: fakeFetch(xaiList(30000)) })).ok, false);
    assert.equal(priceInfo("grok-4.7"), null);
  } finally { delete process.env.XAI_BASE_URL; }
});
