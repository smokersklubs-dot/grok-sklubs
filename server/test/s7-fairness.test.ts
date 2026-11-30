import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Mission § 7 (robustness), point 7 — queue fairness between accounts: one account flooding the server with routines
// must not starve another account's routine of the same minute. Routines due together start ROUTINE_START_GAP_MS
// apart (load fix 6, scheduler.ts); before this change they started in one first-come line, so an account with N
// routines at 9:00 pushed another account's single 9:00 routine back by N × the gap (200 routines: 30 s; 2,000: 5 min),
// and the catch-up after a restart (30 s apart) by N × 30 s. Now each start goes to the next account in turn.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-s7-fair-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.DEFAULT_MODEL = "demo:demo";
process.env.DEMO_MODE = "1";
process.env.COMPUTER = "browser";
process.env.ROUTINE_START_GAP_MS = "40";
delete process.env.NO_SCHEDULER; // schedule() fills its due times (the scheduler's own timers are never started here)

const { users, bots } = await import("../src/store.js");
const { routines, runs } = await import("../src/routines.js");
const { schedule, dueAt, tickRoutines, startsWaiting, interleaveByAccount } = await import("../src/scheduler.js");

async function until<T>(fn: () => T | Promise<T>, what: string, ms = 20_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 20)); }
}

const flooder = users.create("flood@example.test", "Flo", "x$not-a-password", "fr");
const quiet = users.create("quiet@example.test", "Quentin", "x$not-a-password", "fr");
const third = users.create("third@example.test", "Thea", "x$not-a-password", "fr");

test("one account's burst of routines at 9:00 does not push another account's 9:00 routine to the back", async () => {
  // The flooder's routines are scheduled first (so, before this fix, they all started before the others).
  const many = Array.from({ length: 12 }, (_, i) => {
    const b = bots.create(flooder.id, { name: `Rafale ${i}` });
    return routines.create(b.id, { name: `Rafale ${i}`, prompt: "Dis bonjour", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  });
  const mine = routines.create(bots.create(quiet.id, { name: "Seul" }).id, { name: "Mon point du matin", prompt: "Dis bonjour", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  const theirs = routines.create(bots.create(third.id, { name: "Autre" }).id, { name: "Leur point", prompt: "Dis bonjour", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  for (const r of [...many, mine, theirs]) schedule(r.id);
  const slot = dueAt(mine.id)!;
  assert.ok([...many, theirs].every((r) => dueAt(r.id) === slot), "all due at the same minute");
  tickRoutines(slot);
  assert.ok(startsWaiting() >= many.length, "the burst is still spread out (load fix 6 kept)");
  await until(() => startsWaiting() === 0 && [...many, mine, theirs].every((r) => runs.list(r.id).length >= 1), "every routine started");
  const order = [...many, mine, theirs].map((r) => ({ id: r.id, at: runs.list(r.id)[0].at })).sort((a, b) => a.at - b.at).map((x) => x.id);
  assert.ok(order.indexOf(mine.id) <= 2, `the quiet account's routine starts among the first three, not after the ${many.length} of the flooder (place ${order.indexOf(mine.id) + 1})`);
  assert.ok(order.indexOf(theirs.id) <= 2, `the third account's too (place ${order.indexOf(theirs.id) + 1})`);
  // Every routine still starts once, none is lost or doubled.
  for (const r of [...many, mine, theirs]) assert.equal(runs.list(r.id).length, 1, "once each");
  for (const r of [...many, mine, theirs]) { routines.update(r.id, { enabled: false }); schedule(r.id); }
});

test("the catch-up after a restart takes the accounts in turn (each account's own order kept)", () => {
  const items = [
    ...Array.from({ length: 5 }, (_, i) => ({ account: "flood", n: i })),
    { account: "quiet", n: 0 },
    { account: "third", n: 0 }, { account: "third", n: 1 },
  ];
  const fair = interleaveByAccount(items, (x) => x.account);
  assert.equal(fair.length, items.length, "nothing lost, nothing doubled");
  assert.deepEqual(fair.slice(0, 3).map((x) => x.account).sort(), ["flood", "quiet", "third"], "one of each account first");
  for (const a of ["flood", "quiet", "third"]) assert.deepEqual(fair.filter((x) => x.account === a).map((x) => x.n), items.filter((x) => x.account === a).map((x) => x.n), `${a}: its own order`);
  assert.deepEqual(interleaveByAccount([], (x: { a: string }) => x.a), []);
});
