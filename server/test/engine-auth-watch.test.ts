import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// L190 — a subscription sign-in that ended is said before the routine, not after (engineauthwatch.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-enginewatch-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";

const { users, bots, rows } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { routines } = await import("../src/routines.js");
const { checkEngineSignIns, setStatusCheck, resetEngineWatch, LEAD_MIN, WARN_EVERY_MS } = await import("../src/engineauthwatch.js");

const owner = users.create("nuit@example.test", "Lemmy", hashPassword("owner-password-1"), "fr");
const nightBot = bots.create(owner.id, { name: "Veilleur", model: "claude-code:sonnet" });
const apiBot = bots.create(owner.id, { name: "Classique", model: "anthropic:claude-haiku-4-5" });
const nightly = routines.create(nightBot.id, { name: "Relance usine", prompt: "relance", trigger: "cron", schedule: "0 3 * * *", timezone: "Europe/Paris" });
const other = routines.create(apiBot.id, { name: "Rapport", prompt: "rapport", trigger: "cron", schedule: "0 3 * * *", timezone: "Europe/Paris" });

let signedIn: boolean | null = false;
const asked: string[] = [];
setStatusCheck(async (bot, engine) => { asked.push(`${bot.name}:${engine}`); return [{ engine, installed: true, signedIn, account: null, detail: null }]; });
const notices = (botId: string) => rows.list(botId, bots.byId(botId)!.generation, 50).filter((r) => r.body.kind === "notice").map((r) => (r.body as { text: string }).text);

test("a run due soon on a signed-out subscription: one warning in the owner's language, with the routine and its local time", async () => {
  resetEngineWatch();
  const now = Date.UTC(2026, 11, 8, 1, 40); // 02:40 in Paris
  const due = Date.UTC(2026, 11, 8, 2, 0); // 03:00 in Paris
  assert.deepEqual(await checkEngineSignIns([[nightly.id, due], [other.id, due]], now), [nightBot.id]);
  assert.deepEqual(asked, ["Veilleur:claude-code"], "a bot on an API model is never checked");
  const said = notices(nightBot.id);
  assert.equal(said.length, 1);
  assert.match(said[0], /Veilleur ne pourra pas faire sa routine « Relance usine » de 03:00 : sa connexion Claude a pris fin/);
  // The same slot is checked once; another slot within WARN_EVERY_MS says nothing more.
  assert.deepEqual(await checkEngineSignIns([[nightly.id, due]], now + 60_000), []);
  assert.deepEqual(await checkEngineSignIns([[nightly.id, due + 3600_000]], now + 3600_000), []);
  assert.equal(notices(nightBot.id).length, 1);
  // After WARN_EVERY_MS, still signed out: said again.
  const later = now + WARN_EVERY_MS + 60_000;
  assert.deepEqual(await checkEngineSignIns([[nightly.id, later + 10 * 60_000]], later), [nightBot.id]);
});

test("nothing when signed in, when it cannot be told, or when the run is not due soon", async () => {
  resetEngineWatch();
  asked.length = 0;
  const now = Date.UTC(2026, 11, 9, 1, 40);
  assert.deepEqual(await checkEngineSignIns([[nightly.id, now + (LEAD_MIN + 30) * 60_000]], now), []);
  assert.equal(asked.length, 0, "too far ahead: not even checked");
  signedIn = true;
  assert.deepEqual(await checkEngineSignIns([[nightly.id, now + 10 * 60_000]], now), []);
  signedIn = null;
  assert.deepEqual(await checkEngineSignIns([[nightly.id, now + 11 * 60_000]], now), []);
  assert.equal(asked.length, 2);
});
