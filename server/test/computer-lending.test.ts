import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Owner's decision « Je garde les 4, mais si un client a besoin, je partage » (docs/release/RECETTE.md D-23): the
// server's operator may keep up to MAX_DESKTOPS_PER_ACCOUNT_OPERATOR computers awake, but a customer who needs one when
// MAX_DESKTOPS is reached goes first: an idle operator computer is put to sleep for it at once (home kept); a busy one is
// never interrupted — the customer is first in line and gets the operator's 2nd..Nth computer as soon as its task ends;
// the operator always keeps one. The operator sees a short line ("lent to a customer"), never the customer's data.
// Against the same fake `docker` as account-computers.test.ts: no Docker needed here.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-lending-"));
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
if (process.platform === "win32") test("computer-lending: fake docker (needs a POSIX host)", { skip: "Windows host: the fake docker script cannot be run by name" }, () => {});
else {
  const { q } = await import("../src/db.js");
  const { users, bots, rows } = await import("../src/store.js");
  const { setLive } = await import("../src/bus.js");
  const { initComputer } = await import("../src/computer.js");
  const linux = await import("../src/linux.js");
  const { containerName, holdComputer, linuxMachines, linuxShell, setTaskRunning, accountTiming, serverTiming } = linux;
  const account = await import("../src/accountcomputers.js");
  const { postBusyNotice, blockedSummary } = await import("../src/agent/computerblock.js");

  const owner = users.create("owner@lend.test", "Owner", "x$not-a-password", "fr"); // the oldest account: the operator
  const people = ["Alice", "Bob", "Chloé", "Dan"].map((n, i) => users.create(`${n.toLowerCase()}-private@lend.test`, n, "x$not-a-password", i % 2 ? "en" : "fr"));
  const [ua, ub, uc, ud] = people;
  const O = [1, 2, 3, 4].map((i) => bots.create(owner.id, { name: `O${i}` }));
  const [a, b, c, d] = people.map((u) => bots.create(u.id, { name: `Secret project of ${u.name}` }));
  const ws = path.join(root, "ws");
  const sh = (bot: { id: string; userId: string }) => linuxShell(bot.id, bot.userId, ws, "true", 10);
  const awake = (userId: string) => linuxMachines(userId).filter((m) => m.power === "running").map((m) => m.key);
  const allAwake = () => [owner, ...people].flatMap((u) => awake(u.id));
  const notices = (botId: string) => q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND kind = 'notice' ORDER BY seq", botId).map((r) => JSON.parse(r.body));
  const sleepAll = async () => { for (const bot of [...O, a, b, c, d]) await linux.linuxScreen.sleep(bot.id); };
  const pauseMs = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const LENT_FR = "Un de tes ordinateurs a été prêté à un client qui en avait besoin : il ne servait pas, il s'est donc mis en veille (ses fichiers sont gardés). Il se rallume tout seul quand tu en as besoin.";
  accountTiming.stepMs = 20;
  serverTiming.stepMs = 20;
  account.waitTiming.announceAfterMs = 0;
  await initComputer(new Map());

  test("the operator keeps up to its 4 computers while no customer needs one", async () => {
    for (const o of O) assert.equal((await sh(o)).code, 0);
    assert.deepEqual(awake(owner.id).sort(), O.map((o) => o.id).sort());
  });

  test("a customer gets an idle operator computer at once; the operator sees a short line without the customer's data", async () => {
    writeFileSync(log, "");
    const t0 = Date.now();
    assert.equal((await sh(a)).code, 0);
    assert.ok(Date.now() - t0 < 1500, `the customer did not wait (${Date.now() - t0} ms)`);
    assert.deepEqual(awake(ua.id), [a.id]);
    assert.equal(awake(owner.id).length, 3, "one operator computer lent");
    assert.ok(!running(containerName(O[0].id)), "the least recently used idle operator computer went to sleep");
    assert.ok(!calls().some((x) => /^(rm|volume rm)\b/.test(x)), `its home is kept: ${calls().join(" | ")}`);
    const line = notices(O[0].id).at(-1);
    assert.equal(line.text, LENT_FR);
    assert.equal(line.tone, "info");
    for (const o of O) for (const n of notices(o.id)) assert.doesNotMatch(JSON.stringify(n), /Alice|alice|Secret project|lend\.test/, "no customer data for the operator");
    assert.equal(notices(a.id).length, 0, "nothing to say on the customer's side");
  });

  test("the operator always keeps at least one computer", async () => {
    assert.equal((await sh(b)).code, 0);
    assert.equal((await sh(c)).code, 0);
    assert.equal(awake(owner.id).length, 1, "the operator is down to one");
    const [last] = awake(owner.id);
    const holds = [await holdComputer(a.id, ua.id, ws), await holdComputer(b.id, ub.id, ws), await holdComputer(c.id, uc.id, ws)];
    try {
      await assert.rejects(sh(d), (e: Error & { lendSoon?: boolean }) => e.name === "ComputersBusyError" && e.lendSoon !== true);
      assert.ok(running(containerName(last)), "the operator's last computer, idle, was not taken");
      assert.deepEqual(awake(owner.id), [last]);
    } finally { for (const r of holds) r(); }
    await sleepAll();
  });

  test("busy operator work is never interrupted; the customer is served as soon as one task ends, ahead of the operator's next request", async () => {
    for (const o of O.slice(0, 3)) assert.equal((await sh(o)).code, 0);
    assert.equal((await sh(a)).code, 0);
    const hold2 = await holdComputer(O[1].id, owner.id, ws), hold3 = await holdComputer(O[2].id, owner.id, ws), holdA = await holdComputer(a.id, ua.id, ws);
    // O1: a task running, between two calls (no call in its computer right now); the customer's task too, once it has its computer.
    setTaskRunning((id) => id === O[0].id || id === b.id);
    const order: string[] = [];
    try {
      writeFileSync(log, "");
      const customer = sh(b).then(() => order.push("customer"));
      await pauseMs(100);
      const operatorNext = sh(O[3]).then(() => order.push("operator"));
      await pauseMs(300);
      assert.deepEqual(order, [], "nobody served while every computer is busy");
      assert.ok(!calls().some((x) => x.startsWith("stop")), `nothing interrupted: ${calls().join(" | ")}`);
      assert.ok(running(containerName(O[0].id)) && running(containerName(O[1].id)) && running(containerName(O[2].id)));
      hold2(); // O2's task ends: lent to the waiting customer, not to the operator's own next request
      await customer;
      await pauseMs(100);
      assert.deepEqual(order, ["customer"]);
      assert.ok(!running(containerName(O[1].id)) && running(containerName(O[0].id)) && running(containerName(O[2].id)));
      assert.equal(notices(O[1].id).at(-1).text, LENT_FR);
      hold3(); // then the operator's own request gets the next one
      await operatorNext;
      assert.deepEqual(order, ["customer", "operator"]);
    } finally { hold2(); hold3(); holdA(); setTaskRunning(() => false); }
    assert.ok(allAwake().length <= 4);
    await sleepAll();
  });

  test("past the wait, the customer's card says a computer will be lent, goes on by itself and keeps its place ahead of the operator", async () => {
    for (const o of O.slice(0, 3)) assert.equal((await sh(o)).code, 0);
    assert.equal((await sh(a)).code, 0);
    const holds = [await holdComputer(O[0].id, owner.id, ws), await holdComputer(O[1].id, owner.id, ws), await holdComputer(O[2].id, owner.id, ws), await holdComputer(a.id, ua.id, ws)];
    const resumed: number[] = [];
    account.setAccountResume((_bot, seq) => { resumed.push(seq); return true; });
    account.resumeTiming.stepMs = 20;
    setTaskRunning((id) => id === b.id); // the customer's task, once it has its computer
    try {
      let err: unknown;
      await assert.rejects(sh(b).catch((e) => { err = e; throw e; }), (e: Error & { lendSoon?: boolean }) => e.name === "ComputersBusyError" && e.lendSoon === true);
      assert.equal(blockedSummary("en", err), "all computers are busy");
      postBusyNotice(bots.byId(b.id)!, "en", err);
      const card = notices(b.id).at(-1);
      assert.equal(card.text, "All the computers of this server are busy right now, so mine could not start. Nothing was stopped and nothing is lost. One of them will be lent to me as soon as its current task ends: I will go on by myself then. You can also press Continue later.");
      assert.deepEqual(card.action, { kind: "continue", status: "pending", reason: "busy" });
      assert.match(account.lendCard("fr"), /^Tous les ordinateurs de ce serveur sont occupés/);
      const order: string[] = [];
      const operatorNext = sh(O[3]).then(() => order.push("operator"), () => order.push("operator gave up"));
      await pauseMs(100);
      holds[1](); // O2's task ends
      for (let i = 0; i < 100 && !resumed.length; i++) await pauseMs(20);
      assert.equal(resumed.length, 1, "the customer's work went on by itself");
      await pauseMs(100);
      assert.deepEqual(order, [], "the operator's next request did not take the customer's place");
      assert.equal((await sh(b)).code, 0, "the customer's turn wakes its computer"); // as the resumed turn would
      assert.ok(!running(containerName(O[1].id)));
      holds[2]();
      await operatorNext;
      assert.deepEqual(order, ["operator"]);
    } finally { for (const r of holds) r(); account.setAccountResume(() => false); setTaskRunning(() => false); }
    await sleepAll();
  });

  test("the person wrote again and the bot got its computer meanwhile: its card does not start the work a second time", async () => {
    const busy = [O[0], a, b, c];
    for (const bot of busy) assert.equal((await sh(bot)).code, 0);
    const holds = await Promise.all(busy.map((bot) => holdComputer(bot.id, bot.userId, ws)));
    const late = bots.create(users.create("gus-private@lend.test", "Gus", "x$not-a-password", "en").id, { name: "G" });
    const resumed: string[] = [], grace = account.lendTiming.graceMs;
    account.setAccountResume((bot) => { resumed.push(bot.name); return true; });
    account.resumeTiming.stepMs = 20;
    account.lendTiming.graceMs = 300; // the place kept for the bot that went on: over before the next test
    const say = (bot: { id: string; userId: string }, role: "user" | "assistant", text: string) => rows.append(bots.byId(bot.id)!, { kind: "message", role, text });
    try {
      for (const bot of [d, late]) {
        const err = await sh(bot).then(() => null, (x) => x);
        assert.equal(err?.name, "ComputersBusyError");
        postBusyNotice(bots.byId(bot.id)!, "en", err);
      }
      // A mere "thanks" is not the work: the card still goes on by itself. Here « d » is asked again, and at work when the place frees.
      say(late, "user", "ok thanks"); say(late, "assistant", "You are welcome.");
      say(d, "user", "try again");
      setLive(d.userId, d.id, { running: true });
      holds[1]();
      await pauseMs(200);
      assert.ok(!resumed.includes(d.name), "not while the bot is already at work");
      assert.deepEqual(resumed, [late.name], "the next in line is not held back by it");
      holds[2]();
      assert.equal((await sh(d)).code, 0);
      rows.append(bots.byId(d.id)!, { kind: "step", callId: "c1", tool: "shell", label: "Command", status: "done", args: {} });
      say(d, "assistant", "Done.");
      setLive(d.userId, d.id, { running: false });
      await pauseMs(300);
      assert.deepEqual(resumed, [late.name], "the work was done: nothing starts again");
      assert.equal(account.resumeWatches(), 0);
      await pauseMs(300);
    } finally { for (const r of holds) r(); account.lendTiming.graceMs = grace; account.setAccountResume(() => false); setLive(d.userId, d.id, { running: false }); }
    await sleepAll();
  });

  test("every computer busy with other customers' work: the cards go on by themselves, in order, one for each place that frees", async () => {
    const more = ["Eve", "Fay"].map((n) => users.create(`${n.toLowerCase()}-private@lend.test`, n, "x$not-a-password", "en"));
    const e = bots.create(more[0].id, { name: "E" }), f = bots.create(more[1].id, { name: "F" }), f2 = bots.create(more[1].id, { name: "F2" });
    const busy = [O[0], a, b, c];
    for (const bot of busy) assert.equal((await sh(bot)).code, 0);
    const holds = await Promise.all(busy.map((bot) => holdComputer(bot.id, bot.userId, ws)));
    const resumed: string[] = [], working = new Set<string>();
    account.setAccountResume((bot) => { resumed.push(bot.name); return true; });
    account.resumeTiming.stepMs = 20;
    setTaskRunning((id) => working.has(id));
    const until = async (n: number) => { for (let i = 0; i < 100 && resumed.length < n; i++) await pauseMs(20); await pauseMs(200); };
    try {
      const waiting = [d, e, f, f2];
      const errors = await Promise.all(waiting.map((bot) => sh(bot).then(() => null, (err: Error & { lendSoon?: boolean }) => err)));
      assert.deepEqual(errors.map((x) => [x?.name, x?.lendSoon]), waiting.map(() => ["ComputersBusyError", undefined]));
      for (const [i, bot] of waiting.entries()) postBusyNotice(bots.byId(bot.id)!, "en", errors[i]?.name === "ComputersBusyError" && !(errors[i] as { account?: boolean }).account ? errors[i] : errors[0]);
      const card = notices(d.id).at(-1);
      assert.equal(card.text, "All the computers of this server are busy with other work right now, so mine could not start. Nothing was stopped and nothing is lost. I will go on by myself as soon as one is free. You can also press Continue later.");
      assert.deepEqual(card.action, { kind: "continue", status: "pending", reason: "busy" });
      await pauseMs(200);
      assert.deepEqual(resumed, [], "no place yet");
      holds[1]();
      await until(1);
      assert.deepEqual(resumed, [d.name], "one place: the first in line only");
      working.add(d.id);
      assert.equal((await sh(d)).code, 0, "its turn wakes its computer");
      await pauseMs(200);
      assert.deepEqual(resumed, [d.name], "that place is taken: nobody else goes on");
      holds[2](); holds[3]();
      await until(3);
      assert.deepEqual(resumed, [d.name, "E", "F"], "two places, two bots; the second bot of the same account waits for its account's computer");
    } finally { for (const r of holds) r(); account.setAccountResume(() => false); setTaskRunning(() => false); }
    await sleepAll();
  });
}
