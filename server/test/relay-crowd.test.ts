import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, test } from "node:test";
import { WebSocket } from "ws";

/**
 * Many connections at the relay's door (relay.ts): computers and phones already linked always come back, people behind
 * the same address each get their code, and nobody can keep the places for himself. Real server, real upgrade handler,
 * behind a reverse proxy as in production (TRUST_PROXY=1): each visitor's address comes in the proxy's headers.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-relay-crowd-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "http://127.0.0.1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.TRUST_PROXY = "1";

const { api } = await import("../src/routes.js");
const relay = await import("../src/relay.js");
const { addressBlock } = await import("../src/net.js");
const { attachLiveScreens } = await import("../src/vnc.js");
const { q } = await import("../src/db.js");
const { sha256 } = await import("../src/store.js");
const { serve } = await import("@hono/node-server");
const { Hono } = await import("hono");

const app = new Hono();
app.route("/api", api);
const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }) as unknown as import("node:http").Server;
await new Promise<void>((r) => (server.listening ? r() : server.once("listening", () => r())));
attachLiveScreens(server, [relay.relayUpgrade]);
const WS = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/relay/connect`;
after(() => { relay.closeAllRelays(); server.closeAllConnections?.(); server.close(); });

const until = async (probe: () => unknown, label: string, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (probe()) return; await new Promise((r) => setTimeout(r, 20)); }
  throw new Error(`timed out waiting for ${label}`);
};

interface Visitor { ws: WebSocket; types: string[]; closed: { code: number; reason: string } | null }
const everyone: Visitor[] = [];
afterEach(async () => {
  for (const v of everyone) v.ws.terminate();
  await until(() => everyone.every((v) => v.ws.readyState === v.ws.CLOSED), "sockets closed");
  everyone.length = 0;
  await new Promise((r) => setTimeout(r, 100)); // the server's side of the same closings
});

/** One connection from `address` (as the proxy reports it), silent until `hello`. */
async function arrive(address: string, headers: Record<string, string> = {}): Promise<Visitor> {
  const v: Visitor = { ws: new WebSocket(WS, { headers: { "x-forwarded-for": address, ...headers } }), types: [], closed: null };
  everyone.push(v);
  v.ws.on("message", (d) => { v.types.push(JSON.parse(String(d)).type); });
  v.ws.on("close", (code, reason) => { v.closed = { code, reason: String(reason) }; });
  v.ws.on("error", () => {});
  await new Promise<void>((resolve, reject) => { v.ws.once("open", () => resolve()); v.ws.once("error", reject); });
  return v;
}
const hello = (v: Visitor, auth: { deviceId: string; token: string } | null) => v.ws.send(JSON.stringify({
  type: "hello", v: 1, auth, app: { name: "sklubot-relais", version: "1.2.0" }, device: { name: "pc", platform: "win32", arch: "x64", osRelease: "10" },
  capabilities: [], screen: { width: 1280, height: 800 }, state: { locked: false },
}));
const settled = (vs: Visitor[]) => until(() => vs.every((v) => v.types.length || v.closed), "an answer for everyone");
const got = (vs: Visitor[], type: string) => vs.filter((v) => v.types.includes(type) && !v.closed).length;

const signup = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "lea@example.com", name: "Léa", password: "mot-de-passe-test" }) });
const userId = (await signup.json() as { user: { id: string } }).user.id;
let made = 0;
/** A computer linked earlier, with its token. */
function linked() {
  const deviceId = `dev_crowd${++made}`, token = `token-of-a-linked-computer-${made}`, t = Date.now();
  q.run("INSERT INTO relay_devices (id, user_id, name, platform, arch, os_release, app_version, kind, token_hash, rotated_at, created_at, last_seen_at) VALUES (?, ?, 'pc', 'win32', 'x64', '10', '1.2.0', 'computer', ?, ?, ?, ?)", deviceId, userId, sha256(token), t, t, t);
  return { deviceId, token };
}

/** `n` connections from the addresses of one IPv6 line; `talk`: they ask for a code, else they stay silent. */
async function oneLine(n: number, talk: boolean): Promise<Visitor[]> {
  const vs: Visitor[] = [];
  for (let i = 0; i < n; i += 50) vs.push(...await Promise.all(Array.from({ length: Math.min(50, n - i) }, (_, k) => arrive(`2001:db8:1:1::${(i + k + 1).toString(16)}`))));
  if (talk) for (const v of vs) hello(v, null);
  return vs;
}

for (const talk of [true, false]) {
  test(`every waiting place taken from one line (${talk ? "codes nobody types" : "silent"}): a linked computer comes back, a new one gets its code`, async () => {
    await oneLine(505, talk);
    await new Promise((r) => setTimeout(r, 300));
    const known = await arrive("198.51.100.7");
    hello(known, linked());
    const fresh = await arrive("198.51.100.8");
    hello(fresh, null);
    await settled([known, fresh]);
    assert.equal(got([known], "welcome"), 1, `linked computer: ${JSON.stringify(known.closed)}`);
    assert.equal(got([fresh], "pair.code"), 1, `new computer: ${JSON.stringify(fresh.closed)}`);
  });
}

test("forty people behind the same address: each new computer gets its code, each linked one comes back at once", async () => {
  const fresh = await Promise.all(Array.from({ length: 40 }, () => arrive("203.0.113.9")));
  for (const v of fresh) hello(v, null);
  await settled(fresh);
  assert.equal(got(fresh, "pair.code"), 40);
  // The server restarted: all of them reconnect in the same instant, before any has said who it is.
  const back = await Promise.all(Array.from({ length: 40 }, () => arrive("203.0.113.9")));
  for (const v of back) hello(v, linked());
  await settled(back);
  assert.equal(got(back, "welcome"), 40);
  assert.equal(got(fresh, "pair.code"), 40, "nobody lost its code meanwhile");
});

test("the addresses of one IPv6 line count as one, and a line that opens many gives back its own oldest", async () => {
  const line = await oneLine(150, true);
  await settled(line);
  await until(() => line.filter((v) => !v.closed).length === relay.ROOM.perAddress, "the line kept to its share");
  assert.ok(line[0].closed && !line.at(-1)!.closed, "the oldest left, the newest stayed");
  assert.equal(line[0].closed!.code, 1013);
  // Many lines of one network: when every place is taken, that network gives one back, never somebody else.
  const other = await arrive("198.51.100.20");
  hello(other, null);
  await settled([other]);
  const lines: Visitor[] = [];
  for (let i = 0; i < relay.ROOM.total + 20; i += 40) lines.push(...await Promise.all(Array.from({ length: 40 }, (_, k) => arrive(`2001:db8:2:${(i + k).toString(16)}::1`))));
  for (const v of lines) hello(v, null);
  await settled(lines);
  const late = await arrive("198.51.100.21");
  hello(late, null);
  await settled([late]);
  assert.equal(got([other, late], "pair.code"), 2);
  await until(() => got(everyone, "pair.code") <= relay.ROOM.total, "never more than the total");
});

test("behind Cloudflare and our proxy, visitors are told apart; the header counts for nothing when it does not come from there", async () => {
  // The proxy saw Cloudflare's edge: the visitor's own address is the one Cloudflare gives.
  const n = relay.ROOM.perAddress + 10;
  const visitors = await Promise.all(Array.from({ length: n }, (_, i) => arrive("173.245.48.7", { "cf-connecting-ip": `203.0.113.${i + 1}` })));
  for (const v of visitors) hello(v, null);
  await settled(visitors);
  assert.equal(got(visitors, "pair.code"), n);
  // Straight to the proxy with that header: all counted under the address the proxy saw.
  const direct = await Promise.all(Array.from({ length: n }, (_, i) => arrive("198.51.100.30", { "cf-connecting-ip": `192.0.2.${i + 1}` })));
  for (const v of direct) hello(v, null);
  await settled(direct);
  await until(() => got(direct, "pair.code") === relay.ROOM.perAddress, "one address, one share");
});

test("a pairing nobody finishes gives its place back when its code expires", async () => {
  const keep = relay.ROOM.pairMs;
  assert.equal(keep, 10 * 60_000, "the code itself still lasts 10 minutes");
  relay.ROOM.pairMs = 200;
  try {
    const v = await arrive("198.51.100.40");
    hello(v, null);
    await until(() => v.closed, "closed", 5000);
    assert.deepEqual([v.types, v.closed!.code], [["pair.code"], 4004]);
  } finally { relay.ROOM.pairMs = keep; }
});

test("addressBlock: an IPv4 address is itself, an IPv6 one is its /64 (or a wider prefix), whatever the writing", () => {
  assert.equal(addressBlock("203.0.113.9"), "203.0.113.9");
  assert.equal(addressBlock("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(addressBlock("2001:db8:1:2:3:4:5:6"), addressBlock("2001:0DB8:1:2::9"));
  assert.notEqual(addressBlock("2001:db8:1:2::1"), addressBlock("2001:db8:1:3::1"));
  assert.equal(addressBlock("2001:db8:1:2::1", 48), addressBlock("2001:db8:1:3::1", 48));
  assert.notEqual(addressBlock("::1"), addressBlock("::ffff:cb00:7109"), "forms that hold an IPv4 address stay apart");
  assert.equal(addressBlock("local"), "local");
});
