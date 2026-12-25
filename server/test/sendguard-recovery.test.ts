import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

test("one simulated effect across a lost response and two cold restarts, then owner confirmation", () => {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-send-restart-"));
  const body = `
    import assert from "node:assert/strict";
    import { appendFileSync } from "node:fs";
    import { users, bots } from "./src/store.ts";
    import { q } from "./src/db.ts";
    import { actionHash, executions, sweepUncertain } from "./src/agent/executions.ts";
    import { onceOnly, alreadySent, confirmReservedSend, sendKey } from "./src/agent/sendguard.ts";
    const phase = Number(process.argv[1]);
    const email = "lost-response@example.invalid";
    const user = users.byEmail(email) ?? users.create(email, "Test", "x");
    const id = q.get("SELECT id FROM bots WHERE user_id = ?", user.id)?.id;
    const bot = id ? bots.byId(id) : bots.create(user.id, {name:"Test"});
    const call = {type:"tool_use", id:"test", name:"sms_send", input:{to:"+33700000007", text:"Message"}};
    const dispatch = async () => {
      appendFileSync(process.env.DATA_DIR + "/effects", "sent\\n");
      if (phase === 0) process.exit(0); // response lost before the send or the execution can be recorded
      return {content:"ok"};
    };
    if (phase === 0) {
      const exec = executions.begin(bot, { tool:call.name, hash: actionHash(call.name, call.input), label:"SMS", detail:"", thread:0 });
      await onceOnly(bot, call, undefined, dispatch, exec);
      assert.fail("first process should have stopped");
    }
    assert.equal(sweepUncertain(), phase === 1 ? 1 : 0);
    const pending = q.get("SELECT execution_id FROM send_reservations WHERE user_id = ?", user.id);
    assert.ok(pending);
    assert.equal((await onceOnly(bot, call, undefined, dispatch)).isError, true);
    if (phase === 2) {
      confirmReservedSend(executions.owned(user.id, pending.execution_id));
      assert.ok(alreadySent(user.id, sendKey(call)));
      assert.equal((await onceOnly(bot, call, undefined, dispatch)).isError, true);
      assert.equal(q.get("SELECT COUNT(*) AS n FROM send_reservations").n, 0);
    }
    process.exit(0);
  `;
  try {
    for (const phase of [0, 1, 2]) {
      execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", body, String(phase)], {
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        env: {
          PATH: process.env.PATH, SESSION_SECRET: "send-restart-secret-send-restart-secret",
          DATA_DIR: dir, NO_SCHEDULER: "1", COMPUTER: "browser",
        },
        timeout: 30_000,
      });
    }
    assert.equal(readFileSync(join(dir, "effects"), "utf8"), "sent\n");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
