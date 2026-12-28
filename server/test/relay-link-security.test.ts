import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

/**
 * « Relier cet ordinateur » in one click (companion/src/main/auto-link.js, web/src/lib/desktopRelay.ts): the desktop
 * app asks the person on the computer, gets a one-time code from the server over its own connection, and the signed-in
 * page confirms it with POST /api/relay/pairings. These checks hold that path to the same rules as the typed code:
 * the computer lands in the account whose session confirms it and no other, a code works once, only from our own
 * pages, never from the address, and no token ever shows in an API answer or a URL.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-relay-link-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "http://127.0.0.1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";

const { api } = await import("../src/routes.js");
const { relayUpgrade, closeAllRelays } = await import("../src/relay.js");
const { attachLiveScreens } = await import("../src/vnc.js");
const { serve } = await import("@hono/node-server");
const { Hono } = await import("hono");

const app = new Hono();
app.route("/api", api);
const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }) as unknown as import("node:http").Server;
await new Promise<void>((r) => (server.listening ? r() : server.once("listening", () => r())));
attachLiveScreens(server, [relayUpgrade]);
const WS = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/relay/connect`;
after(() => { closeAllRelays(); server.closeAllConnections?.(); server.close(); });

/** One signed-in browser: its own cookie jar. */
function browser() {
  let cookie = "";
  return {
    get cookie() { return cookie; },
    async call(method: string, url: string, body?: unknown, extra: Record<string, string> = {}) {
      const res = await api.request(url, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const text = await res.text();
      let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, json, text };
    },
  };
}
const until = async <T>(probe: () => T | undefined | null | false, label: string, ms = 10_000): Promise<T> => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = probe(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); }
  throw new Error(`timed out waiting for ${label}`);
};

/** The desktop app's relay as far as pairing goes: hello without credentials, then the server's code. */
async function relayAsking(name: string) {
  const msgs: any[] = [];
  const ws = new WebSocket(WS);
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    msgs.push(m);
    if (m.type === "paired") ws.send(JSON.stringify({ type: "token.ack", deviceId: m.deviceId }));
  });
  ws.on("error", () => {});
  await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
  ws.send(JSON.stringify({
    type: "hello", v: 1, auth: null, app: { name: "sklubot-relais", version: "1.2.0" },
    device: { name, platform: "win32", arch: "x64", osRelease: "10", locale: "fr-FR" },
    capabilities: ["session.start", "session.end", "screen.capture"], screen: { width: 1280, height: 800, scaleFactor: 1 },
    limits: { maxInboundBytes: 262144, maxViewFps: 5 }, state: { locked: false },
  }));
  const code = (await until(() => msgs.find((m) => m.type === "pair.code"), "pair.code")).code as string;
  return { ws, msgs, code, close: () => { try { ws.terminate(); } catch { /* gone */ } } };
}

const lea = browser();
const max = browser();
let leaId = "";

test("setup: two accounts, each signed in in its own browser", async () => {
  const a = await lea.call("POST", "/auth/signup", { email: "lea@example.com", name: "Léa", password: "mot-de-passe-test", locale: "fr" });
  const b = await max.call("POST", "/auth/signup", { email: "max@example.com", name: "Max", password: "mot-de-passe-test", locale: "fr" });
  assert.equal(a.status, 200, a.text);
  assert.equal(b.status, 200, b.text);
  leaId = a.json.user.id;
});

test("bound to the session: the computer lands in the account that confirms the code, never in another one", async () => {
  const r = await relayAsking("portable-lea");
  const ok = await lea.call("POST", "/relay/pairings", { code: r.code });
  assert.equal(ok.status, 200, ok.text);
  await until(() => r.msgs.find((m) => m.type === "welcome"), "welcome");
  const mine = (await lea.call("GET", "/relay/devices")).json.devices;
  const theirs = (await max.call("GET", "/relay/devices")).json.devices;
  assert.deepEqual(mine.map((d: any) => d.name), ["portable-lea"]);
  assert.deepEqual(theirs, [], "the other account sees nothing");
  // The other account cannot act on it either (parameterised routes, isolation.test.ts covers the rest).
  assert.equal((await max.call("DELETE", `/relay/devices/${mine[0].id}`)).status, 404);
  assert.equal((await max.call("POST", `/relay/devices/${mine[0].id}/stop`)).status, 409);
  r.close();
});

test("single use, across accounts: a code confirmed by one account is refused to another one", async () => {
  const r = await relayAsking("pc-salon");
  assert.equal((await lea.call("POST", "/relay/pairings", { code: r.code })).status, 200);
  const again = await max.call("POST", "/relay/pairings", { code: r.code });
  assert.equal(again.status, 400, "already used");
  assert.ok(!(await max.call("GET", "/relay/devices")).json.devices.length);
  r.close();
});

test("only a signed-in page of this site: no session → 401; another site → 403; the active account changed → 409", async () => {
  const r = await relayAsking("tour-atelier");
  const anon = browser();
  assert.equal((await anon.call("POST", "/relay/pairings", { code: r.code })).status, 401);
  assert.equal((await lea.call("POST", "/relay/pairings", { code: r.code }, { origin: "https://evil.example" })).status, 403);
  // The page believes it is signed in as Léa while the session is Max's (account switched in another tab).
  assert.equal((await max.call("POST", "/relay/pairings", { code: r.code }, { "x-sklubot-account": leaId })).status, 409);
  // None of these used the code up: the right page still links it.
  assert.equal((await lea.call("POST", "/relay/pairings", { code: r.code })).status, 200);
  r.close();
});

test("never from the address: a code in the URL is ignored (only the request body counts)", async () => {
  const r = await relayAsking("imac-bureau");
  const inUrl = await lea.call("POST", `/relay/pairings?code=${encodeURIComponent(r.code)}`, {});
  assert.equal(inUrl.status, 400);
  assert.equal((await lea.call("GET", `/relay/pairings?code=${encodeURIComponent(r.code)}`)).status === 200, false);
  assert.equal((await lea.call("POST", "/relay/pairings", { code: r.code })).status, 200, "the code was not used up by those");
  r.close();
});

test("no token in any answer: the device token goes to the relay only, never to the page or the device list", async () => {
  const r = await relayAsking("portable-max");
  const ok = await max.call("POST", "/relay/pairings", { code: r.code });
  const paired = await until(() => r.msgs.find((m) => m.type === "paired"), "paired");
  assert.ok(paired.token.length >= 16);
  assert.doesNotMatch(ok.text, new RegExp(paired.token), "the pairing answer has no token");
  assert.doesNotMatch(ok.text, /token/i);
  assert.doesNotMatch((await max.call("GET", "/relay/devices")).text, new RegExp(paired.token));
  r.close();
});

test("the code is short-lived: a code is offered for 10 minutes at most", async () => {
  const r = await relayAsking("portable-temps");
  const m = r.msgs.find((x) => x.type === "pair.code");
  const ttl = Date.parse(m.expiresAt) - Date.now();
  assert.ok(ttl > 0 && ttl <= 10 * 60_000, `ttl ${ttl}`);
  r.close();
});

test("the web side keeps codes and tokens out of addresses: the page POSTs the code in the body, the bridge passes no token", () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const lib = readFileSync(path.join(root, "web/src/lib/desktopRelay.ts"), "utf8");
  assert.match(lib, /api<\{ device: RelayDevice \}>\("POST", "\/relay\/pairings", \{ code \}\)/);
  assert.doesNotMatch(lib, /pairings\?|[?&]code=|location\.(href|search|hash)\s*=/);
  const preload = readFileSync(path.join(root, "companion/src/preload/web-preload.js"), "utf8");
  assert.doesNotMatch(preload.slice(preload.indexOf("contextBridge")), /token/i);
});
