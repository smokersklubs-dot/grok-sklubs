import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The free plan's share of the server (freeshare.ts), when its accounts have a computer of their own
// (FREE_PLAN_COMPUTER=personal), against a fake `docker` on the PATH: together they take part of the places only, their
// background jobs end sooner, and they may have their own monthly hours. Paying accounts keep the server's limits.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-freeshare-"));
process.env.DATA_DIR = path.join(root, "data");
Object.assign(process.env, {
  SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "linux", BOT_LINK: "socket", COMPUTER_DISK_MIN_MB: "1",
  HOSTED_MODE: "1", FREE_PLAN_COMPUTER: "personal", MAX_DESKTOPS: "4", COMPUTER_WAIT_SEC: "1", DEFAULT_MODEL: "demo:demo", DEMO_MODE: "1",
});
for (const k of ["JOB_MAX_HOURS", "COMPUTER_HOURS_MONTH", "FREE_PLAN_DESKTOPS", "FREE_PLAN_JOB_HOURS", "FREE_PLAN_HOURS_MONTH", "MAX_DESKTOPS_PER_ACCOUNT", "MAX_DESKTOPS_PER_ACCOUNT_OPERATOR"]) delete process.env[k];
const S = path.join(root, "docker"), bin = path.join(root, "bin");
for (const d of [path.join(S, "on"), path.join(S, "made"), bin]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(bin, "docker"), `#!/bin/sh
S="${S}"
last() { for a in "$@"; do :; done; echo "$a"; }
case "$1" in
  version) echo 27.0.0;;
  image) echo "sha256:0123456789abcdef0123";;
  network) echo '{"com.docker.network.bridge.enable_icc":"false"}';;
  volume) echo "$(last "$@")";;
  inspect) n=$(last "$@"); [ -e "$S/made/$n" ] || { echo "No such object" >&2; exit 1; }
      case "$*" in *Labels*) echo '{}';; *) [ -e "$S/on/$n" ] && echo true || echo false;; esac;;
  start) : > "$S/on/$(last "$@")";;
  stop) rm -f "$S/on/$(last "$@")";;
  rm) n=$(last "$@"); rm -f "$S/on/$n" "$S/made/$n";;
  run) n=$(echo "$*" | sed 's/.*--name \\([^ ]*\\) .*/\\1/'); : > "$S/made/$n"; : > "$S/on/$n";;
  exec) case "$*" in *screen-relay*) while [ -e "$S/on/$3" ]; do sleep 0.1; done;; *'for id in'*) for a in "$@"; do case "$a" in job-*) echo "$a run";; esac; done;; esac;;
esac
exit 0
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

const { q } = await import("../src/db.js");
const { users, bots } = await import("../src/store.js");
const { initComputer, workspaceOf } = await import("../src/computer.js");
const { linuxShell, linuxScreen, containerName, setTaskRunning, serverPlacesFor, serverTiming } = await import("../src/linux.js");
await import("../src/accountcomputers.js");
const { jobs, pollJobs } = await import("../src/jobs.js");
const hours = await import("../src/computerhours.js");
const hosted = await import("../src/hosted.js");
const { postBusyNotice } = await import("../src/agent/computerblock.js");
serverTiming.stepMs = 50;

users.create("operator@example.test", "Operator", "x", "fr");
const account = (name: string, plan: string) => { const u = users.create(`${name}@example.test`, name, "x", "fr"); hosted.subscriptions.start(u.id, plan); return bots.create(u.id, { name, primary: true }); };
const free = ["f1", "f2", "f3", "f4"].map((n) => account(n, "free"));
const paid = ["p1", "p2", "p3"].map((n) => account(n, "included"));
await initComputer(new Map([...free, ...paid].map((b) => [b.id, b.userId])));
const working = new Set<string>();
setTaskRunning((botId: string) => working.has(botId));
const on = (b: { id: string }) => existsSync(path.join(S, "on", containerName(b.id)));
/** Wakes the bot's computer and keeps it busy (a task). */
const work = async (b: { id: string; userId: string }) => {
  working.add(b.id);
  try { await linuxShell(b.id, b.userId, workspaceOf(b.id), "true", 10); return null; } catch (err) { working.delete(b.id); return err as Error; }
};

test("the free plan's accounts share part of the places: a paying one still gets its computer", async () => {
  const refused = [];
  for (const b of free) refused.push(await work(b));
  for (const b of paid.slice(0, 2)) assert.equal(await work(b), null, "a paying account finds a place");
  assert.deepEqual(refused.map((e) => e?.name ?? null), [null, null, "ComputersBusyError", "ComputersBusyError"]);
  assert.match(refused[2]!.message, /free plan/);
  postBusyNotice(free[2], "fr", refused[2]);
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND body LIKE '%offre Gratuit%'", free[2].id), "said in the account's language");
  // Idle, a free one gives its place to the next free one, and nothing busy is ever stopped.
  working.delete(free[0].id);
  assert.equal(await work(free[2]), null);
  assert.deepEqual([free[0], free[1], free[2], ...paid.slice(0, 2)].map(on), [false, true, true, true, true]);
  // The server is full: a paying account takes an idle free computer.
  working.delete(free[1].id);
  assert.equal(await work(paid[2]), null);
  assert.deepEqual([free[1], free[2], ...paid].map(on), [false, true, true, true, true]);
  // The operator chooses the number.
  for (const b of paid) { working.delete(b.id); await linuxScreen.sleep(b.id); }
  process.env.FREE_PLAN_DESKTOPS = "3";
  assert.equal(await work(free[0]), null); assert.equal(await work(free[1]), null);
  assert.ok(await work(free[3]));
  delete process.env.FREE_PLAN_DESKTOPS;
  working.clear();
  for (const b of [...free, ...paid]) await linuxScreen.sleep(b.id);
});

test("a free account's card goes on by itself only when the free plan's own share has a place, even on a server with empty ones", async () => {
  assert.deepEqual([free[2], paid[0]].map((b) => serverPlacesFor(b.userId)), [2, 4]);
  assert.equal(await work(free[0]), null); assert.equal(await work(free[1]), null);
  assert.deepEqual([free[2], paid[0]].map((b) => serverPlacesFor(b.userId)), [0, 2], "two empty places, none for the free plan");
  working.delete(free[0].id);
  assert.deepEqual([free[2], paid[0]].map((b) => serverPlacesFor(b.userId)), [1, 3], "an idle free computer gives its place");
  assert.equal(await work(paid[0]), null); assert.equal(await work(paid[1]), null); assert.equal(await work(paid[2]), null);
  assert.equal(serverPlacesFor(free[2].userId), 0, "the server is full of busy computers");
  working.clear();
  for (const b of [...free, ...paid]) await linuxScreen.sleep(b.id);
});

test("a free account's background job ends after one hour; a paying one keeps the server's limit", async () => {
  for (const b of [free[0], paid[0]]) {
    assert.equal(await work(b), null);
    q.run("INSERT INTO bot_jobs (id, bot_id, user_id, command, started_at, thread, origin, tainted) VALUES (?, ?, ?, 'work', ?, 0, '', 0)", `job-${b.id}`, b.id, b.userId, Date.now() - 61 * 60_000);
  }
  await pollJobs();
  assert.equal(jobs.byId(`job-${free[0].id}`)!.status, "stopped");
  assert.match(jobs.byId(`job-${free[0].id}`)!.note, /1 h/);
  assert.equal(jobs.byId(`job-${paid[0].id}`)!.status, "running");
  jobs.end(`job-${paid[0].id}`, "done", 0);
});

test("the free plan's own monthly hours: paying accounts are not concerned, and work under way ends one job's length later at most", async () => {
  process.env.FREE_PLAN_HOURS_MONTH = "2";
  assert.equal(hours.capOf(free[0].userId), 2);
  assert.equal(hours.hoursView(free[0].userId).operatorCapHours, 2);
  assert.equal(hours.capOf(paid[0].userId), null);
  const machine = (b: { id: string; userId: string }) => ({ key: b.id, userId: b.userId, busy: 1, power: "running", lastUsedAt: 0 }) as any;
  const slept: string[] = [], tick = (h: number) => {
    q.run("INSERT INTO computer_hours (user_id, month, ms) VALUES (?, ?, ?) ON CONFLICT(user_id, month) DO UPDATE SET ms = excluded.ms", free[0].userId, hours.monthOf(), h * 3_600_000);
    return hours.tickComputerHours(Date.now(), [machine(free[0])], async (k) => { slept.push(k); });
  };
  await tick(2.5);
  assert.match(hours.wakeRefusal(free[0].userId, "fr")!.message, /2 h/);
  assert.deepEqual(slept, [], "the work under way goes on");
  await tick(3.1);
  assert.deepEqual(slept, [free[0].id]);
  delete process.env.FREE_PLAN_HOURS_MONTH;
  assert.equal(hours.capOf(free[0].userId), null, "none unless the operator sets it");
});

test("every one of these settings can be set on the server (docker-compose files)", () => {
  for (const f of ["docker-compose.coolify.yml", "docker-compose.vps.yml"]) {
    const text = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
    for (const k of ["JOB_MAX_HOURS", "JOBS_PER_BOT", "COMPUTER_HOURS_MONTH", "FREE_PLAN_DESKTOPS", "FREE_PLAN_JOB_HOURS", "FREE_PLAN_HOURS_MONTH"]) assert.match(text, new RegExp(`^\\s+${k}: "\\$\\{SKLUBOT_${k}:-`, "m"), `${f}: ${k}`);
  }
});
