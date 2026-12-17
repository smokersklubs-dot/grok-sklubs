import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Load fixes 2, 3, 4, 6, 7, 8 (docs/CAPACITE.md, « Problèmes trouvés sous charge »), against a fake `docker` on the PATH
// that writes down every call: nothing here needs Docker, a browser or a network.
//  2. SQLite runs WAL with synchronous = NORMAL.
//  3. No new bot computer when the disk is nearly full (a card, nothing made); a page check never makes a computer.
//  4. A bot without a computer costs no `docker inspect` at each chat turn; Docker's answer is kept a few seconds.
//  6. Routines due together start a little apart: all of them, once each.
//  7. "All computers busy" / "disk full" in a tool: one translated card with Continue, the turn stops there.
//  8. A slot the 15-minute floor leaves out is written in the routine's history.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-loadfix-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.DEFAULT_MODEL = "demo:demo";
process.env.DEMO_MODE = "1";
process.env.COMPUTER = "linux";
process.env.BOT_LINK = "socket";
process.env.ROUTINE_START_GAP_MS = "60";
process.env.COMPUTER_DISK_MIN_MB = "3072";
delete process.env.NO_SCHEDULER; // schedule() fills its due times (the scheduler itself is never started here)
const bin = path.join(root, "bin");
mkdirSync(bin, { recursive: true });
const log = path.join(root, "docker.log");
writeFileSync(log, "");
writeFileSync(path.join(bin, "docker"), `#!/bin/sh
echo "$*" >> "${log}"
case "$1" in
  version) echo 27.0.0; exit 0;;
  image) echo "sha256:0123456789abcdef0123"; exit 0;;
  network) echo '{"com.docker.network.bridge.enable_icc":"false"}'; exit 0;;
  ps) for n in $FAKE_DOCKER_RUNNING; do printf '%s\\trunning\\n' "$n"; done; exit 0;;
  volume) exit 1;;
  inspect) for n in $FAKE_DOCKER_RUNNING; do case "$*" in *"$n"*) echo true; exit 0;; esac; done; echo "No such object" >&2; exit 1;;
  *) exit 0;;
esac
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;
const calls = () => readFileSync(log, "utf8").split("\n").filter(Boolean);

const { db } = await import("../src/db.js");
const { users, bots } = await import("../src/store.js");
const { initComputer, computerKind } = await import("../src/computer.js");
const { powerOfQuick, linuxShell, containerName } = await import("../src/linux.js");
const { setDiskProbe, assertDiskRoomForComputer, limiter } = await import("../src/computerguard.js");
const { pageCheckBlocks } = await import("../src/pagecheck.js");
const { blockedToolOutput } = await import("../src/agent/computerblock.js");
const { routines, runs } = await import("../src/routines.js");
const { nextRun } = await import("../src/cron.js");
const { schedule, dueAt, dueRoutine, tickRoutines, startsWaiting, FLOOR_SKIP_NOTE } = await import("../src/scheduler.js");
const { q } = await import("../src/db.js");

const user = users.create("loadfix@example.test", "Lou", "x$not-a-password", "fr");
const lone = bots.create(user.id, { name: "Sans ordinateur" });
const awake = bots.create(user.id, { name: "Allumé" });
process.env.FAKE_DOCKER_RUNNING = containerName(awake.id);
const until = async (ok: () => boolean, what: string, ms = 20_000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 25)); } };

test("load fix 2: the database runs WAL with synchronous = NORMAL", () => {
  assert.equal((db.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode, "wal");
  assert.equal((db.prepare("PRAGMA synchronous").get() as { synchronous: number }).synchronous, 1, "1 = NORMAL (sqlite.org/pragma.html#pragma_synchronous)");
});

test("load fix 4: a bot without a computer costs no docker call per turn; a running one is asked at most every few seconds", { skip: process.platform === "win32" ? "Windows host: the fake docker is a script run by its name" : false }, async () => {
  assert.match(await initComputer(new Map([[lone.id, user.id], [awake.id, user.id]])), /Linux desktop/);
  assert.equal(computerKind(), "linux");
  writeFileSync(log, "");
  for (let i = 0; i < 10; i++) assert.equal(await powerOfQuick(lone.id), "absent");
  assert.equal(calls().length, 0, "no docker call at all for a bot that never had a computer");
  for (let i = 0; i < 10; i++) assert.equal(await powerOfQuick(awake.id), "running");
  assert.equal(calls().filter((c) => c.startsWith("inspect")).length, 1, "one inspect, then the answer is kept");
});

test("load fix 3: no new computer when the disk is nearly full — refused before anything is made", async () => {
  setDiskProbe(() => 1024 * 1048576); // 1 GB free
  try {
    assert.throws(() => assertDiskRoomForComputer(), (e: Error) => e.name === "ComputerDiskFullError" && /1024 MB free/.test(e.message));
    writeFileSync(log, "");
    await assert.rejects(linuxShell(lone.id, user.id, path.join(root, "ws"), "true", 10), (e: Error) => e.name === "ComputerDiskFullError");
    assert.ok(!calls().some((c) => /^(run|create|volume create)\b/.test(c)), `nothing made: ${calls().join(" | ")}`);
    setDiskProbe(() => 50 * 1024 * 1048576);
    assert.doesNotThrow(() => assertDiskRoomForComputer());
  } finally { setDiskProbe(null); }
});

test("load fix 3: a page check never makes a computer for a bot that has none (its code is still checked)", { skip: process.platform === "win32" ? "Windows host: the fake docker is a script run by its name" : false }, async () => {
  writeFileSync(log, "");
  const r = await pageCheckBlocks({ bot: bots.byId(lone.id)!, user }, "<!doctype html><html><head><title>T</title></head><body><img src=a.png></body></html>", []);
  assert.match(r.text, /its code only — this bot has no computer yet, and none is made just for a check/);
  assert.match(r.text, /image without alt text/);
  assert.equal(r.image, null);
  assert.ok(!calls().some((c) => /^(run|start|exec|create)\b/.test(c)), `no computer started: ${calls().join(" | ")}`);
});

test("load fix 3: the page-check queue runs at most N at once, in order, and loses none", async () => {
  const l = limiter(() => 2);
  let now = 0, most = 0;
  const done: number[] = [];
  await Promise.all(Array.from({ length: 7 }, (_, i) => l.run(async () => { now++; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 15)); now--; done.push(i); })));
  assert.equal(most, 2);
  assert.deepEqual([...done].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(l.waiting, 0);
});

test("load fix 7: no computer to be had → one card in the person's language with Continue, and the turn stops", () => {
  const turn = { bot: bots.byId(lone.id)!, user, thread: 0 };
  const busy = Object.assign(new Error("All 4 computers are busy right now, and a busy computer is never put to sleep. Try again in a few minutes, or raise MAX_DESKTOPS on the server."), { name: "ComputersBusyError" });
  const out = blockedToolOutput(turn, busy)!;
  assert.equal(out.endTurn, true);
  assert.equal(out.isError, true);
  assert.equal(out.summary, "tous les ordinateurs sont occupés");
  assert.match(String(out.content), /do not repeat this error/);
  blockedToolOutput(turn, busy); // a second call in the same turn: no second card
  const notices = q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND kind = 'notice' ORDER BY seq", lone.id).map((r) => JSON.parse(r.body));
  assert.equal(notices.length, 1);
  assert.match(notices[0].text, /^Tous les ordinateurs de ce serveur sont occupés/);
  assert.deepEqual(notices[0].action, { kind: "continue", status: "pending", reason: "busy" });
  const disk = Object.assign(new Error("disk"), { name: "ComputerDiskFullError", freeMb: 812 });
  const other = { bot: bots.byId(awake.id)!, user, thread: 0 };
  assert.equal(blockedToolOutput(other, disk)!.summary, "le disque du serveur est presque plein");
  const card = JSON.parse(q.get<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND kind = 'notice'", awake.id)!.body);
  assert.match(card.text, /^Le disque du serveur est presque plein \(812 Mo libres\)/);
  assert.equal(card.action.kind, "continue");
  assert.equal(blockedToolOutput(turn, new Error("something else")), null, "any other failure stays a plain tool error");
});

test("load fix 8: a slot the 15-minute floor leaves out is written in the routine's history, then the next allowed one is due", async () => {
  const r = routines.create(lone.id, { name: "Quart d'heure", prompt: "Point", trigger: "cron", schedule: "*/15 * * * *", timezone: "UTC" });
  const plain = nextRun(r.schedule, r.timezone, Date.now())!;
  q.run("UPDATE routines SET last_slot = ? WHERE id = ?", String(plain - 5 * 60_000), r.id); // it ran 5 minutes before that slot
  schedule(r.id);
  assert.equal(dueAt(r.id), plain, "the left-out slot is still a due time, to write it down");
  tickRoutines(plain);
  const list = runs.list(r.id);
  assert.equal(list.length, 1);
  assert.equal(list[0].status, "skipped");
  assert.equal(list[0].note, FLOOR_SKIP_NOTE);
  assert.ok(dueAt(r.id)! > plain, "then the next allowed slot");
  // The same through a made-up run (catch-up after a restart): skipped, and said.
  assert.equal(await dueRoutine(routines.byId(r.id)!, plain + 60_000), "skipped");
  assert.equal(runs.list(r.id).filter((x) => x.note === FLOOR_SKIP_NOTE).length, 2);
  routines.update(r.id, { enabled: false });
  schedule(r.id);
});

test("load fix 6: routines due together start a little apart — every one, once", async () => {
  const many = Array.from({ length: 12 }, (_, i) => {
    const b = bots.create(user.id, { name: `Rafale ${i}` });
    return routines.create(b.id, { name: `Rafale ${i}`, prompt: "Dis bonjour", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  });
  for (const r of many) schedule(r.id);
  const slot = dueAt(many[0].id)!;
  assert.ok(many.every((r) => dueAt(r.id) === slot));
  tickRoutines(slot);
  assert.ok(startsWaiting() >= many.length - 1, "queued, not all started in the same instant");
  await until(() => startsWaiting() === 0 && many.every((r) => runs.list(r.id).length >= 1), "every routine started");
  const started = many.map((r) => runs.list(r.id)).map((l) => { assert.equal(l.length, 1, "once each"); return l[0].at; }).sort((a, b) => a - b);
  assert.ok(started[started.length - 1] - started[0] >= 60 * (many.length - 2), `spread over ${started[started.length - 1] - started[0]} ms`);
  tickRoutines(slot); // the same slot again: nothing more
  for (const r of many) assert.equal(await dueRoutine(routines.byId(r.id)!, slot), "claimed");
  assert.ok(many.every((r) => runs.list(r.id).length === 1), JSON.stringify(many.map((r) => runs.list(r.id))));
});
