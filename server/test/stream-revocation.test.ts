import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";

// A stream opened with a session ends with it: the live events and a bot's live screen check the session (and, for the
// screen, whose bot it is) while they are open. `docker` is a small echo program here: no container is started.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-streams-"));
mkdirSync(path.join(dir, "bin"));
writeFileSync(path.join(dir, "bin", "docker"), '#!/bin/sh\n[ "$1" = exec ] && exec cat\nexit 0\n');
chmodSync(path.join(dir, "bin", "docker"), 0o755);
process.env.PATH = `${path.join(dir, "bin")}:${process.env.PATH}`;
process.env.DATA_DIR = path.join(dir, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
delete process.env.PUBLIC_URL;
delete process.env.AUX_MODEL;

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { emit } = await import("../src/bus.js");
const auth = await import("../src/auth.js");
const { linuxScreen } = await import("../src/linux.js");
const { initComputer } = await import("../src/computer.js");
const { attachLiveScreens } = await import("../src/vnc.js");
if (auth.STREAM_RECHECK) auth.STREAM_RECHECK.ms = 150;
await initComputer();
Object.assign(linuxScreen, { isOpen: () => true, touch: () => undefined });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(probe: () => boolean, label: string) { for (let i = 0; i < 120; i++) { if (probe()) return; await sleep(25); } throw new Error(`timed out waiting for ${label}`); }
const session = (id: string) => `${auth.SESSION_COOKIE}=${auth.createSession(id).token}`;
const revoke = (cookie: string) => auth.dropSession(cookie.split("=")[1]);
const lea = users.create("lea@example.com", "Lea", auth.hashPassword("mot-de-passe-test"), "en");
const other = users.create("other@example.com", "Other", auth.hashPassword("mot-de-passe-test"), "en");
const bot = bots.create(lea.id, { name: "Ada" });

const server = createServer((_q, r) => r.end());
attachLiveScreens(server);
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const port = (server.address() as AddressInfo).port;
after(() => { server.closeAllConnections(); server.close(); setTimeout(() => process.exit(), 200).unref(); });

async function events(cookie: string) {
  const res = await api.request("/events", { headers: { cookie } });
  assert.equal(res.status, 200);
  const s = { got: "", ended: false };
  void (async () => { const r = res.body!.getReader(); for (;;) { const { value, done } = await r.read(); if (done) break; s.got += new TextDecoder().decode(value); } s.ended = true; })();
  await until(() => s.got.includes("hello"), "the first event");
  return s;
}
async function screen(cookie: string, mode: "control" | "watch") {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/bots/${bot.id}/vnc?mode=${mode}`, ["binary"], { headers: { cookie, origin: `http://127.0.0.1:${port}` } });
  const s = { ws, got: "", closed: false };
  ws.on("message", (d) => { s.got += d.toString(); }); ws.on("close", () => { s.closed = true; }); ws.on("error", () => undefined);
  await new Promise<void>((ok, no) => { ws.once("open", () => ok()); ws.once("error", no); });
  return s;
}

test("live events: signing the device out ends its stream; another device's goes on", async () => {
  const mine = session(lea.id), stolen = session(lea.id);
  const a = await events(mine), b = await events(stolen);
  emit(lea.id, { type: "reset", botId: bot.id, generation: 1 } as never);
  await until(() => a.got.includes("reset") && b.got.includes("reset"), "both streams");
  revoke(stolen);
  await sleep(200);
  emit(lea.id, { type: "reset", botId: "bot_after", generation: 2 } as never);
  await until(() => a.got.includes("bot_after"), "the event on the device still signed in");
  await until(() => b.ended, "the end of the signed-out stream");
  assert.ok(!b.got.includes("bot_after"), b.got);
  assert.equal(a.ended, false);
});

test("live screen: signing the device out stops its keyboard and mouse at once past the delay, and closes the stream", async () => {
  const mine = session(lea.id), stolen = session(lea.id);
  const a = await screen(mine, "watch"), b = await screen(stolen, "control"), idle = await screen(stolen, "watch");
  a.ws.send("one"); b.ws.send("one");
  await until(() => a.got.includes("one") && b.got.includes("one"), "both screens");
  revoke(stolen);
  await sleep(200);
  if (!b.closed) b.ws.send("two");
  await until(() => b.closed, "the end of the signed-out screen");
  assert.ok(!b.got.includes("two"));
  await until(() => idle.closed, "the end of a screen nobody touches");
  a.ws.send("three");
  await until(() => a.got.includes("three"), "the device still signed in");
  assert.equal(a.closed, false);
  a.ws.close();
});

test("live screen: a bot that is no longer theirs closes it", async () => {
  const a = await screen(session(lea.id), "watch");
  q.run("UPDATE bots SET user_id = ? WHERE id = ?", other.id, bot.id);
  await until(() => a.closed, "the end of the screen");
  q.run("UPDATE bots SET user_id = ? WHERE id = ?", lea.id, bot.id);
});
