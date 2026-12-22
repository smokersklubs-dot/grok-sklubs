import assert from "node:assert/strict";
import { test } from "node:test";
import { published, scenario } from "./fixtures/cut-approval-host.js";

// The server stops (SIGKILL, distinct processes, same database) around an action the owner has just approved. The bot
// must be free again after the restart, the approved action must never run twice, and one that never started must run.
// Here: the server stops before the action starts. During it: approval-restart.test.ts.
for (const cut of ["cut-before", "cut-starting"]) {
  test(`${cut}: the owner said yes, the server dies before the action started — it runs once after the restart`, { timeout: 120_000 }, async () => {
    await scenario("chat", cut, async (next) => {
      const seen = await next("restart");
      assert.deepEqual(published, ["un"], "the approved action is not lost");
      assert.equal(seen.card.status, "pending", "the second note of the batch now asks in its turn");
      assert.equal(seen.paused, 1);
      assert.equal(seen.kept, 1, "the message still waits behind the new card");
      assert.equal(seen.notices.filter((n) => n.action?.kind === "continue").length, 0);
    });
  });
}

test("answered, never used, and nothing left to pick it up (an earlier restart dropped it): the bot is freed, the action is offered, not done", { timeout: 120_000 }, async () => {
  await scenario("chat", "cut-starting", async (next) => {
    assert.equal((await next("as-before")).paused, 1);
    const seen = await next("restart");
    assert.equal(seen.paused, 0);
    assert.equal(seen.kept, 0);
    assert.ok(seen.asked.some((t) => t.includes("et ensuite, ça va ?")), JSON.stringify(seen.asked));
    assert.deepEqual(published, [], "a yes of before is not acted on out of the blue");
    assert.equal(seen.notices.filter((n) => n.action?.kind === "continue" && n.action.status === "pending").length, 1);
  });
});

test("… but one set aside on a usage cap's card waits for that card", { timeout: 120_000 }, async () => {
  await scenario("chat", "cut-starting", async (next) => {
    await next("on-a-cap");
    const seen = await next("restart");
    assert.equal(seen.paused, 1);
    assert.equal(seen.notices.filter((n) => n.action?.kind === "continue").length, 0);
    assert.deepEqual(published, []);
  });
});
