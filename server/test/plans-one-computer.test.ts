import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Owner's decision « 1 pour tous » (docs/release/RECETTE.md D-23): every customer account has 1 computer awake at a time,
// whatever its plan. The plans' "computers awake" field (plans.max_awake_computers) is kept in the database (no row is
// rewritten, an older server still reads it) but never gives more than 1: capped when read and when saved, on the
// pricing page and in the account's view. A plan with 0 (no computer) keeps 0. Operators have no plan (unchanged).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-plans-one-pc-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.HOSTED_MODE = "1";
process.env.PUBLIC_URL = "https://bots.example.test";

const { q } = await import("../src/db.js");
const { users } = await import("../src/store.js");
const { config } = await import("../src/config.js");
const hosted = await import("../src/hosted.js");
const { pricingPage } = await import("../src/hostedpages.js");

const owner = users.create("owner@plans.test", "Owner", "x$not-a-password", "fr");
const client = users.create("client@plans.test", "Client", "x$not-a-password", "fr");

test("the seeded plans and an old row with 2 or no limit give 1 computer awake at a time; 0 stays 0", () => {
  for (const p of hosted.plans.list()) assert.ok(p.maxAwakeComputers !== null && p.maxAwakeComputers <= 1, `${p.id}: ${p.maxAwakeComputers}`);
  q.run("UPDATE plans SET max_awake_computers = 3 WHERE id = 'included'");
  q.run("UPDATE plans SET max_awake_computers = NULL WHERE id = 'byok'");
  assert.equal(hosted.plans.get("included")!.maxAwakeComputers, 1);
  assert.equal(hosted.plans.get("byok")!.maxAwakeComputers, 1);
  assert.equal(q.get<{ n: number }>("SELECT max_awake_computers AS n FROM plans WHERE id = 'included'")!.n, 3, "the stored row is not rewritten by a read");
  q.run("UPDATE plans SET max_awake_computers = 0 WHERE id = 'byok'");
  assert.equal(hosted.plans.get("byok")!.maxAwakeComputers, 0);
  q.run("UPDATE plans SET max_awake_computers = 1 WHERE id = 'byok'");
});

test("the admin plan editor cannot save more than 1 (the other limits are kept as typed)", () => {
  const p = hosted.plans.save({ id: "pro-four", kind: "included", nameFr: "Pro", nameEn: "Pro", maxAwakeComputers: 4, maxBots: 25, maxRoutines: 50, storageGb: 20 }, owner.id);
  assert.equal(p.maxAwakeComputers, 1);
  assert.equal(p.maxBots, 25);
  assert.equal(p.maxRoutines, 50);
  assert.equal(p.storageGb, 20);
  assert.equal(hosted.plans.save({ maxAwakeComputers: "" }, owner.id, "pro-four").maxAwakeComputers, 1, "no limit typed: still 1");
});

test("a customer on any plan may keep 1 computer awake; its view and the pricing page say 1", () => {
  for (const id of ["included", "byok", "pro-four"]) {
    q.run("DELETE FROM subscriptions WHERE user_id = ?", client.id);
    hosted.subscriptions.start(client.id, id);
    assert.equal(hosted.awakeLimitFor(client.id)?.max, 1, id);
    assert.equal(hosted.accountView(client.id).usage.maxAwake, 1, id);
  }
  assert.equal(hosted.awakeLimitFor(owner.id), null, "operators have no plan");
  for (const loc of ["fr", "en"] as const) {
    const page = pricingPage(loc, hosted.plans.offered(), hosted.hostedSettings.get());
    assert.doesNotMatch(page, /ordinateurs allumés à la fois|computers awake at a time|Ordinateurs sans limite du plan|Computers: no plan limit/);
    assert.match(page, loc === "fr" ? /1 ordinateur allumé à la fois/ : /1 computer awake at a time/);
  }
});

test("the pricing page: « Créer un compte » only while this server accepts new accounts", () => {
  const was = config.openSignup;
  try {
    for (const [loc, create, closed] of [["fr", "Créer un compte", "Inscriptions fermées"], ["en", "Create an account", "Sign-ups are closed"]] as const) {
      const page = () => pricingPage(loc, hosted.plans.offered(), hosted.hostedSettings.get());
      config.openSignup = true;
      assert.ok(page().includes(create) && page().includes("/?plan=") && !page().includes(closed), loc);
      config.openSignup = false;
      assert.ok(!page().includes(create) && !page().includes("/?plan=") && page().includes(closed), `${loc}: no button that leads to a refusal`);
    }
  } finally { config.openSignup = was; }
});
