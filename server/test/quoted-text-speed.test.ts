/** Quoted passages are taken out of every reply before it is checked. A long run of opening quotes that never close must
 * not make the server search the rest of the text again from each of them: one reply would hold up every account. */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sklubot-quoted-text-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-quoted-text", NO_SCHEDULER: "1", COMPUTER: "browser" });
const { claimsReminder } = await import("../src/agent/reminderproof.js");
after(() => rmSync(dir, { recursive: true, force: true }));

test("a long reply full of unclosed quotes is read in one pass", () => {
  for (const quote of ["«", "“"]) {
    const from = performance.now();
    assert.equal(claimsReminder(quote.repeat(200_000)), false);
    const took = performance.now() - from;
    assert.ok(took < 2_000, `${quote} : ${Math.round(took)} ms`);
  }
});

test("a quoted promise is still not a promise, an unquoted one still is", () => {
  for (const text of ["Il a écrit « je te rappellerai demain ».", "She said “I will remind you”.", "« a « je te rappellerai » b »"])
    assert.equal(claimsReminder(text), false, text);
  for (const text of ["Je te rappellerai demain.", "« Bonjour » : je te rappellerai demain.", "“Hi”, I will remind you."])
    assert.equal(claimsReminder(text), true, text);
});
