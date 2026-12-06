import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { approvalHandler } from "./crm-approval-bridge.mjs";
import { createDeviceSessions } from "./crm-approval-device.mjs";

const owner = "user-fixture-owner";
const origin = "https://sklubot.sklubs.fr";
const session = "sklubs_local_session=" + "a".repeat(64);
const deviceSecret = "c".repeat(64);
const binding = "d".repeat(64);
const id = "11b84dea-a104-4e50-8df0-60721dc72971";
const brand = "1114a693-45e3-4f20-a2ec-5acdfae29d90";

async function setup(t, options = {}) {
  const calls = [];
  const proposal = { id, action: "client_request", brand_id: brand, status: "pending", title: "Demande CRM",
    payload: { brandId: brand, channel: "autre", requestType: "autre", summary: "Demande fictive", ...options.payload } };
  const server = createServer(approvalHandler({
    ownerId: owner,
    charleyId: "user-fixture-charley",
    deviceSecret,
    async fetchCrm(url, config) {
      const endpoint = url.pathname;
      calls.push({ endpoint, ...config });
      assert.equal(config.headers.cookie, session);
      assert.equal(config.headers.host, "os.sklubs.fr");
      if (endpoint === "/api/session") {
        return options.revoked ? Response.json({}, { status: 401 }) : Response.json({ user: { id: options.user ?? owner } });
      }
      if (endpoint === "/api/records/brands/" + brand) return Response.json({ id: brand, name: "Client fictif" });
      if (endpoint === "/api/money/movements") {
        assert.equal(config.headers["idempotency-key"], id);
        assert.equal(config.headers.origin, "https://os.sklubs.fr");
        return Response.json({ id: brand });
      }
      assert.equal(endpoint, "/api/ai-access");
      if (config.method === "GET") return Response.json({ proposals: [
        proposal, { ...proposal, id: "99984dea-a104-4e50-8df0-60721dc72971", action: "price_quote" },
      ], tokens: [{ name: "Do not forward CRM token metadata" }] });
      assert.equal(config.headers.origin, "https://os.sklubs.fr");
      assert.deepEqual(JSON.parse(config.body), { action: "decide", id, decision: "accepted", note: "Validation humaine depuis Sklubot" });
      proposal.status = "accepted";
      return Response.json({ id, status: "accepted", result: { clientRequestId: "private-result" } });
    },
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = "http://127.0.0.1:" + server.address().port + "/api/integrations/sklubot/approvals";
  const request = (method, body, headers = { origin, cookie: session }, query = "") => fetch(url + query, {
    method, headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { calls, request, proposal };
}

test("lists only pending customer requests and applies exactly the preview selected by the owner", async (t) => {
  const { calls, request, proposal } = await setup(t);
  const preflight = await request("OPTIONS", null, { origin });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
  assert.deepEqual(calls, []);
  const res = await request("GET");
  const list = await res.json();
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].client, "Client fictif");
  assert.equal(list.items[0].canApprove, true);
  assert.ok(!JSON.stringify(list).includes("token metadata"));
  assert.equal(proposal.status, "pending");
  const accept = { id, version: list.items[0].version, confirmed: true };
  const result = await request("POST", accept);
  assert.deepEqual(await result.json(), { status: "accepted" });
  assert.equal((await request("POST", accept)).status, 409);
  assert.equal(calls.filter(call => call.method === "POST").length, 1);
});

test("rejects foreign origins, missing sessions and another signed-in CRM account", async (t) => {
  const { request, calls } = await setup(t, { user: "another-user" });
  assert.equal((await request("GET", null, { origin: "https://unrelated.example", cookie: session })).status, 403);
  assert.equal((await request("GET", null, { origin })).status, 401);
  assert.deepEqual(calls, []);
  assert.equal((await request("GET")).status, 403);
  assert.ok(calls.every(call => call.endpoint === "/api/session"));
});

test("requires explicit confirmation and a fresh preview, and keeps composite requests read-only", async (t) => {
  const { request, calls, proposal } = await setup(t);
  const [item] = (await (await request("GET")).json()).items;
  assert.equal((await request("POST", { id, version: item.version, confirmed: false })).status, 400);
  proposal.payload.summary = "Texte changé";
  assert.equal((await request("POST", { id, version: item.version, confirmed: true })).status, 409);
  proposal.payload.projectDraft = { title: "Projet associé" };
  const [composite] = (await (await request("GET")).json()).items;
  assert.equal(composite.canApprove, false);
  assert.equal((await request("POST", { id, version: composite.version, confirmed: true })).status, 403);
  assert.equal(calls.filter(call => call.method === "POST").length, 0);
});

test("the private transport preserves the public Host validated by the CRM", async (t) => {
  let upstreamHost;
  const crm = createServer((req, res) => {
    upstreamHost = req.headers.host;
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end("{}");
  });
  await new Promise(resolve => crm.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => crm.close(resolve)));
  const bridge = createServer(approvalHandler({ ownerId: owner, upstream: "http://127.0.0.1:" + crm.address().port }));
  await new Promise(resolve => bridge.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => bridge.close(resolve)));
  const url = "http://127.0.0.1:" + bridge.address().port + "/api/integrations/sklubot/approvals";
  const result = await fetch(url, { headers: { origin, cookie: session } });
  assert.equal(result.status, 401);
  assert.equal(upstreamHost, "os.sklubs.fr");
});

test("pairs an existing CRM session with exactly one authenticated Sklubot session", async (t) => {
  const options = {};
  const { request, calls } = await setup(t, options);
  const service = { authorization: "Bearer " + deviceSecret, "x-sklubot-session-binding": binding };
  assert.equal((await request("POST", null, { origin }, "?mode=start")).status, 403);
  assert.equal((await request("GET", null, service, "?mode=device")).status, 401);
  const start = await request("POST", null, service, "?mode=start");
  const { code } = await start.json();
  assert.match(code, /^[a-f0-9]{64}$/);
  const pairPage = await request("GET", null, {}, "?mode=link");
  assert.equal(pairPage.status, 200);
  assert.match(await pairPage.text(), /Session CRM pour Sklubot/);
  assert.equal((await request("POST", { code }, { origin, cookie: session }, "?mode=link")).status, 403);
  assert.equal((await request("POST", { code }, { origin: "https://os.sklubs.fr", cookie: session }, "?mode=link")).status, 200);
  assert.equal((await request("POST", { code }, { origin: "https://os.sklubs.fr", cookie: session }, "?mode=link")).status, 409);
  assert.equal((await request("GET", null, { ...service, "x-sklubot-session-binding": "e".repeat(64) }, "?mode=device")).status, 401);
  const before = await request("GET", null, service, "?mode=device");
  const [item] = (await before.json()).items;
  assert.equal(item.canApprove, true);
  const approved = await request("POST", { id, version: item.version, confirmed: true }, service, "?mode=device");
  assert.deepEqual(await approved.json(), { status: "accepted" });
  assert.equal(calls.filter(call => call.method === "POST").length, 1);
  options.revoked = true;
  assert.equal((await request("GET", null, service, "?mode=device")).status, 401);
  options.revoked = false;
  assert.equal((await request("GET", null, service, "?mode=device")).status, 401);
});

test("the two CRM identities cannot take over one another's pairing; only the paired operation can record", async (t) => {
  const options = {};
  const { request, calls } = await setup(t, options);
  const service = { authorization: "Bearer " + deviceSecret, "x-sklubot-session-binding": binding };
  const charley = { ...service, "x-sklubot-crm-account": "charley" };
  const { code } = await (await request("POST", null, charley, "?mode=start")).json();
  const browser = { origin: "https://os.sklubs.fr", cookie: session };
  assert.equal((await request("POST", { code }, browser, "?mode=link")).status, 403);
  options.user = "user-fixture-charley";
  assert.equal((await request("POST", { code }, browser, "?mode=link")).status, 200);
  assert.equal((await request("GET", null, service, "?mode=device")).status, 401);
  assert.equal((await request("GET", null, charley, "?mode=device")).status, 200);
  const draft = { kind: "money_record", payload: { amount: "12.50" }, key: id, confirmed: true };
  assert.equal((await request("POST", draft, browser, "?view=operation")).status, 403);
  assert.equal((await request("POST", { ...draft, confirmed: false }, charley, "?mode=device&view=operation")).status, 400);
  assert.equal(calls.filter(call => call.method === "POST").length, 0);
  assert.deepEqual(await (await request("POST", draft, charley, "?mode=device&view=operation")).json(), { status: "saved" });
  assert.equal(calls.filter(call => call.endpoint === "/api/money/movements").length, 1);
});

test("a paired CRM session survives a restart for thirty days, sealed on disk", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "crm-pairing-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const state = join(folder, "paired.bin");
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 6) });
  const key = "owner:" + binding;
  const first = createDeviceSessions(deviceSecret, state);
  assert.equal(first.link(first.start(key), session), true);
  assert.equal(readFileSync(state).includes(session.slice(-64)), false);
  assert.equal(createDeviceSessions(deviceSecret, state).get(key), session);
  assert.equal(createDeviceSessions("e".repeat(64), state).get(key), undefined);
  t.mock.timers.tick(29 * 24 * 60 * 60_000);
  assert.equal(createDeviceSessions(deviceSecret, state).get(key), session);
  t.mock.timers.tick(24 * 60 * 60_000 + 1);
  assert.equal(createDeviceSessions(deviceSecret, state).get(key), undefined);
  t.mock.timers.reset();
  const second = createDeviceSessions(deviceSecret, state);
  assert.equal(second.link(second.start(key), session), true);
  second.clear(key);
  assert.equal(createDeviceSessions(deviceSecret, state).get(key), undefined);
});
