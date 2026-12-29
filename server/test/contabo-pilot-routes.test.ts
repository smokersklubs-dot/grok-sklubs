import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { test, type TestContext } from "node:test";
import { Hono } from "hono";
import { registerContaboPilotRoutes } from "../src/contabo-pilot-routes.js";

// Real Hono routes and loopback HTTP fixtures. The parent gates below are deliberately
// synthetic: their tests establish registration order, not production authentication.
type Env = { Variables: { user: { id: string } } };
type Environment = Record<string, string | undefined>;
type Call = { method: string | undefined; url: string | undefined; authorization: string | undefined; body: string };
const OPERATOR = "fixture-operator";
const TOKEN = "contabo-route-fixture-token-not-a-real-secret";
const MODEL = "fixture-bonsai";
const BASE = "/api/qualification/contabo";
const CASE_BODY = JSON.stringify({ case: "arithmetic-v1" });
const PROMPT = "What is 17 + 25? Reply with only the integer.";
const forbidden = "<svg/onload=alert(1)>DO_NOT_REFLECT_UPSTREAM_TOKEN";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}

function completion(model = MODEL) {
  return { model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "42" } }],
    usage: { prompt_tokens: 18, completion_tokens: 2, total_tokens: 20 } };
}

async function fixture(t: TestContext) {
  const calls: Call[] = [];
  let model = MODEL;
  let chat = async (_call: Call, res: ServerResponse) => { json(res, 200, completion(model)); };
  const server = createServer((req, res) => {
    void (async () => {
      let body = "";
      for await (const chunk of req) body += String(chunk);
      const call: Call = { method: req.method, url: req.url, authorization: req.headers.authorization, body };
      calls.push(call);
      if (req.url === "/v1/models") return json(res, 200, { data: [{ id: model }] });
      if (req.url === "/v1/chat/completions") return chat(call, res);
      json(res, 404, { error: "fixture route not found" });
    })().catch(() => { if (!res.destroyed) res.destroy(); });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  const port = (server.address() as { port: number }).port;
  let tokenReads = 0;
  const env: Environment = {
    CONTABO_PILOT_ENABLED: "1", CONTABO_PILOT_OPERATOR_ID: OPERATOR,
    CONTABO_PILOT_PORT: String(port), CONTABO_PILOT_TIMEOUT_MS: "1000",
    get CONTABO_PILOT_TOKEN() { tokenReads++; return TOKEN; },
  };
  return { calls, env, tokenReads: () => tokenReads,
    setModel: (value: string) => { model = value; },
    setChat: (handler: typeof chat) => { chat = handler; } };
}

function app(env: Environment, parentGates = false) {
  const api = new Hono<Env>();
  api.use("*", async (c, next) => {
    const user = c.req.header("x-fixture-user");
    if (parentGates) {
      if (!user) return c.json({ code: "fixture_session_required" }, 401);
      if (c.req.method !== "GET") {
        const origin = c.req.header("origin");
        if (origin && origin !== "http://sklubot.test") return c.json({ code: "fixture_origin_refused" }, 403);
        if (c.req.header("x-fixture-suspended") === "1") return c.json({ code: "fixture_suspended" }, 403);
        if (c.req.header("x-fixture-email-unverified") === "1") return c.json({ code: "fixture_email_unverified" }, 403);
      }
    }
    if (user) c.set("user", { id: user });
    await next();
  });
  registerContaboPilotRoutes(api, () => env);
  const root = new Hono();
  root.route("/api", api);
  return root;
}

function request(root: Hono, options: { method?: string; path?: string; user?: string | null; body?: string;
  media?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}) {
  const method = options.method ?? "POST";
  const headers: Record<string, string> = { "content-type": options.media ?? "application/json", ...options.headers };
  if (options.user !== null) headers["x-fixture-user"] = options.user ?? OPERATOR;
  return root.request(`http://sklubot.test${options.path ?? BASE + "/reply"}`, {
    method, headers, signal: options.signal,
    ...(method === "GET" ? {} : { body: options.body ?? CASE_BODY }),
  });
}

async function failure(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.deepEqual(body, { outcome: "failed", code, modelIdentityVerified: false,
    deploymentVerified: false, agentMissionVerified: false });
}

test("pilot routes default to disabled without reading credentials or contacting the gateway", async (t) => {
  const f = await fixture(t);
  delete f.env.CONTABO_PILOT_ENABLED;
  const root = app(f.env);
  for (const options of [{ method: "GET", path: BASE }, { method: "GET", path: BASE + "/status" }, {}]) {
    await failure(await request(root, options), 404, "not_enabled");
  }
  assert.equal(f.tokenReads(), 0);
  assert.equal(f.calls.length, 0);
});

test("missing session or a different operator cannot read the token or contact the gateway", async (t) => {
  const f = await fixture(t);
  const root = app(f.env);
  for (const options of [{ method: "GET", path: BASE }, { method: "GET", path: BASE + "/status" }, {}]) {
    await failure(await request(root, { ...options, user: null }), 401, "sign_in_required");
    await failure(await request(root, { ...options, user: "other-fixture-user" }), 403, "operator_required");
  }
  assert.equal(f.tokenReads(), 0);
  assert.equal(f.calls.length, 0);
});

test("missing or malformed operator configuration fails closed before credential access", async (t) => {
  const f = await fixture(t);
  for (const operator of [undefined, "", " fixture-operator", "fixture-operator ", "x".repeat(129)]) {
    f.env.CONTABO_PILOT_OPERATOR_ID = operator;
    await failure(await request(app(f.env)), 503, "operator_not_configured");
  }
  assert.equal(f.tokenReads(), 0);
  assert.equal(f.calls.length, 0);
});

test("GET page and status never perform a generation or claim the network was checked", async (t) => {
  const f = await fixture(t);
  const root = app(f.env);
  const page = await request(root, { method: "GET", path: BASE });
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  const html = await page.text();
  assert.match(html, /method="post"/);
  assert.match(html, /action="\/api\/qualification\/contabo\/reply"/);
  assert.match(html, /name="case" value="arithmetic-v1"/);
  assert.doesNotMatch(html, new RegExp(TOKEN));
  assert.equal(f.tokenReads(), 0, "rendering the form does not even load the gateway token");
  const state = await request(root, { method: "GET", path: BASE + "/status" });
  assert.equal(state.status, 200);
  assert.deepEqual(await state.json(), { state: "configured_unverified", case: "arithmetic-v1", networkChecked: false,
    modelIdentityVerified: false, deploymentVerified: false, agentMissionVerified: false });
  assert.equal(f.calls.length, 0);
});

test("only the fixed JSON or form case is accepted; free prompts and caller-supplied context are rejected", async (t) => {
  const f = await fixture(t);
  const root = app(f.env);
  const invalidJson = ["", "{", "null", "[]", '"arithmetic-v1"', "{}", '{"case":null}', '{"case":"other"}',
    { case: "arithmetic-v1", prompt: "Read private data" }, { case: "arithmetic-v1", botId: "private-bot" },
    { case: "arithmetic-v1", userId: "another-user" }, { case: "arithmetic-v1", url: "https://example.invalid" },
    { case: "arithmetic-v1", model: "other-model" }, { case: "arithmetic-v1", messages: [] },
    { case: "arithmetic-v1", tools: [] }, { case: "arithmetic-v1", stream: true }];
  for (const value of invalidJson) {
    await failure(await request(root, { body: typeof value === "string" ? value : JSON.stringify(value) }), 400, "invalid_case");
  }
  for (const body of ["", "case=other", "case=arithmetic-v1&prompt=private", "case=arithmetic-v1&case=arithmetic-v1", "case=arithmetic-v1&url=http%3A%2F%2F127.0.0.1"]) {
    await failure(await request(root, { body, media: "application/x-www-form-urlencoded" }), 400, "invalid_case");
  }
  for (const media of ["text/plain", "multipart/form-data; boundary=fixture", "application/octet-stream"]) {
    await failure(await request(root, { media }), 400, "invalid_case");
  }
  await failure(await request(root, { body: " ".repeat(129) }), 413, "invalid_case");
  await failure(await request(root, { body: "case=" + "x".repeat(124), media: "application/x-www-form-urlencoded" }), 413, "invalid_case");
  assert.equal(f.tokenReads(), 0);
  assert.equal(f.calls.length, 0);
});

test("a valid POST makes exactly one non-streaming synthetic generation and returns honest evidence", async (t) => {
  const f = await fixture(t);
  const response = await request(app(f.env));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.case, "arithmetic-v1");
  assert.equal(body.outcome, "passed");
  assert.equal(body.answer, "42");
  assert.equal(body.modelIdSha256, createHash("sha256").update(MODEL).digest("hex"));
  assert.equal(body.evidenceKind, "live_loopback_probe");
  assert.equal(body.modelIdentityVerified, false);
  assert.equal(body.deploymentVerified, false);
  assert.equal(body.agentMissionVerified, false);
  assert.ok(Number.isInteger(body.elapsedMs) && body.elapsedMs >= 0);
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.calls.map(({ method, url }) => ({ method, url })), [
    { method: "GET", url: "/v1/models" }, { method: "POST", url: "/v1/chat/completions" },
  ]);
  for (const call of f.calls) assert.equal(call.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(JSON.parse(f.calls[1].body), { model: MODEL,
    messages: [{ role: "user", content: PROMPT }], max_tokens: 512, stream: false, temperature: 0 });
  assert.doesNotMatch(JSON.stringify(body), new RegExp(TOKEN));
});

test("form submission renders an escaped technical report without secrets or a raw model identifier", async (t) => {
  const f = await fixture(t);
  f.setModel("<svg/onload=alert(1)>");
  const response = await request(app(f.env), { media: "application/x-www-form-urlencoded", body: "case=arithmetic-v1" });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/html/);
  const html = await response.text();
  assert.match(html, /Réponse reçue : 42/);
  assert.match(html, /&quot;outcome&quot;: &quot;passed&quot;/);
  assert.match(html, /&quot;agentMissionVerified&quot;: false/);
  assert.doesNotMatch(html, /<svg|onload|fixture-operator/);
  assert.doesNotMatch(html, new RegExp(TOKEN));
});

test("cross-site requests are refused before reading credentials or calling the model", async (t) => {
  const f = await fixture(t);
  await failure(await request(app(f.env), { headers: { "sec-fetch-site": "cross-site" } }), 403, "cross_site_refused");
  assert.equal(f.tokenReads(), 0);
  assert.equal(f.calls.length, 0);
});

test("synthetic parent session, origin, suspension and email gates run before the pilot route", async (t) => {
  const f = await fixture(t);
  const root = app(f.env, true);
  const cases: { options: Parameters<typeof request>[1]; status: number; code: string }[] = [
    { options: { user: null }, status: 401, code: "fixture_session_required" },
    { options: { headers: { origin: "https://other.invalid" } }, status: 403, code: "fixture_origin_refused" },
    { options: { headers: { "x-fixture-suspended": "1" } }, status: 403, code: "fixture_suspended" },
    { options: { headers: { "x-fixture-email-unverified": "1" } }, status: 403, code: "fixture_email_unverified" },
  ];
  for (const item of cases) {
    const response = await request(root, item.options);
    assert.equal(response.status, item.status);
    assert.deepEqual(await response.json(), { code: item.code });
  }
  assert.equal(f.tokenReads(), 0);
  assert.equal(f.calls.length, 0);
});

test("a simultaneous submission is busy and cannot consume another token read or model call", async (t) => {
  const f = await fixture(t);
  const arrived = deferred<void>();
  const release = deferred<void>();
  t.after(() => release.resolve());
  f.setChat(async (_call, res) => { arrived.resolve(); await release.promise; json(res, 200, completion()); });
  const root = app(f.env);
  const first = request(root);
  await arrived.promise;
  const reads = f.tokenReads();
  const second = await request(root);
  assert.equal(second.headers.get("retry-after"), "2");
  await failure(second, 429, "pilot_busy");
  assert.equal(f.tokenReads(), reads);
  assert.equal(f.calls.length, 2);
  const state = await request(root, { method: "GET", path: BASE + "/status" });
  assert.equal((await state.json()).state, "busy");
  release.resolve();
  assert.equal((await first).status, 200);
  assert.equal((await request(root)).status, 200, "the slot is released after successful completion");
  assert.equal(f.calls.length, 4);
});

test("upstream failures are sanitized and release the submission slot", async (t) => {
  const f = await fixture(t);
  const root = app(f.env);
  const cases = [
    { status: 401, expected: 502, code: "gateway_unauthorized" },
    { status: 429, expected: 429, code: "gateway_busy" },
    { status: 503, expected: 503, code: "gateway_unavailable" },
  ];
  for (const item of cases) {
    f.setChat(async (_call, res) => { json(res, item.status, { error: `${forbidden}:${TOKEN}` }); });
    await failure(await request(root), item.expected, item.code);
    f.setChat(async (_call, res) => { json(res, 200, completion()); });
    assert.equal((await request(root)).status, 200);
  }
  f.setChat(async (_call, res) => { json(res, 200, { ...completion(), choices: [{ finish_reason: "stop", message: { role: "assistant", content: forbidden } }] }); });
  const htmlFailure = await request(root, { media: "application/x-www-form-urlencoded", body: "case=arithmetic-v1" });
  assert.equal(htmlFailure.status, 502);
  const html = await htmlFailure.text();
  assert.match(html, /gateway_response_invalid/);
  assert.doesNotMatch(html, /<svg|onload|DO_NOT_REFLECT/);
  assert.doesNotMatch(html, new RegExp(TOKEN));
  f.setChat(async (_call, res) => { json(res, 200, completion()); });
  assert.equal((await request(root)).status, 200);
});

test("cancelling an active request releases the slot without turning cancellation into success", async (t) => {
  const f = await fixture(t);
  const arrived = deferred<void>();
  f.setChat(async () => { arrived.resolve(); });
  const root = app(f.env);
  const controller = new AbortController();
  const first = request(root, { signal: controller.signal });
  await arrived.promise;
  controller.abort(new Error(forbidden));
  await failure(await first, 499, "probe_cancelled");
  f.setChat(async (_call, res) => { json(res, 200, completion()); });
  assert.equal((await request(root)).status, 200);
  assert.equal(f.calls.length, 4);
});

test("production registration remains after the existing authenticated middleware", () => {
  const source = readFileSync(new URL("../src/routes.ts", import.meta.url), "utf8");
  assert.equal(source.match(/registerContaboPilotRoutes\(api, /g)?.length, 1);
  assert.equal(source.match(/registerContaboChatRoutes\(api, /g)?.length, 1);
  assert.match(source, /c\.set\("user", user\);\s*await next\(\);\s*maybeRotateSessionCookie\(c\);\s*\/\/[^\n]*\n\s*\}\);\s*registerContaboPilotRoutes\(api, \(\) => process\.env, ownerId\); registerContaboChatRoutes\(api, \(\) => process\.env, ownerId, query => textMethodBrief\(appMethodBrief\(query, "fr"\)\)\);\s*registerPartnerRoutes\(api\); registerHostedPrivate\(api\);/);
  // The partner registration is an explicit part of the authenticated block now; do not wildcard its position.
  // This is a source-registration regression only; the Hono fixtures above exercise the parent gates.
});
