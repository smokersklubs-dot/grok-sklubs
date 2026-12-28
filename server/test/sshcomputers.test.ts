import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Ordinateurs SSH (sshcomputers.ts): the owner's own machine attached to a bot — private key sealed server-side
// (datakey), never returned by the API, closed ssh argv, host pinned after first contact; bot acts via ssh_exec.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-sshcmp-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

// SSH computers are offered only where the ssh program exists: on a machine without it, a stand-in that fails to connect.
if (!(await import("../src/programs.js")).programAvailable("ssh")) {
  const bin = mkdtempSync(path.join(tmpdir(), "sklubot-sshbin-"));
  writeFileSync(path.join(bin, "ssh"), "#!/bin/sh\necho 'ssh: connect to host: Connection refused' >&2\nexit 255\n");
  chmodSync(path.join(bin, "ssh"), 0o755);
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;
}

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { openValue } = await import("../src/datakey.js");
const { sshTools } = await import("../src/agent/tools-sshexec.js");

const KEY_BODY = "ZmFrZS1rZXktZm9yLXRlc3RzLW9ubHktbm90LWEta2V5";
const PEM = `-----BEGIN OPENSSH PRIVATE KEY-----\n${KEY_BODY}\n-----END OPENSSH PRIVATE KEY-----`;
const owner = users.create("lea@atelier-lea.fr", "Léa", hashPassword("mot-de-passe-test"), "fr");
const stranger = users.create("moi@ailleurs.fr", "Moi", hashPassword("mot-de-passe-test"), "fr");
const cookieOf = (u: typeof owner) => `${SESSION_COOKIE}=${createSession(u.id).token}`;
const bot = bots.create(owner.id, { name: "Plume" });

async function call(method: string, url: string, who: typeof owner | null, body?: unknown) {
  const res = await api.request(url, {
    method,
    headers: { "content-type": "application/json", ...(who ? { cookie: cookieOf(who) } : {}), origin: "https://sklubot.example", host: "sklubot.example" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}

test("ssh target lifecycle: add (key sealed, never returned), list, test fails cleanly on a dead port, remove", async () => {
  const created = await call("POST", `/bots/${bot.id}/ssh-computers`, owner,
    { label: "PC perso", host: "127.0.0.1", port: 1, user: "lea", privateKey: PEM });
  assert.equal(created.status, 200, created.text);
  const target = created.json.target;
  assert.equal(target.host, "127.0.0.1");
  assert.equal(target.port, 1);
  assert.equal(target.user, "lea");
  assert.ok(!created.text.includes("PRIVATE KEY") && !created.text.includes(KEY_BODY), "the key material never comes back");
  assert.ok(!("key_sealed" in target) && !("keySealed" in target));

  const sealed = q.get<{ key_sealed: string }>("SELECT key_sealed FROM bot_ssh_targets WHERE id = ?", target.id)!;
  assert.ok(sealed.key_sealed.length > 0 && !sealed.key_sealed.includes(KEY_BODY), "stored sealed, not in clear");
  const opened = openValue(sealed.key_sealed);
  assert.equal(opened.ok && opened.value, PEM);

  const listed = await call("GET", `/bots/${bot.id}/ssh-computers`, owner);
  assert.equal(listed.json.targets.length, 1);
  assert.ok(!listed.text.includes(KEY_BODY));

  const probe = await call("POST", `/bots/${bot.id}/ssh-computers/${target.id}/test`, owner, {});
  assert.equal(probe.status, 200, probe.text);
  assert.equal(probe.json.ok, false, "nothing listens on port 1: a clean failure, not a hang or a crash");
  assert.ok(String(probe.json.detail).length > 0);

  const removed = await call("DELETE", `/bots/${bot.id}/ssh-computers/${target.id}`, owner);
  assert.equal(removed.status, 200, removed.text);
  assert.equal((await call("GET", `/bots/${bot.id}/ssh-computers`, owner)).json.targets.length, 0);
  assert.equal((await call("DELETE", `/bots/${bot.id}/ssh-computers/${target.id}`, owner)).status, 404);
});

test("guards: bad host/port/key refused, strangers and anonymous see nothing, bot tool lists targets", async () => {
  const base = { label: "X", host: "pc.example", port: 22, user: "lea", privateKey: PEM };
  assert.equal((await call("POST", `/bots/${bot.id}/ssh-computers`, owner, { ...base, host: "-oProxyCommand=evil" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/ssh-computers`, owner, { ...base, host: "pc example" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/ssh-computers`, owner, { ...base, port: 99999 })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/ssh-computers`, owner, { ...base, user: "" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/ssh-computers`, owner, { ...base, privateKey: "mot-de-passe" })).status, 400);
  assert.equal((await call("GET", `/bots/${bot.id}/ssh-computers`, stranger)).status, 404);
  assert.equal((await call("POST", `/bots/${bot.id}/ssh-computers`, stranger, base)).status, 404);
  assert.equal((await call("GET", `/bots/${bot.id}/ssh-computers`, null)).status, 401);

  const tool = sshTools.find((t) => t.spec.name === "ssh_exec")!;
  const ctx = { bot: bots.byId(bot.id)!, user: users.byId(owner.id)!, depth: 0, signal: new AbortController().signal, thread: 0 } as any;
  const listed = await tool.run({ action: "list" }, ctx);
  assert.match(String(listed.content), /No SSH computer/);
  const refused = await tool.run({ action: "exec", target: "inconnu", command: "ls" }, ctx);
  assert.equal(refused.isError, true);
});
