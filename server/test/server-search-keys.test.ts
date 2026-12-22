import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Hosted mode: the searches made with the server's own keys (X, xAI, Brave) are counted for the account that asks and
// stop with its plan; an account's own key is its own business (server/src/xsearch.ts, providers.ts).
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-server-search-"));
let asked: string[] = [], xStatus = 200, silent = false;
const fake = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    asked.push(`${req.url!.split("?")[0]} ${req.headers.authorization ?? req.headers["x-subscription-token"]}`);
    if (silent) return void req.socket.destroy();
    const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url!.startsWith("/2/tweets")) return void json(xStatus, { data: [{ id: "1", text: "hello", author_id: "7", created_at: "2026-12-01T10:00:00Z" }], includes: { users: [{ id: "7", username: "ada" }] } });
    if (req.url!.startsWith("/res/v1/web/search")) return void json(200, { web: { results: [{ title: "A", url: "https://example.org/a", description: "a" }] } });
    if (req.url!.startsWith("/search")) return void json(200, { results: [{ title: "Free", url: "https://example.org/free", content: "f" }] });
    json(404, {});
  });
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
const BASE = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
process.env.DATA_DIR = dir;
Object.assign(process.env, { SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", ALLOW_PRIVATE_FETCH: "1",
  HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test", X_BEARER_TOKEN: "server-x-token-0123456789", X_API_BASE_URL: BASE, BRAVE_API_KEY: "server-brave", BRAVE_API_URL: BASE, SEARXNG_URL: BASE });
for (const k of ["OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[k];

const { q, db } = await import("../src/db.js");
await import("../src/routes.js");
const hosted = await import("../src/hosted.js");
const { setPersonalX, xSearch, xSearchProvider } = await import("../src/xsearch.js");
const { runChain, searchProviders } = await import("../src/providers.js");
const { bots, users } = await import("../src/store.js");
after(() => { fake.closeAllConnections(); fake.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });

users.create("owner@example.invalid", "Owner", "fixture-hash");
let n = 0;
function customer(plan = "included") {
  const u = users.create(`customer${++n}@example.invalid`, `Customer ${n}`, "fixture-hash");
  hosted.subscriptions.start(u.id, plan);
  hosted.subscriptions.update(u.id, { status: "active" });
  asked = []; xStatus = 200; silent = false;
  return { id: u.id, bot: bots.create(u.id, { name: "Milo", autonomy: "auto" }) };
}
const spendAll = (userId: string) => q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd, price_status, payer) VALUES (?, '', ?, 'x', 0, 0, 0, 100, 'priced', 'operator')", userId, Date.now());
const lines = (userId: string) => q.all<{ model: string; payer: string; usd: number }>("SELECT model, payer, cost_usd + est_cost_usd AS usd FROM usage WHERE user_id = ? ORDER BY id", userId);
const search = (c: ReturnType<typeof customer>, query: string) => xSearch({ query }, AbortSignal.timeout(10_000), c.id, c.bot.id);

test("X search on the server's key is counted at the operator's estimate, and not twice for the same request", async () => {
  const c = customer();
  assert.equal((await search(c, "news")).posts.length, 1);
  const estimate = hosted.hostedSettings.get().estimates.xSearchUsd;
  assert.ok(estimate > 0);
  assert.deepEqual(lines(c.id).map((l) => [l.model, l.payer, l.usd]), [["x_search:x", "operator", estimate]]);
  assert.equal((await search(c, "news")).posts[0].author, "ada");
  assert.equal(asked.length, 1, "the same request a moment later gets the same answer");
  assert.equal(lines(c.id).length, 1);
  hosted.hostedSettings.save({ estimates: { xSearchUsd: 0.5, webSearchUsd: 0.25 } }, "test");
  await search(c, "other");
  assert.equal(lines(c.id).at(-1)!.usd, 0.5, "the operator's own estimate");
});

test("X search stops with the budget, is not offered on a bring-your-own-key plan, and costs nothing when refused", async () => {
  const c = customer();
  xStatus = 429;
  await assert.rejects(search(c, "news"), /429/);
  assert.equal(q.get<{ status: string }>("SELECT status FROM tool_spend WHERE user_id = ?", c.id)!.status, "released");
  assert.equal(lines(c.id).length, 0);
  silent = true;
  await assert.rejects(search(c, "cut"));
  assert.equal(q.get<{ status: string }>("SELECT status FROM tool_spend WHERE user_id = ? ORDER BY rowid DESC", c.id)!.status, "uncertain", "an unknown outcome stays counted");
  silent = false; xStatus = 200; asked = [];
  spendAll(c.id);
  await assert.rejects(search(c, "again"), /budget/i);
  assert.equal(asked.length, 0);
  const own = customer("byok");
  assert.equal(xSearchProvider(own.id), null);
  await assert.rejects(search(own, "news"));
  assert.equal(asked.length, 0);
});

test("an account's own X token is never counted nor stopped", async () => {
  const c = customer("byok");
  setPersonalX(c.id, "personal-x-token-0123456789");
  spendAll(c.id);
  assert.equal((await search(c, "news")).posts.length, 1);
  assert.deepEqual(asked, ["/2/tweets/search/recent Bearer personal-x-token-0123456789"]);
  assert.equal(lines(c.id).length, 1, "only the line of this test");
});

test("the server's Brave key: counted, and the chain goes on to the free search when the plan stops it", async () => {
  const c = customer(), go = (x: ReturnType<typeof customer>) => runChain("search_web", searchProviders(), { query: "news" }, { bot: x.bot });
  assert.equal((await go(c)).servedBy, "Brave");
  assert.deepEqual(lines(c.id).map((l) => [l.model, l.payer, l.usd]), [["search:brave", "operator", hosted.hostedSettings.get().estimates.webSearchUsd]]);
  spendAll(c.id);
  assert.equal((await go(c)).servedBy, "SearXNG");
  const own = customer("byok");
  assert.equal((await go(own)).servedBy, "SearXNG");
  assert.ok(asked.every((a) => !a.includes("server-brave")));
  assert.equal(lines(own.id).length, 0);
});
