import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import type { Evolution } from "../src/clientshared/evolution.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "method-activation-"));
Object.assign(process.env, {
  DB_PATH: ":memory:", DEFAULT_MODEL: "demo",
  SESSION_SECRET: "method-activation-test-secret-fictitious", NO_SCHEDULER: "1", COMPUTER: "browser", EMAIL_VERIFICATION: "0",
});
for (const key of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOWED_EMAILS"]) delete process.env[key];
const { api } = await import("../src/routes.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { rules } = await import("../src/rules.js");
const { createGoal } = await import("../src/agent/goals.js");
const { recordLesson, weekReview, answerProposal } = await import("../src/agent/worklessons.js");
const user = users.create("method@example.invalid", "Fiction", "no-login");
const cookie = SESSION_COOKIE + "=" + createSession(user.id).token;
const objective = "Prépare un devis pour ces produits";

async function request(path: string, method = "GET", data?: object, status = 200) {
  const res = await api.request(path, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
  assert.equal(res.status, status);
  return res.json();
}

function fixture() {
  const bot = bots.create(user.id, { name: "Juno", model: "demo" });
  const at = Date.now() - 10_000;
  let serial = 0;
  function lesson(when: number, success = true, id = bot.id + "-" + (++serial)) {
    recordLesson({ id, botId: bot.id, userId: user.id, status: success ? "complete" : "blocked", objective,
      summary: "", evidence: "", reason: success ? "" : "Grille locale manquante" }, when);
  }
  lesson(at - 2, false);
  lesson(at - 1, false);
  const proposal = weekReview(user.id, at).proposals.find(p => p.botId === bot.id)!;
  const rule = answerProposal(user.id, proposal.key, true, at).rule!;
  const url = "/bots/" + bot.id + "/evolution";
  const read = async () => (await request(url+"?view=profile") as Evolution).methods;
  const patch = (data: object) => request("/rules/" + rule.id, "PATCH", data);
  const withdraw = (revision: string, status = 200) => request(url + "/methods/" + rule.id + "/withdraw", "POST", { revision }, status);
  return { bot, rule, at, lesson, read, patch, withdraw };
}

test("settings and evolution share pauses, skip work crossing them and reject pre-pause revisions", async () => {
  const { bot, rule, at, lesson, read, patch, withdraw } = fixture();
  lesson(at + 1);
  const first = (await read())[0];
  assert.equal(first.after.total, 1);
  const crossing = createGoal(bot, { thread: 0, origin: "user", objective });
  await patch({ enabled: false });
  const pause = q.get<{ t: number }>("SELECT disabled_at t FROM lesson_method_links WHERE rule_id=?", rule.id)!.t;
  assert.ok(pause >= at);
  lesson(pause);
  await wait(5);
  assert.equal((await read())[0].after.total, 1);
  await patch({ enabled: true });
  await withdraw(first.revision, 409);
  const resumed = Date.now();
  q.run("UPDATE bot_goals SET status='complete',created_at=?,updated_at=? WHERE id=?", at + 2, resumed, crossing.id);
  lesson(resumed, true, crossing.id);
  lesson(resumed);
  const second = (await read())[0];
  assert.equal(second.enabled, true);
  assert.equal(second.after.total, 2);
  assert.notEqual(second.revision, first.revision);
  await wait(5);
  await withdraw(second.revision);
  lesson(Date.now());
  await wait(5);
  await patch({ enabled: true });
  lesson(Date.now());
  const third = (await read())[0];
  assert.equal(third.before.blocked, 2);
  assert.equal(third.after.total, 3);
  await withdraw(second.revision, 409);
  rules.remove(rule.id);
  assert.equal(q.get("SELECT 1 FROM lesson_method_pauses WHERE rule_id=?", rule.id), undefined);
});

test("scope and content edits detach comparisons, failed edits are atomic, unchanged fields preserve them", async () => {
  for (const edit of [{ trigger: "email" }, { text: "Vérifie les délais." }]) {
    const { rule, read, patch, withdraw } = fixture();
    const first = (await read())[0];
    assert.throws(() => rules.update(rule.id, { text: "Interrompu", enabled: false, botId: "absent" }), /FOREIGN KEY/);
    await patch({ text: rule.text, trigger: null, enabled: true });
    assert.equal((await read())[0].revision, first.revision);
    await patch(edit);
    assert.deepEqual(await read(), []);
    await withdraw(first.revision, 409);
    await patch({ text: rule.text, trigger: null });
    await withdraw(first.revision, 409);
    assert.equal(rules.owned(user.id, rule.id)?.enabled, true);
  }
});

test("a full later window cannot evict the earlier comparison", async () => {
  const { at, lesson, read } = fixture();
  q.tx(() => { for (let i = 1; i <= 501; i++) lesson(at + i); });
  const result = (await read())[0];
  assert.equal(result.before.blocked, 2);
  assert.equal(result.after.completed, 500);
});
