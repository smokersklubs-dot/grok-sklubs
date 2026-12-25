import assert from "node:assert/strict";
import { test } from "node:test";
import { published, scenario } from "./fixtures/cut-approval-host.js";

// The server stops (SIGKILL, distinct processes, same database) around an action the owner has just approved. The bot
// must be free again after the restart, the approved action must never run twice, and one that never started must run.
// Here: the server stops during the action. Before it starts: approval-restart-early.test.ts.
for (const where of ["chat", "thread"] as const) {
  test(`${where}: the server dies during the approved action — the bot is free again, the action is not redone, Continue is offered`, { timeout: 120_000 }, async () => {
    await scenario(where, "cut-during", async (next) => {
      const seen = await next("restart");
      assert.equal(seen.paused, 0, "nothing holds the bot any more");
      assert.deepEqual(published, ["un"], "the approved action ran once; the one after it, never approved, did not run");
      assert.equal(seen.kept, 0, "the message kept behind the card is released");
      assert.ok(seen.asked.some((t) => t.includes("et ensuite, ça va ?")), JSON.stringify(seen.asked));
      assert.equal(seen.card.status, "allowed");
      assert.equal(seen.card.outcome, "uncertain", "the card does not leave the owner guessing");
      assert.ok(!seen.steps.includes("running") && !seen.steps.includes("waiting"), JSON.stringify(seen.steps));
      const offer = seen.notices.filter((n) => n.action?.kind === "continue" && n.action.status === "pending");
      assert.equal(offer.length, 1, JSON.stringify(seen.notices));
      assert.match(offer[0].text, /Le serveur a redémarré pendant que je faisais « .*publish note.* »\. Je ne le refais pas tout seul/);
      const after = await next("continue");
      assert.ok(after.asked.some((t) => t.includes("Before redoing anything, check the current state")), JSON.stringify(after.asked));
      assert.deepEqual(published, ["un"], "Continue checks first, it does not replay the action");
      const again = await next("restart");
      assert.equal(again.notices.filter((n) => n.action?.kind === "continue").length, 1, "one notice, not one per restart");
    });
  });
}

test("a bot already left stuck by an earlier restart is freed at the next one, without redoing the action", { timeout: 120_000 }, async () => {
  await scenario("chat", "cut-during", async (next) => {
    assert.equal((await next("as-before")).paused, 1);
    const seen = await next("restart");
    assert.equal(seen.paused, 0);
    assert.equal(seen.kept, 0);
    assert.ok(seen.asked.some((t) => t.includes("et ensuite, ça va ?")), JSON.stringify(seen.asked));
    assert.deepEqual(published, ["un"]);
    assert.equal(seen.notices.filter((n) => n.action?.kind === "continue").length, 1);
  });
});
