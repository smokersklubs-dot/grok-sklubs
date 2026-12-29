import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// programs.ts: a function that needs a program this server does not have (ssh, op, bw, git) is not offered and says so
// in the owner's language, while what was saved earlier can still be listed and removed. Fictitious data, no network.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-programs-"));
process.env.SESSION_SECRET = "programs-secret-programs-secret-1234";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
process.env.PLAYWRIGHT_BROWSERS_PATH = mkdtempSync(path.join(tmpdir(), "sklubot-nobrowser-")); // no browser installed
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

const { config } = await import("../src/config.js");
const { api } = await import("../src/routes.js");
const { bots, pages, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE, seal } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { resolveInWorkspace } = await import("../src/computer.js");
const { localConfig, DeliveryError } = await import("../src/workboardpr.js");
const { dt } = await import("../src/workboardpri18n.js");

const owner = users.create("lea@atelier-lea.example", "Léa", hashPassword("mot-de-passe-test"), "fr");
const bot = bots.create(owner.id, { name: "Plume" });
const cookie = `${SESSION_COOKIE}=${createSession(owner.id).token}`;
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, {
    method, headers: { "content-type": "application/json", cookie, origin: "https://sklubot.example", host: "sklubot.example" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}

// Two servers in turn: one without any of these programs (the production image), one that has them.
const realPath = process.env.PATH ?? "";
const NONE = mkdtempSync(path.join(tmpdir(), "sklubot-nopath-"));
const SOME = mkdtempSync(path.join(tmpdir(), "sklubot-path-"));
for (const p of ["ssh", "op", "bw"]) { const f = path.join(SOME, p); writeFileSync(f, "#!/bin/sh\nexit 255\n"); chmodSync(f, 0o755); }
const without = async (run: () => Promise<void>) => { process.env.PATH = NONE; try { await run(); } finally { process.env.PATH = realPath; } };
const withAll = async (run: () => Promise<void>) => { process.env.PATH = `${SOME}${path.delimiter}${realPath}`; try { await run(); } finally { process.env.PATH = realPath; } };

const PEM = "-----BEGIN OPENSSH PRIVATE KEY-----\nZmFrZS1rZXktZm9yLXRlc3Rz\n-----END OPENSSH PRIVATE KEY-----";
const machine = { label: "PC perso", host: "pc.example", port: 22, user: "lea", privateKey: PEM };
const toolNames = () => builtinTools({ owner: owner.id }).map((t) => t.spec.name);

test("SSH computers: refused in words without the ssh program; a saved key can still be seen and removed", async () => {
  let id = "";
  await withAll(async () => {
    assert.equal((await call("GET", `/bots/${bot.id}/developer`)).json.ssh, true);
    assert.ok(toolNames().includes("ssh_exec"));
    const added = await call("POST", `/bots/${bot.id}/ssh-computers`, machine);
    assert.equal(added.status, 200, added.text);
    id = added.json.target.id;
  });
  await without(async () => {
    assert.equal((await call("GET", `/bots/${bot.id}/developer`)).json.ssh, false);
    assert.ok(!toolNames().includes("ssh_exec"), "the bot is not offered a tool that cannot work");
    const added = await call("POST", `/bots/${bot.id}/ssh-computers`, machine);
    assert.equal(added.status, 409, "no private key is accepted for nothing");
    assert.match(added.json.error, /Les ordinateurs SSH ne sont pas disponibles sur ce serveur/);
    const probe = await call("POST", `/bots/${bot.id}/ssh-computers/${id}/test`, {});
    assert.equal(probe.status, 409);
    assert.match(probe.json.error, /ne sont pas disponibles/);
    assert.equal((await call("GET", `/bots/${bot.id}/ssh-computers`)).json.targets.length, 1);
    assert.equal((await call("DELETE", `/bots/${bot.id}/ssh-computers/${id}`)).status, 200);
    assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_ssh_targets")!.n, 0);
  });
});

test("live vaults: no credential is taken without the vault's program; a connected one can still be disconnected", async () => {
  const token = { provider: "1password", token: "ops_fake_for_tests_aaaaaaaaaaaaaaaaaaaaaaaa" };
  q.run("INSERT INTO vault_live (user_id, provider, cfg_enc, created_at) VALUES (?, 'bitwarden', ?, 1)", owner.id, seal(JSON.stringify({ clientId: "x", clientSecret: "y", password: "z" })));
  await without(async () => {
    const st = (await call("GET", "/vault-live")).json.providers;
    assert.deepEqual(st.map((p: any) => [p.provider, p.installed, p.connected]), [["1password", false, false], ["bitwarden", false, true]]);
    const put = await call("PUT", "/vault-live", token);
    assert.equal(put.status, 409);
    assert.match(put.json.error, /Le programme de ce coffre n'est pas installé sur ce serveur/);
    assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM vault_live WHERE provider = '1password'")!.n, 0, "nothing kept");
    const gone = await call("DELETE", "/vault-live?provider=bitwarden");
    assert.equal(gone.status, 200);
    assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM vault_live")!.n, 0);
  });
  await withAll(async () => {
    assert.ok((await call("GET", "/vault-live")).json.providers.every((p: any) => p.installed));
    assert.equal((await call("PUT", "/vault-live", token)).status, 200);
  });
});

test("git: worktrees are not offered and a delivery says what is missing, never a raw error", async () => {
  const dir = resolveInWorkspace(bot.id, "projet");
  mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q", dir], { stdio: "ignore" });
  await without(async () => {
    assert.equal((await call("GET", `/bots/${bot.id}/developer`)).json.worktrees, false);
    const made = await call("POST", `/bots/${bot.id}/worktrees`, { folder: "projet", name: "essai" });
    assert.equal(made.status, 409, made.text);
    assert.match(made.json.error, /Les worktrees ne sont pas disponibles sur ce serveur/);
    const listed = await call("GET", `/bots/${bot.id}/worktrees?folder=projet`);
    assert.equal(listed.status, 409, listed.text);
    assert.match(listed.json.error, /Les worktrees ne sont pas disponibles sur ce serveur/);
    await assert.rejects(localConfig(dir), (e: unknown) => e instanceof DeliveryError && /Git n'est pas installé/.test(dt("fr", e.message, e.vars)));
  });
  assert.equal((await call("GET", `/bots/${bot.id}/developer`)).json.worktrees, true, "outside the Linux computers mode, with git, they work");
  // A server set for the Linux computers whose Docker does not answer for now: still not offered.
  const was = config.computer;
  config.computer = "linux";
  try {
    assert.equal((await call("GET", `/bots/${bot.id}/developer`)).json.worktrees, false);
    // Every operation is refused, not only the creation: the server runs no git in the files of a Linux computer.
    for (const [method, url] of [["POST", "worktrees"], ["GET", "worktrees?folder=projet"], ["GET", "worktrees/essai/diff?folder=projet"], ["DELETE", "worktrees/essai?folder=projet"]]) {
      const r = await call(method, `/bots/${bot.id}/${url}`, method === "POST" ? { folder: "projet", name: "essai" } : undefined);
      assert.equal(r.status, 409, `${method} ${url}: ${r.text}`);
      assert.match(r.json.error, /Les worktrees ne sont pas disponibles sur ce serveur/);
    }
  } finally { config.computer = was; }
});

test("page captures: the browser is told missing until this server has one", async () => {
  mkdirSync(resolveInWorkspace(bot.id, "site"), { recursive: true });
  writeFileSync(resolveInWorkspace(bot.id, "site/index.html"), "<h1>Tarifs</h1>");
  pages.create(bot, "Tarifs", "site/index.html", "https://sklubot.example");
  const capture = async () => (await call("GET", "/pages")).json.pages[0].capture;
  assert.equal(await capture(), false, "no browser on this server: the page panel hides « Capture »");
  const engine = createRequire(import.meta.url)("playwright") as { chromium: { executablePath(): string } };
  const file = engine.chromium.executablePath();
  assert.ok(file.startsWith(process.env.PLAYWRIGHT_BROWSERS_PATH!), "the test's own empty folder");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "");
  assert.equal(await capture(), true);
});
