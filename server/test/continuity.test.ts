import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-continuity-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "http://127.0.0.1";
process.env.COMPUTER = "browser";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "demo:demo";
delete process.env.HOSTED_MODE;
const { api } = await import("../src/routes.js");
const { config } = await import("../src/config.js");
const { q, db } = await import("../src/db.js");
const { tasks, users, bots, botQueue, sections, paused, approvals, rows } = await import("../src/store.js");
const { commandView } = await import("../src/command.js");
const { records, recordTask, captureTurn, history, canUpdateTask, cancelTaskPlans } = await import("../src/tasktracking.js");
const { waitForReview, waitingItems, reviewWaiting, markDeferred } = await import("../src/continuityqueue.js");
const { updatePlan, checkContinuity } = await import("../src/continuity.js");
const { teamMemoryBlock } = await import("../src/teammemory.js");
const { scheduleCurrent } = await import("../src/tasktracking.js");
const { getLive } = await import("../src/bus.js");
const origin = process.env.PUBLIC_URL;
const call = (cookie: string, method: string, url: string, data?: unknown) =>
  api.request(url, {
    method,
    headers: { origin, host: "127.0.0.1", cookie, "content-type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
async function signup(name: string) {
  const res = await call("", "POST", "/auth/signup", {
    name,
    email: name + "@example.com",
    password: "mot-de-passe-test",
    locale: "fr",
  });
  const user = users.byId(((await res.json()) as any).user.id)!;
  return { user, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
const a = await signup("Alice"),
  b = await signup("Bob");
const bot = bots.create(a.user.id, { name: "Tests" });
const other = bots.create(b.user.id, { name: "Other" });
const now = Date.now(),
  day = 86400000;
process.once("exit", () => {
  db.close();
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

test("old tracking rows never stand in for activity, including duplicate titles", async () => {
  for (let i = 0; i < 2; ++i) {
    const t = tasks.create(bot.id, "Montage");
    q.run("UPDATE tasks SET updated_at=? WHERE id=?", now - 5 * day, t.id);
  }
  assert.ok(!getLive(bot.id)?.running);
  const c = commandView(a.user.id).cards.find((r) => r.botId === bot.id)!;
  assert.equal(c.state, "idle");
  assert.equal(c.missions, 0);
  assert.equal(records(a.user.id).filter((r) => r.stale).length, 2);
  assert.equal((await call("", "GET", "/continuity")).status, 401);
  assert.equal((await call(b.cookie, "GET", "/continuity/tasks/" + records(a.user.id)[0].id)).status, 404);
  assert.deepEqual(records(b.user.id), []);
});
test("preserves step references and requires the owner to verify a result", async () => {
  const t = tasks.create(bot.id, "Découpage");
  recordTask(t, bot, 0, { next: "Relire les sous-titres" });
  assert.equal(canUpdateTask(t.id, bot, 4), false);
  rows.append(bot, { kind: "step", callId: "x", tool: "video", label: "Video", status: "done", args: { token: "PRIVATE" } });
  captureTurn(bot, 0, t.updatedAt, false);
  const h = history(a.user.id, t.id);
  assert.equal(h.entries[0].note, "video · done");
  assert.ok(!JSON.stringify(h).includes("PRIVATE"));
  const body = { action: "verify", rev: 1, updated: t.updatedAt, proof: "Vérifié localement" };
  assert.equal((await call(b.cookie, "POST", "/continuity/tasks/" + t.id, body)).status, 404);
  assert.equal((await call(a.cookie, "POST", "/continuity/tasks/" + t.id, body)).status, 200);
  assert.equal((await call(a.cookie, "POST", "/continuity/tasks/" + t.id, body)).status, 409);
  assert.ok(records(a.user.id).find((x) => x.id === t.id)?.checked);
});
test("deadline prepares one private brief without model, dispatches exactly one scheduled turn and respects Stop", () => {
  Object.assign(config, { schedulerOff: false });
  const t = tasks.create(bot.id, "Rapport");
  updatePlan(
    a.user,
    t.id,
    { action: "plan", rev: 0, updated: t.updatedAt, next: "Vérifier", due: now + day, resume: now + 60000 },
    now,
  );
  let jobs = 0;
  checkContinuity(now, () => jobs++);
  assert.ok(
    records(a.user.id)
      .find((x) => x.id === t.id)
      ?.draft?.includes("Vérifier"),
  );
  checkContinuity(now + 100, () => jobs++);
  assert.equal(jobs, 0);
  assert.equal(history(a.user.id, t.id).entries.filter((x) => x.state === "draft").length, 1);
  checkContinuity(now + 60001, (id, which, trigger) => {
    assert.equal(which, bot.id);
    assert.equal(trigger.kind, "system");
    assert.equal(botQueue.status(id), "pending");
    assert.ok(trigger.kind === "system" && trigger.unattended && trigger.tainted);
    assert.ok(scheduleCurrent(bot, 0, t.id, id));
    assert.ok(!scheduleCurrent(bot, 1, t.id, id));
    assert.ok(!scheduleCurrent(other, 0, t.id, id));
    botQueue.done(id);
    jobs++;
  });
  checkContinuity(now + 120000, () => jobs++);
  assert.equal(jobs, 1);
  const p = tasks.create(bot.id, "Autre");
  updatePlan(
    a.user,
    p.id,
    { action: "plan", rev: 0, updated: p.updatedAt, next: "Edit", due: null, resume: now + day },
    now,
  );
  assert.equal(cancelTaskPlans(bot.id), 1);
  checkContinuity(now + day, () => assert.fail("stop ignored"));
});
test("a missed window never runs an old instruction", () => {
  const t = tasks.create(bot.id, "Test");
  updatePlan(
    a.user,
    t.id,
    { action: "plan", rev: 0, updated: t.updatedAt, next: "Edit", due: null, resume: now + 60000 },
    now,
  );
  checkContinuity(now + day, () => assert.fail("stale run"));
  assert.ok(records(a.user.id).find((x) => x.id === t.id)?.reason);
});
test("deferred jobs remain tied to their own approval, cannot be confused with approval or replayed twice", () => {
  const msg = { kind: "user" as const, text: "follow up" };
  const a1 = approvals.create(bot.id, a.user.id, bot.generation, 77, "shell_run");
  paused.set(bot.id, { approvalId: a1.id, thread: 0 });
  const ids: number[] = [];
  for (let i = 0; i < 46; i++) {
    const t = i < 10 ? msg : { kind: "bot" as const, text: "report", fromName: "peer", depth: 1 };
    const id = botQueue.add(bot.id, t)!;
    botQueue.defer(id);
    markDeferred(id, bot.generation);
    ids.push(id);
    assert.equal(waitForReview(id, bot, t), false);
  }
  const reviewTask = tasks.create(bot.id, "Review decisions");
  assert.deepEqual(history(a.user.id,reviewTask.id).decisions.map(d=>[d.thread,d.seq]),[[0,77]]);
  assert.throws(()=>history(b.user.id,reviewTask.id));
  assert.throws(()=>updatePlan(a.user,reviewTask.id,{action:"plan",rev:0,updated:reviewTask.updatedAt,next:"Recheck",due:null,resume:now+60000},now),/pending decisions/);
  const group = waitingItems(a.user.id)[0];
  assert.equal(group.count, 46);
  assert.equal(group.seq, 77);
  assert.equal(group.entries.filter((x) => x.kind === "user").length, 10);
  assert.deepEqual(waitingItems(b.user.id), []);
  const sent: number[] = [];
  assert.throws(() => reviewWaiting(b.user.id, ids[0], "dismiss", (id) => sent.push(id)));
  assert.throws(() => reviewWaiting(a.user.id, ids[0], "resume", (id) => sent.push(id)));
  reviewWaiting(a.user.id, ids[1], "dismiss", (id) => sent.push(id));
  assert.equal(botQueue.status(ids[1]), "done");
  assert.equal(approvals.byId(a1.id)?.status, "pending");
  paused.clear(bot.id);
  q.run("UPDATE approvals SET status='denied' WHERE id=?", a1.id);
  assert.equal(waitForReview(ids[0], bot, msg, now + 2 * day), true);
  assert.ok(!botQueue.unfinished().find((x) => x.id === ids[0]));
  reviewWaiting(a.user.id, ids[0], "resume", (id) => sent.push(id));
  assert.throws(() => reviewWaiting(a.user.id, ids[0], "resume", (id) => sent.push(id)));
  assert.deepEqual(sent, [ids[0]]);
  assert.equal(botQueue.status(ids[0]), "pending");
  botQueue.done(ids[0]);
});
test("a project decision reaches its bots only after an explicit save", async () => {
  const project = sections.create(a.user.id, "Films");
  const x = bots.create(a.user.id, { name: "Video", sectionId: project.id });
  const y = bots.create(a.user.id, { name: "Review", sectionId: project.id });
  q.run("UPDATE bots SET section_id=? WHERE id IN (?,?)", project.id, x.id, y.id);
  const url = "/continuity/project/" + x.id;
  const data = { kind: "decision", project: project.id, text: "Use subtitles for silent playback." };
  assert.equal((await call(b.cookie, "POST", url, data)).status, 404);
  assert.equal((await call(a.cookie, "POST", url, data)).status, 200);
  assert.ok(teamMemoryBlock(bots.byId(y.id)!).includes(data.text));
  assert.ok(!teamMemoryBlock(other).includes(data.text));
  assert.ok(!teamMemoryBlock(bot).includes(data.text));
});

test("a busy lane schedules a bounded follow-up, and an expired queued task cannot start", () => {
  const t = tasks.create(bot.id, "Rendu");
  updatePlan(
    a.user,
    t.id,
    { action: "plan", rev: 0, updated: t.updatedAt, next: "Relire", due: null, resume: now + 60000 },
    now,
  );
  const ahead = botQueue.add(bot.id, { kind: "user", text: "busy" })!;
  checkContinuity(now + 60001, () => assert.fail("busy"));
  assert.equal(records(a.user.id).find((x) => x.id === t.id)?.resume, now + 120001);
  botQueue.done(ahead);
  let jobs = 0;
  checkContinuity(now + 120002, (id) => {
    jobs++;
    q.run("UPDATE task_continuity SET scheduled_at=? WHERE task=?", Date.now() - 4000000, t.id);
    assert.ok(!scheduleCurrent(bot, 0, t.id, id));
    botQueue.done(id);
  });
  assert.equal(jobs, 1);
});
test("file checks flag only linked unavailable or empty library entries", async () => {
  const { saveFile } = await import("../src/computer.js");
  const t = tasks.create(bot.id, "Fichiers");
  recordTask(t, bot, 0, {});
  saveFile(bot.id, "empty.txt", "");
  saveFile(bot.id, "ok.txt", "ok");
  rows.append(bot, { kind: "step", callId: "y", tool: "video", label: "Video", status: "done", args: {} });
  captureTurn(bot, 0, t.updatedAt, false);
  const changes = ["files/empty.txt", "files/ok.txt", "files/missing.txt", "code/main.ts"].map((path) => ({
    path,
    change: "added" as const,
    added: 0,
    removed: 0,
    binary: false,
    oldSize: null,
    newSize: 0,
  }));
  rows.append(bot, {
    kind: "card",
    card: { type: "files", status: "available", baseId: "a", snapId: "b", more: 0, files: changes },
  });
  const report = history(a.user.id, t.id);
  assert.deepEqual(report.files[0].missing, ["files/missing.txt"]);
  assert.deepEqual(report.files[0].empty, ["files/empty.txt"]);
  updatePlan(
    a.user,
    t.id,
    { action: "plan", rev: 1, updated: t.updatedAt, next: "Vérifier", due: now + 60000, resume: null },
    now,
  );
  checkContinuity(now);
  assert.match(records(a.user.id).find((x) => x.id === t.id)?.draft ?? "", /Fichiers indisponibles .*missing.txt/);
});
test("a CPU text turn receives exact arithmetic, not arbitrary evaluation", async () => {
  const { triggerMessage } = await import("../src/agent/turn-request.js");
  const { checkedCalculation } = await import("../src/agent/calculation.js");
  assert.match(triggerMessage({ kind: "user", text: "Calcule (10,2 + 0,1) × 3" }), /exact result = 30.9/);
  assert.equal(checkedCalculation("calculate 1 / 3"), "1/3");
  assert.equal(checkedCalculation("compute -10-2*3"), "-16");
  for (const text of [
    "6/7/28",
    "1+1",
    "calcule 1/0",
    "calcule 3 + alert(1)",
    "calcule 100 EUR + 20",
    "calcule 1 4*5",
    "calcule 15 / (3-3)",
  ])
    assert.equal(checkedCalculation(text), undefined);
});
