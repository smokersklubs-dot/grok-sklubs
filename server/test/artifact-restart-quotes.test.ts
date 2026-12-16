import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ART-03 acceptance, quote-app scenario (fictitious data only): a mini-application's saved values survive a real
 * server restart. Phase "write" and phase "read" run in two separate processes on the same DATA_DIR, through the real
 * routes and SQLite file — nothing is shared in memory. Also checked after the restart: another account cannot read
 * them, a stale revision is refused (no silent overwrite), and the HTML of the app never contains the saved values.
 */
const origin = "https://bots.example.test";
const phase = process.env.ART_RESTART_PHASE;

async function runPhase() {
  // Each phase works only in the temporary folder the test gave it, never in the repository's database.
  const dataDir = process.env.ART_RESTART_DATA_DIR;
  if (!dataDir || !path.resolve(dataDir).startsWith(path.resolve(tmpdir()) + path.sep)) throw new Error("ART_RESTART_DATA_DIR must be a temporary folder");
  process.env.DATA_DIR = dataDir;
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
  process.env.NO_SCHEDULER = "1";
  process.env.COMPUTER = "browser";
  process.env.PUBLIC_URL = origin;
  process.env.EMAIL_VERIFICATION = "0";
  delete process.env.PAGES_ORIGIN;
  delete process.env.HOSTED_MODE;
  const { api, site } = await import("../src/routes.js");
  const { bots, users, pages } = await import("../src/store.js");
  const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
  const { publishPage } = await import("../src/agent/pagetools.js");
  const { initComputer } = await import("../src/computer.js");
  await initComputer();
  const call = async (cookie: string, url: string, method = "GET", data?: unknown) => {
    const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
    const text = await r.text();
    return { status: r.status, body: r.status === 200 ? JSON.parse(text) : text };
  };
  const out = (o: unknown) => process.stdout.write("\nRESULT " + JSON.stringify(o) + "\n");

  if (phase === "write") {
    const owner = users.create("owner@example.test", "Owner", "unused-test-hash", "fr");
    const bot = bots.create(owner.id, { name: "Devis" });
    const other = users.create("other@example.test", "Other", "unused-test-hash", "fr");
    bots.create(other.id, { name: "Autre" });
    const html = "<h1>Devis packaging (fictif)</h1><script>window.sklubot&&window.sklubot.load()</script>";
    const r = publishPage({ name: "artifact-devis", title: "Devis fictifs", html, visibility: "private" }, { user: owner, bot }, true);
    assert.ok(!r.isError, r.content);
    const page = pages.forPath(bot.id, "artifacts/artifact-devis.html", origin)!;
    const ownerCookie = `${SESSION_COOKIE}=${createSession(owner.id).token}`;
    const otherCookie = `${SESSION_COOKIE}=${createSession(other.id).token}`;
    const quote = (client: string, qty: number, unit: number, transport: number, margin: number) => {
      const cost = qty * unit + transport;
      return { client, qty, unit, transport, margin, cost, price: Math.round(cost * (1 + margin) * 100) / 100 };
    };
    const value = {
      clients: ["Client Alpha (fictif)", "Client Bêta (fictif)", "Client Gamma (fictif)"],
      quotes: [quote("Client Alpha (fictif)", 500, 0.42, 35, 0.3), quote("Client Bêta (fictif)", 2000, 0.31, 60, 0.25), quote("Client Gamma (fictif)", 120, 1.1, 18, 0.4)],
    };
    const first = await call(ownerCookie, `/pages/${page.token}/data/personal`, "PUT", { value, revision: 0 });
    assert.equal(first.status, 200, String(first.body));
    // A second save (one more quote), like a user editing again before closing the app.
    value.quotes.push(quote("Client Alpha (fictif)", 1000, 0.4, 40, 0.3));
    const second = await call(ownerCookie, `/pages/${page.token}/data/personal`, "PUT", { value, revision: 1 });
    assert.equal(second.status, 200, String(second.body));
    out({ token: page.token, ownerCookie, otherCookie, value, revision: 2 });
  } else {
    const prev = JSON.parse(process.env.ART_RESTART_PREV!);
    const read = await call(prev.ownerCookie, `/pages/${prev.token}/data/personal`);
    const otherRead = await call(prev.otherCookie, `/pages/${prev.token}/data/personal`);
    const otherShared = await call(prev.otherCookie, `/pages/${prev.token}/data/shared`);
    const stale = await call(prev.ownerCookie, `/pages/${prev.token}/data/personal`, "PUT", { value: { quotes: [] }, revision: 1 });
    const after = await call(prev.ownerCookie, `/pages/${prev.token}/data/personal`);
    const view = await call(prev.ownerCookie, `/pages/${prev.token}/collaboration`);
    const served = view.status === 200 && view.body.preview ? await (await site.request(view.body.preview, { headers: { host: "bots.example.test" } })).text() : "";
    out({ read, otherStatus: [otherRead.status, otherShared.status], staleStatus: stale.status, after, served });
  }
  process.exit(0);
}

if (phase) await runPhase();
else test("ART-03: a quote app's saved data survives a server restart, stays private and refuses stale writes", () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "sklubot-art-restart-"));
  const self = fileURLToPath(import.meta.url);
  const run = (p: string, extra: Record<string, string> = {}) => {
    const stdout = execFileSync(process.execPath, ["--import", "tsx", self], {
      cwd: path.dirname(path.dirname(self)), env: { ...process.env, ART_RESTART_DATA_DIR: dataDir, ART_RESTART_PHASE: p, ...extra }, encoding: "utf8", timeout: 110_000,
    });
    const line = stdout.split("\n").reverse().find((l) => l.startsWith("RESULT "));
    assert.ok(line, `no result from phase ${p}: ${stdout.slice(-500)}`);
    return JSON.parse(line!.slice(7));
  };
  const written = run("write");
  const after = run("read", { ART_RESTART_PREV: JSON.stringify(written) });
  assert.equal(after.read.status, 200);
  assert.deepEqual(after.read.body.value, written.value, "values reloaded from SQLite after restart");
  assert.equal(after.read.body.revision, written.revision);
  assert.equal(after.read.body.value.quotes.length, 4);
  assert.ok(after.otherStatus.every((s: number) => s === 404 || s === 403), `another account must not read: ${after.otherStatus}`);
  assert.equal(after.staleStatus, 409, "a stale revision is refused, never silently overwrites");
  assert.deepEqual(after.after.body.value, written.value);
  assert.ok(after.served.includes("Devis packaging"), "the app itself still opens after restart");
  assert.ok(!after.served.includes("Client Alpha"), "saved values never enter the served HTML");
});
