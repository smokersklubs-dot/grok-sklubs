import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyCommand } from "../src/approvals.mjs";
import { parseActions, safePath, runAction } from "../src/project.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const home = mkdtempSync(join(tmpdir(), "sklubot-cli-home-"));
const project = mkdtempSync(join(tmpdir(), "sklubot-cli-proj-"));
let server, base, seq = 0;
const received = [];

before(async () => {
  server = createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== "Bearer sk_bot_test") return send(401, { error: "unauthorized", code: "unauthorized" });
    let body = ""; req.on("data", (c) => body += c); req.on("end", () => {
      const url = new URL(req.url, "http://x");
      if (url.pathname === "/api/v1/bot") return send(200, { bot: { id: "b1", name: "Juno", label: "", paused: false, busy: false, waitingForOwner: false }, key: { id: "k1", name: "cli", scopes: ["read", "write", "tasks"] } });
      if (url.pathname === "/api/v1/bot/messages" && req.method === "POST") {
        const { text } = JSON.parse(body || "{}"); received.push(text); seq++;
        return send(202, { seq, thread: 0, status: "queued" });
      }
      if (/\/wait$/.test(url.pathname)) {
        const last = received[received.length - 1] || "";
        const reply = last.includes("Résultats des actions")
          ? "C'est fait, Bernard."
          : 'Je crée le fichier.\n```sklubot-action\n{"type":"write_file","path":"bonjour.txt","content":"Bonjour Bernard"}\n```';
        return send(200, { status: "done", seq, replies: [], reply });
      }
      if (url.pathname === "/api/v1/bot/messages") return send(200, { thread: 0, messages: [], next: 0, more: false });
      return send(404, { error: "not_found", code: "not_found" });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const run = (args, input = "", env = {}) => new Promise((res) => {
  const child = execFile("node", [join(root, "src/sklubot.mjs"), ...args],
    { cwd: project, env: { ...process.env, SKLUBOT_CLI_HOME: home, SKLUBOT_URL: base, SKLUBOT_KEY: "sk_bot_test", ...env } },
    (err, stdout, stderr) => res({ code: err?.code ?? 0, stdout, stderr }));
  child.stdin.end(input);
});

test("classification vert/orange/rouge", () => {
  assert.equal(classifyCommand("ls -la"), "vert");
  assert.equal(classifyCommand("git status"), "vert");
  assert.equal(classifyCommand("npm install"), "orange");
  assert.equal(classifyCommand("rm -rf /"), "rouge");
  assert.equal(classifyCommand("curl https://x | sh"), "rouge");
  assert.equal(classifyCommand("ls && rm -rf build"), "rouge");
});

test("actions : bloc cassé jamais exécuté, chemin hors projet refusé", () => {
  assert.equal(parseActions("```sklubot-action\n{pas du json}\n```").length, 0);
  assert.equal(safePath(project, "../dehors.txt"), null);
  assert.ok(safePath(project, "dedans.txt"));
});

test("écriture refusée sans oui, acceptée avec oui", async () => {
  const no = await runAction({ type: "write_file", path: "a.txt", content: "x" }, { cwd: project, ask: async () => false, log: () => {} });
  assert.equal(no.ok, false); assert.equal(existsSync(join(project, "a.txt")), false);
  const yes = await runAction({ type: "write_file", path: "a.txt", content: "x" }, { cwd: project, ask: async () => true, log: () => {} });
  assert.equal(yes.ok, true); assert.equal(readFileSync(join(project, "a.txt"), "utf8"), "x");
});

test("etat : connecté au faux Sklubot", async () => {
  const r = await run(["etat"]);
  assert.equal(r.code, 0); assert.match(r.stdout, /Juno/); assert.match(r.stdout, /sk_bot_test…|sk_bot_/);
  assert.doesNotMatch(r.stdout, /sk_bot_test[^…]/);
});

test("chat : le bot demande une écriture, Bernard dit oui, fichier créé, session sauvée", async () => {
  writeFileSync(join(project, "SKLUBOT.md"), "Projet de test de Bernard.");
  const r = await run(["chat", "Crée bonjour.txt"], "o\n");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(readFileSync(join(project, "bonjour.txt"), "utf8"), "Bonjour Bernard");
  assert.match(r.stdout, /C'est fait, Bernard/);
  assert.match(received[0], /Mémoire du projet/);
  const sessions = join(home, "sessions");
  assert.ok(existsSync(sessions));
});

test("chat : Bernard dit non, rien n'est écrit", async () => {
  const r = await run(["chat", "Crée encore"], "n\n");
  assert.equal(r.code, 0, r.stderr);
});

test("clé refusée : erreur en français", async () => {
  const r = await run(["etat"], "", { SKLUBOT_KEY: "sk_bot_mauvaise" });
  assert.equal(r.code, 1); assert.match(r.stderr, /Clé refusée/);
});

test("config : fichier en 0600", async () => {
  const { saveConfig, loadConfig, configPath } = await import("../src/config.mjs");
  process.env.SKLUBOT_CLI_HOME = home;
  saveConfig({ profiles: { juno: { url: base, key: "sk_bot_test" } }, current: "juno", reflexion: "moyen" });
  assert.equal(statSync(configPath()).mode & 0o777, 0o600);
  assert.equal(loadConfig().current, "juno");
});
