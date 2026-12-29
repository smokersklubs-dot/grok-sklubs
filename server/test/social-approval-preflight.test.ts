import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { socialStudio } from "../src/migrations/social-studio-candidate.js";
import { createSocialStore, SocialError } from "../src/social-store.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('owner'),('other')");
  socialStudio(db);
  const add = db.prepare("INSERT INTO social_accounts(id, owner_id, network, external_id, handle, display_name, creds_enc, created_at, updated_at) VALUES (?, ?, 'bluesky', ?, ?, ?, 'test-no-credential', 0, 0)");
  add.run("a_ready", "owner", "a", "a", "A");
  add.run("z_wait", "owner", "z", "z", "Z");
  const social = createSocialStore(db);
  const p = social.posts.create("owner", { text: "A test post", scheduledAt: new Date(Date.now() + 60_000).toISOString(), accounts: ["a_ready", "z_wait"] }, "user");
  const pending = social.posts.requestApproval("owner", p.id, "user");
  const hashes = Object.fromEntries(pending.deliveries.map(d => [d.accountId, d.contentHash]));
  const view = () => social.posts.view("owner", p.id)!;
  const approve = (accountIds = ["a_ready", "z_wait"]) => social.posts.decide("owner", p.id, "approved", "user:owner", { accountIds, expectHash: hashes });
  return { db, social, p, view, approve };
}

test("a connection that needs attention after approval was requested blocks the whole selected set", () => {
  const f = fixture();
  try {
    f.social.accounts.mark("owner", "z_wait", "needs_reauth", "refresh failed");
    assert.throws(() => f.approve(), (e: unknown) => e instanceof SocialError && e.status === 422 && e.issues?.z_wait?.some(i => i.code === "needsReauth") === true);
    assert.deepEqual(f.view().deliveries.map(d => [d.accountId, d.status, d.approval?.status, d.nextTryAt]), [
      ["a_ready", "awaiting_approval", "pending", null], ["z_wait", "awaiting_approval", "pending", null],
    ]);
    assert.deepEqual(f.social.pub.due(Date.now() + 120_000), []);
    f.social.accounts.mark("owner", "z_wait", "connected", null);
    f.approve();
    assert.deepEqual(f.view().deliveries.map(d => d.status), ["scheduled", "scheduled"]);
  } finally { f.db.close(); }
});

test("updated network limit blocks approval without modifying a matching content hash", () => {
  const f = fixture();
  try {
    const before = f.view().deliveries.find(d=>d.accountId === "z_wait")!.contentHash;
    f.db.prepare("UPDATE social_accounts SET meta = ? WHERE id = ?").run(JSON.stringify({maxChars:"2"}), "z_wait");
    assert.throws(() => f.approve(), (e: unknown) => e instanceof SocialError && e.status === 422 && e.issues?.z_wait?.some(i => i.code === "tooLong") === true);
    assert.equal(f.view().deliveries.find(d => d.accountId === "z_wait")!.contentHash, before);
    assert.deepEqual(f.view().deliveries.map(d => d.status), ["awaiting_approval","awaiting_approval"]);
  } finally { f.db.close(); }
});

test("explicit valid subset still schedules; rejecting an unavailable delivery remains possible", () => {
  const f = fixture();
  try {
    f.social.accounts.mark("owner", "z_wait", "needs_reauth", "refresh failed");
    f.approve(["a_ready"]);
    f.social.posts.decide("owner", f.p.id, "rejected", "user:owner", { accountIds: ["z_wait"] });
    assert.deepEqual(f.view().deliveries.map(d => [d.accountId,d.status]), [["a_ready","scheduled"],["z_wait","draft"]]);
    assert.throws(() => f.social.posts.decide("other", f.p.id, "approved", "user:other"), (e: unknown) => e instanceof SocialError && e.status === 404);
  } finally { f.db.close(); }
});
