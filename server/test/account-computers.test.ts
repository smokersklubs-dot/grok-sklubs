import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// D-23 (docs/release/RECETTE.md), owner's decision « 1 ordinateur par compte »: each account keeps at most
// MAX_DESKTOPS_PER_ACCOUNT computers awake (1 by default) on top of MAX_DESKTOPS, the owner/operators apart. Against a fake
// `docker` on the PATH that keeps the containers' state in files (like load-fixes.test.ts): no Docker needed here.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-account-pc-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.DEMO_MODE = "1";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.BOT_LINK = "socket";
process.env.MAX_DESKTOPS = "4";
process.env.COMPUTER_WAIT_SEC = "2";
process.env.COMPUTER_DISK_MIN_MB = "1";
delete process.env.MAX_DESKTOPS_PER_ACCOUNT;
delete process.env.MAX_DESKTOPS_PER_ACCOUNT_OPERATOR;
const bin = path.join(root, "bin"), state = path.join(root, "state"), log = path.join(root, "docker.log");
mkdirSync(bin, { recursive: true }); mkdirSync(state, { recursive: true }); writeFileSync(log, "");
// The fake docker: `run --name N` makes N running (its labels kept), start/stop switch it, rm forgets it; volumes are
// never removed by anything here (the log would show it).
writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2), dir = ${JSON.stringify(state)};
fs.appendFileSync(${JSON.stringify(log)}, a.join(" ") + "\\n");
const file = (n) => path.join(dir, n.replace(/[^a-zA-Z0-9_.-]/g, "_"));
const read = (n) => { try { return JSON.parse(fs.readFileSync(file(n), "utf8")); } catch { return null; } };
const out = (s) => { process.stdout.write(s + "\\n"); process.exit(0); };
switch (a[0]) {
  case "version": out("27.0.0");
  case "image": out("sha256:0123456789abcdef0123");
  case "network": out('{"com.docker.network.bridge.enable_icc":"false"}');
  case "info": out("overlay2\\t[]");
  case "ps": out(fs.readdirSync(dir).map((n) => n + "\\t" + (read(n).running ? "running" : "exited")).join("\\n"));
  case "volume": process.exit(a[1] === "inspect" ? 1 : 0);
  case "run": { const n = a[a.indexOf("--name") + 1]; const labels = {}; a.forEach((x, i) => { if (x === "--label") { const [k, ...v] = a[i + 1].split("="); labels[k] = v.join("="); } }); fs.writeFileSync(file(n), JSON.stringify({ running: true, labels })); out("id"); }
  case "start": { const c = read(a[1]); if (!c) process.exit(1); c.running = true; fs.writeFileSync(file(a[1]), JSON.stringify(c)); out(a[1]); }
  case "stop": { const n = a[a.length - 1], c = read(n); if (c) { c.running = false; fs.writeFileSync(file(n), JSON.stringify(c)); } out(n); }
  case "rm": { try { fs.unlinkSync(file(a[a.length - 1])); } catch {} out(""); }
  case "inspect": { const c = read(a[a.length - 1]); if (!c) { process.stderr.write("No such object\\n"); process.exit(1); } out(a[2].includes("Labels") ? JSON.stringify(c.labels) : String(c.running)); }
  default: out("");
}
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;
const calls = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
const running = (name: string) => { try { return JSON.parse(readFileSync(path.join(state, name), "utf8")).running === true; } catch { return false; } };

// The fake docker above is a Node script run by its name through PATH: Windows cannot run it that way.
if (process.platform === "win32") test("account-computers: fake docker (needs a POSIX host)", { skip: "Windows host: the fake docker script cannot be run by name" }, () => {});
else {
  const { q } = await import("../src/db.js");
  const { users, bots } = await import("../src/store.js");
  const { initComputer } = await import("../src/computer.js");
  const linux = await import("../src/linux.js");
  const { accountLine, containerName, holdComputer, linuxMachines, linuxShell, setAwakeLimit, setTaskRunning, accountTiming } = linux;
  const account = await import("../src/accountcomputers.js");
  const { postBusyNotice, blockedSummary } = await import("../src/agent/computerblock.js");
  const { config } = await import("../src/config.js");

  const owner = users.create("owner@pc.test", "Owner", "x$not-a-password", "fr"); // the oldest account: the server's owner
  const ua = users.create("a@pc.test", "Alice", "x$not-a-password", "fr");
  const ub = users.create("b@pc.test", "Bob", "x$not-a-password", "en");
  const uc = users.create("c@pc.test", "Chloé", "x$not-a-password", "fr");
  const mk = (u: { id: string }, name: string) => bots.create(u.id, { name });
  const [a1, a2, a3] = [mk(ua, "Alpha"), mk(ua, "Bravo"), mk(ua, "Charlie")];
  const [b1, b2] = [mk(ub, "Delta"), mk(ub, "Echo")];
  const [o1, o2, o3] = [mk(owner, "O1"), mk(owner, "O2"), mk(owner, "O3")];
  const [c1, c2, c3] = [mk(uc, "Shared one"), mk(uc, "Shared two"), mk(uc, "Own")];
  bots.patch(c1.id, { computerMode: "shared" }); bots.patch(c2.id, { computerMode: "shared" });
  const ws = path.join(root, "ws");
  const sh = (bot: { id: string; userId: string }) => linuxShell(bot.id, bot.userId, ws, "true", 10);
  const awake = (userId: string) => linuxMachines(userId).filter((m) => m.power === "running").map((m) => m.key);
  const notices = (botId: string) => q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND kind = 'notice' ORDER BY seq", botId).map((r) => JSON.parse(r.body));
  const sleepAll = async (...list: { id: string; userId: string }[]) => { for (const b of list) await linux.linuxScreen.sleep(b.id); };
  async function waitFor(predicate: () => boolean, label: string) {
    const deadline = Date.now() + 1500;
    while (!predicate() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(predicate(), label);
  }
  accountTiming.stepMs = 20;
  account.waitTiming.announceAfterMs = 0;
  await initComputer(new Map());

  test("defaults: one computer per account, the owner exempt (MAX_DESKTOPS), the same rule as hosted.ts isOperator", () => {
    assert.equal(config.maxDesktopsPerAccount, 1);
    assert.equal(config.maxDesktopsPerAccountOperator, 4);
    assert.equal(account.accountCap(ua.id), 1);
    assert.equal(account.accountCap(owner.id), 4);
    q.run("UPDATE users SET server_role = 'operator' WHERE id = ?", ub.id);
    assert.equal(account.accountCap(ub.id), 4, "an operator named by the owner is exempt too");
    q.run("UPDATE users SET server_role = '' WHERE id = ?", ub.id);
    assert.equal(account.accountCap(ub.id), 1);
    assert.equal(account.accountCap("desk-test"), null, "the server's own desk test (no account) needs its two computers at once");
  });

  test("account A never holds more than one computer; account B gets one at once while A is busy", async () => {
    const release = await holdComputer(a1.id, ua.id, ws); // A1: a whole Claude Code turn in its computer
    try {
      const t0 = Date.now();
      assert.equal((await sh(b1)).code, 0);
      assert.ok(Date.now() - t0 < 1500, `account B did not wait (${Date.now() - t0} ms)`);
      assert.deepEqual(awake(ub.id), [b1.id]);
      writeFileSync(log, "");
      const t1 = Date.now();
      await assert.rejects(sh(a2), (e: Error & { account?: boolean; holders?: string[] }) => e.name === "ComputersBusyError" && e.account === true && e.holders?.join() === a1.id);
      assert.ok(Date.now() - t1 >= 1900, "A2 waited COMPUTER_WAIT_SEC for its account's computer");
      assert.deepEqual(awake(ua.id), [a1.id], "still one computer awake for A");
      assert.ok(running(containerName(a1.id)), "the busy computer was never stopped");
      assert.ok(!calls().some((c) => c.startsWith("stop") || c.startsWith("rm") || c.startsWith("run")), calls().join(" | "));
      const line = notices(a2.id).at(-1);
      assert.match(line.text, /^L'ordinateur de ce compte était encore utilisé après \d+ s : j'ai arrêté d'attendre\.$/);
    } finally { release(); }
  });

  test("idle hand-over: the account's idle computer goes to sleep (its home kept) and the next bot gets it", async () => {
    writeFileSync(log, "");
    assert.equal((await sh(a2)).code, 0);
    assert.deepEqual(awake(ua.id), [a2.id]);
    assert.ok(!running(containerName(a1.id)) && running(containerName(a2.id)));
    assert.ok(calls().some((c) => c === `stop -t 3 ${containerName(a1.id)}`), "A1 put to sleep");
    assert.ok(!calls().some((c) => /^(rm|volume rm)\b/.test(c)), `nothing deleted: ${calls().join(" | ")}`);
    assert.deepEqual(awake(ub.id), [b1.id], "account B untouched");
  });

  test("busy → the waiting bot says who uses the account's computer, in line, and is served when it is free", async () => {
    const release = await holdComputer(a2.id, ua.id, ws);
    const order: string[] = [];
    const pending: Promise<unknown>[] = [];
    const queue = (bot: typeof a3, label: string) => {
      const work = sh(bot).then(() => order.push(label));
      pending.push(work);
      // Keep an early failure handled until Promise.all below can report it, even if an assertion fails first.
      void work.catch(() => {});
    };
    try {
      queue(a3, "A3");
      // Fake Docker still uses real child processes. Observe queue entry instead of assuming they finish in 100 ms.
      await waitFor(() => accountLine(ua.id).includes(a3.id), "A3 joined its account's queue");
      queue(a1, "A1");
      await waitFor(() => accountLine(ua.id).length === 2 && /numéro 2/.test(notices(a1.id).at(-1)?.text ?? ""), "both bots are queued and their waiting notices are available");
      assert.deepEqual(accountLine(ua.id), [a3.id, a1.id], "first come, first served");
      assert.equal(notices(a3.id).at(-1).text, "L'ordinateur de ce compte est utilisé par Bravo (ce serveur donne à chaque compte sa propre part d'ordinateurs). J'attends mon tour (je suis le prochain). Je continue tout seul dès qu'il est libre.");
      assert.match(notices(a1.id).at(-1).text, /utilisé par Bravo .*numéro 2 dans la file, derrière Charlie\./);
      release();
      await Promise.all(pending);
      assert.deepEqual(order, ["A3", "A1"]);
      assert.match(notices(a3.id).at(-1).text, /^J'ai attendu \d+ s l'ordinateur de ce compte ; c'est mon tour, je continue\.$/);
      assert.equal(awake(ua.id).length, 1);
    } finally {
      release();
      await Promise.allSettled(pending);
    }
  });

  test("a bot with a task running keeps its account's computer, even between two calls", async () => {
    const holder = awake(ua.id)[0];
    setTaskRunning((id) => id === holder);
    try {
      await assert.rejects(sh(holder === a2.id ? a3 : a2), (e: Error & { holders?: string[] }) => e.holders?.join() === holder);
      assert.deepEqual(awake(ua.id), [holder]);
      assert.equal(linux.accountHasRoom(ua.id), false);
    } finally { setTaskRunning(() => false); }
    assert.equal(linux.accountHasRoom(ua.id), true);
  });

  test("the card: in the person's language, names the bot using the computer, Continue, and goes on by itself when free", async () => {
    const release = await holdComputer(a1.id, ua.id, ws);
    const resumed: number[] = [];
    account.setAccountResume((_bot, seq) => { resumed.push(seq); return true; });
    account.resumeTiming.stepMs = 30;
    try {
      const err = new linux.AccountComputerBusyError(1, ua.id, [a1.id]);
      assert.equal(blockedSummary("fr", err), "l'ordinateur du compte est occupé");
      postBusyNotice(bots.byId(a2.id)!, "fr", err);
      const card = notices(a2.id).at(-1);
      assert.equal(card.text, "Alpha utilise l'ordinateur de ce compte pour une tâche en ce moment (ce serveur donne à chaque compte sa propre part d'ordinateurs) : le mien n'a donc pas pu démarrer. Rien n'a été arrêté et rien n'est perdu. Tu peux attendre : je continue tout seul dès qu'il est libre. Tu peux aussi arrêter la tâche de Alpha (ouvre-le et appuie sur Arrêter), ou appuyer sur Continuer plus tard.");
      assert.deepEqual(card.action, { kind: "continue", status: "pending", reason: "busy" });
      assert.equal(account.accountBusyCard("en", [a1.id]).slice(0, 52), "Alpha is using this account's computer for a task ri");
      await new Promise((r) => setTimeout(r, 150));
      assert.deepEqual(resumed, [], "not while Alpha works");
      release();
      for (let i = 0; i < 100 && !resumed.length; i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(resumed.length, 1, "went on by itself");
      assert.equal(account.resumeWatches(), 0);
      // The server-wide card is unchanged.
      postBusyNotice(bots.byId(a3.id)!, "fr", new linux.ComputersBusyError(4));
      assert.match(notices(a3.id).at(-1).text, /^Tous les ordinateurs de ce serveur sont occupés/);
    } finally { release(); account.setAccountResume(() => false); }
  });

  test("the owner is exempt by default: several of its bots keep their computers awake at once", async () => {
    const holds = [await holdComputer(o1.id, owner.id, ws), await holdComputer(o2.id, owner.id, ws)];
    try {
      const t0 = Date.now();
      assert.equal((await sh(o3)).code, 0);
      assert.ok(Date.now() - t0 < 1500);
      assert.deepEqual(awake(owner.id).sort(), [o1.id, o2.id, o3.id].sort());
    } finally { for (const r of holds) r(); }
    await sleepAll(o1, o2, o3);
  });

  test("bots that share one computer count once; a bot of the account with its own computer takes it over when idle", async () => {
    await sleepAll(b1);
    assert.equal((await sh(c1)).code, 0);
    const [shared] = awake(uc.id);
    assert.ok(linux.isSharedMachine(shared));
    setTaskRunning((id) => id === c1.id); // C1 still has its task running: C2 shares the same computer, so it is not held up
    try {
      const t0 = Date.now();
      assert.equal((await sh(c2)).code, 0);
      assert.ok(Date.now() - t0 < 1500, "no wait for a bot on the same shared computer");
      assert.deepEqual(awake(uc.id), [shared], "still one computer for the account");
    } finally { setTaskRunning(() => false); }
    assert.equal((await sh(c3)).code, 0);
    assert.deepEqual(awake(uc.id), [c3.id], "the idle shared computer went to sleep for the bot with its own computer");
  });

  test("hosted mode: the stricter of the plan's computers awake and the account's share wins", async () => {
    const planError = () => Object.assign(new Error("plan"), { name: "PlanLimitError" });
    try {
      // A plan allowing 2: the account's share of 1 is stricter (its own card).
      setAwakeLimit((u) => (u === ub.id ? { max: 2, error: planError } : null));
      const r1 = await holdComputer(b1.id, ub.id, ws);
      try { await assert.rejects(sh(b2), (e: Error & { account?: boolean }) => e.account === true); } finally { r1(); }
      // An operator (exempt from the share) on a plan of 1: the plan's limit and error.
      setAwakeLimit((u) => (u === owner.id ? { max: 1, error: planError } : null));
      const r2 = await holdComputer(o1.id, owner.id, ws);
      try { await assert.rejects(sh(o2), (e: Error) => e.name === "PlanLimitError"); } finally { r2(); }
    } finally { setAwakeLimit(() => null); }
  });

  test("MAX_DESKTOPS_PER_ACCOUNT_OPERATOR=1 and MAX_DESKTOPS_PER_ACCOUNT are read from the environment", async () => {
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(process.execPath, ["--import", "tsx", "-e", "const { config } = await import('./src/config.ts'); console.log(config.maxDesktopsPerAccount, config.maxDesktopsPerAccountOperator)"], {
      cwd: path.resolve(import.meta.dirname, ".."), env: { ...process.env, MAX_DESKTOPS_PER_ACCOUNT: "2", MAX_DESKTOPS_PER_ACCOUNT_OPERATOR: "1" }, encoding: "utf8",
    });
    assert.equal(r.stdout.trim(), "2 1", r.stderr);
  });
}
