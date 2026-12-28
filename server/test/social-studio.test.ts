// Social Studio: approvals bound to the exact content, idempotent publishing (timeouts, retries, restarts), owner
// isolation, OAuth with PKCE, rate limits, disconnect. An in-memory database with the real migration; the local
// sandbox network and recorded answers stand in for the networks.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-social-"));
process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
// The providers in this isolated test are the local sandbox or a fake Http supplied explicitly below.
process.env.SOCIAL_SANDBOX = "1";
process.env.SOCIAL_REMOTE_NETWORKS = "sandbox,medium,mastodon,x";
const { socialStudio } = await import("../src/migrations/social-studio-candidate.js");
const { createSocialStore, SocialError, sharedAppKeys, sharedAppEnvNames } = await import("../src/social-store.js");
const { createPublisher, LEASE_MS } = await import("../src/social-publisher.js");
const { sandboxState } = await import("../src/social-net-sandbox.js");
const { authorizeUrl, finishOAuth, pkceChallenge } = await import("../src/social-oauth.js");
const { AmbiguousError } = await import("../src/social-types.js");
import type { Http, HttpReq } from "../src/social-types.js";

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users (id TEXT PRIMARY KEY); INSERT INTO users VALUES ('owner_A'), ('owner_B');");
  socialStudio(db);
  const store = createSocialStore(db);
  const acc = store.accounts.upsert("owner_A", "sandbox", { externalId: "sb_a", handle: "@test", displayName: "Test", creds: { token: "T" }, scopes: ["sandbox.write"] });
  sandboxState.posts.length = 0; sandboxState.failNext.length = 0; sandboxState.calls = 0;
  return { db, store, acc };
}
const noHttp: Http = async (r) => { throw new Error(`no http expected: ${r.url}`); };
const past = () => new Date(Date.now() - 60_000).toISOString();
function approvedPost(store: ReturnType<typeof setup>["store"], accountId: string, text = "Bonjour") {
  const p = store.posts.create("owner_A", { text, scheduledAt: past(), accounts: [accountId] }, "user");
  store.posts.requestApproval("owner_A", p.id, "agent:bot1");
  return store.posts.decide("owner_A", p.id, "approved", "user:owner_A");
}

test("approval is bound to the exact content: an edit revokes it, the publisher refuses without it", async () => {
  const { store, acc } = setup();
  const p = store.posts.create("owner_A", { text: "Version 1", scheduledAt: past(), accounts: [acc.id] }, "agent:bot1");
  assert.equal(p.status, "draft");
  const asked = store.posts.requestApproval("owner_A", p.id, "agent:bot1");
  assert.equal(asked.deliveries[0].status, "awaiting_approval");
  // Only a signed-in owner decides; an agent or a workflow cannot.
  assert.throws(() => store.posts.decide("owner_A", p.id, "approved", "agent:bot1"), (e: unknown) => e instanceof SocialError && e.status === 403);
  // The owner saw an older hash: nothing is approved.
  assert.throws(() => store.posts.decide("owner_A", p.id, "approved", "user:owner_A", { expectHash: { [acc.id]: "0".repeat(64) } }), /changed/);
  const ok = store.posts.decide("owner_A", p.id, "approved", "user:owner_A", { expectHash: { [acc.id]: asked.deliveries[0].contentHash } });
  assert.equal(ok.deliveries[0].status, "scheduled");
  // Editing after approval: approval revoked, back to draft.
  const edited = store.posts.update("owner_A", p.id, ok.revision, { text: "Version 2" }, "agent:bot1");
  assert.equal(edited.deliveries[0].status, "draft");
  assert.equal(edited.deliveries[0].approval?.status, "revoked");
  // Moving it in time is an edit too.
  store.posts.requestApproval("owner_A", p.id, "user");
  const again = store.posts.decide("owner_A", p.id, "approved", "user:owner_A");
  const moved = store.posts.reschedule("owner_A", p.id, again.revision, new Date(Date.now() - 30_000).toISOString(), "user");
  assert.equal(moved.deliveries[0].status, "draft");
  // A delivery forced to « scheduled » without a valid approval is sent back to draft, never published.
  const { db } = { db: null };
  void db;
  const pub = createPublisher(store, noHttp);
  store.pub.set(store.pub.delivery(p.id, acc.id)!, { status: "scheduled", next_try_at: Date.now() - 1 });
  assert.deepEqual(await pub.tick(), ["draft"]);
  assert.equal(sandboxState.posts.length, 0);
});

test("validation blocks approval: too long for the network, required media missing", () => {
  const { store, acc } = setup();
  const p = store.posts.create("owner_A", { text: "x".repeat(501), scheduledAt: past(), accounts: [acc.id] }, "user");
  assert.throws(() => store.posts.requestApproval("owner_A", p.id, "user"), (e: unknown) => e instanceof SocialError && e.status === 422 && !!e.issues?.[acc.id]?.some((i) => i.code === "tooLong"));
  const noTime = store.posts.create("owner_A", { text: "ok", accounts: [acc.id] }, "user");
  assert.throws(() => store.posts.requestApproval("owner_A", noTime.id, "user"), /time/);
});

test("timeout AFTER the network got the post: reconciled by asking the network, published once", async () => {
  const { store, acc } = setup();
  const p = approvedPost(store, acc.id);
  let t = Date.now();
  const pub = createPublisher(store, noHttp, () => t);
  sandboxState.failNext.push("timeout-after-send");
  assert.deepEqual(await pub.tick(), ["ambiguous"]);
  assert.equal(sandboxState.posts.length, 1, "the network has it");
  assert.equal(store.posts.view("owner_A", p.id)!.deliveries[0].status, "scheduled");
  t += 61_000;
  assert.deepEqual(await pub.tick(), ["reconciled"]);
  const d = store.posts.view("owner_A", p.id)!.deliveries[0];
  assert.equal(d.status, "published");
  assert.equal(d.externalId, sandboxState.posts[0].id);
  assert.equal(sandboxState.posts.length, 1, "never sent twice");
  assert.equal(sandboxState.calls, 1);
  t += 3_600_000;
  assert.deepEqual(await pub.tick(), [], "nothing left to do");
  const outcomes = store.pub.attempts("owner_A", p.id, acc.id).map((a) => a.outcome);
  assert.deepEqual(outcomes, ["ambiguous", "reconciled"]);
});

test("timeout BEFORE the network got it: the network says no, it is sent again, once", async () => {
  const { store, acc } = setup();
  const p = approvedPost(store, acc.id);
  let t = Date.now();
  const pub = createPublisher(store, noHttp, () => t);
  sandboxState.failNext.push("timeout-before-send");
  await pub.tick();
  assert.equal(sandboxState.posts.length, 0);
  t += 61_000;
  assert.deepEqual(await pub.tick(), ["published"]);
  assert.equal(sandboxState.posts.length, 1);
  assert.equal(store.posts.view("owner_A", p.id)!.deliveries[0].status, "published");
});

test("server stopped while publishing: after the lease, the network is asked, no duplicate", async () => {
  const { store, acc } = setup();
  const p = approvedPost(store, acc.id);
  // The first server claimed it, sent it, and died before recording the answer.
  const d = store.pub.delivery(p.id, acc.id)!;
  assert.ok(store.pub.claim(d, LEASE_MS));
  store.pub.attemptStart(store.pub.delivery(p.id, acc.id)!);
  sandboxState.posts.push({ id: "sbp_crash", account: "sb_a", text: "Bonjour", at: Date.now(), deleted: false, likes: 0 });
  // A new server (new publisher) after the lease expired.
  const pub2 = createPublisher(store, noHttp, () => Date.now() + LEASE_MS + 1000);
  assert.deepEqual(await pub2.tick(), ["reconciled"]);
  assert.equal(store.posts.view("owner_A", p.id)!.deliveries[0].externalId, "sbp_crash");
  assert.equal(sandboxState.calls, 0, "publish was never called again");
});

test("a network that cannot be asked: ambiguous → « à vérifier », the owner decides", async () => {
  const { store } = setup();
  const md = store.accounts.upsert("owner_A", "medium", { externalId: "U1", handle: "@l", displayName: "L", creds: { token: "tok" } });
  const p = store.posts.create("owner_A", { title: "Titre", text: "Article", scheduledAt: past(), accounts: [md.id] }, "user");
  store.posts.requestApproval("owner_A", p.id, "user");
  store.posts.decide("owner_A", p.id, "approved", "user:owner_A");
  let calls = 0;
  const http: Http = async () => { calls++; throw new AmbiguousError("No answer before the timeout."); };
  let t = Date.now();
  const pub = createPublisher(store, http, () => t);
  assert.deepEqual(await pub.tick(), ["ambiguous"]);
  t += 61_000;
  assert.deepEqual(await pub.tick(), ["needs_check"]);
  assert.equal(calls, 1, "not resent blindly");
  assert.throws(() => store.posts.resolveCheck("owner_A", p.id, md.id, true, "agent:x"), /owner/);
  const done = store.posts.resolveCheck("owner_A", p.id, md.id, true, "user:owner_A", "https://medium.com/@l/x");
  assert.equal(done.deliveries[0].status, "published");
});

test("Mastodon deduplicates by key: after a timeout the same Idempotency-Key is sent again", async () => {
  const { store } = setup();
  const ma = store.accounts.upsert("owner_A", "mastodon", { externalId: "1", handle: "@l@s.example", displayName: "L", creds: { instance: "https://s.example", accessToken: "t" } });
  const p = store.posts.create("owner_A", { text: "Toot", scheduledAt: past(), accounts: [ma.id] }, "user");
  store.posts.requestApproval("owner_A", p.id, "user");
  store.posts.decide("owner_A", p.id, "approved", "user:owner_A");
  const keys: string[] = [];
  let first = true;
  const http: Http = async (r: HttpReq) => {
    keys.push(r.headers?.["idempotency-key"] ?? "");
    if (first) { first = false; throw new AmbiguousError("timeout"); }
    return { status: 200, headers: {}, json: { id: "S1", url: "https://s.example/@l/S1" }, text: "" };
  };
  let t = Date.now();
  const pub = createPublisher(store, http, () => t);
  await pub.tick(); t += 61_000; await pub.tick();
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal(store.posts.view("owner_A", p.id)!.deliveries[0].externalId, "S1");
});

test("retryable refusal backs off; a definitive refusal fails; rate limit defers", async () => {
  const { store, acc } = setup();
  const p = approvedPost(store, acc.id, "Un");
  let t = Date.now();
  const pub = createPublisher(store, noHttp, () => t);
  sandboxState.failNext.push("rate-limit");
  assert.deepEqual(await pub.tick(), ["retry"]);
  assert.ok(store.posts.view("owner_A", p.id)!.deliveries[0].nextTryAt! >= t + 60_000);
  t += 61_000;
  // The 429 above counts as no send; but the minimum gap between two sends of one account applies after a real send.
  assert.deepEqual(await pub.tick(), ["published"]);
  const p2 = approvedPost(store, acc.id, "Deux");
  assert.deepEqual(await pub.tick(), ["deferred"], "5 s between two posts of the sandbox account");
  t += 6000;
  assert.deepEqual(await pub.tick(), ["published"]);
  const p3 = approvedPost(store, acc.id, "Trois");
  t += 6000;
  sandboxState.failNext.push("refuse");
  assert.deepEqual(await pub.tick(), ["failed"]);
  assert.equal(store.posts.view("owner_A", p3.id)!.status, "failed");
  void p2;
});

test("two owners never see or touch each other's posts, accounts, approvals", () => {
  const { store, acc } = setup();
  const p = store.posts.create("owner_A", { text: "A secret", scheduledAt: past(), accounts: [acc.id] }, "user");
  store.posts.requestApproval("owner_A", p.id, "user");
  assert.equal(store.posts.view("owner_B", p.id), null);
  assert.deepEqual(store.posts.list("owner_B"), []);
  assert.deepEqual(store.accounts.list("owner_B"), []);
  assert.throws(() => store.accounts.ctx("owner_B", acc.id), /not found/);
  assert.throws(() => store.posts.update("owner_B", p.id, 1, { text: "x" }, "user"), /not found/);
  assert.throws(() => store.posts.decide("owner_B", p.id, "approved", "user:owner_B"), /not found/);
  assert.throws(() => store.posts.create("owner_B", { text: "x", accounts: [acc.id] }, "user"), /not found/);
  assert.throws(() => store.accounts.revoke("owner_B", acc.id), /not found/);
  assert.equal(store.posts.view("owner_A", p.id)!.deliveries[0].status, "awaiting_approval");
});

test("credentials are sealed at rest and disconnecting cancels what was not sent", () => {
  const { db, store, acc } = setup();
  const row = db.prepare("SELECT creds_enc FROM social_accounts WHERE id = ?").get(acc.id) as { creds_enc: string };
  assert.match(row.creds_enc, /^v2:/);
  assert.ok(!row.creds_enc.includes("\"token\""));
  const p = approvedPost(store, acc.id);
  const r = store.accounts.revoke("owner_A", acc.id);
  assert.equal(r.cancelled, 1);
  assert.equal(store.posts.view("owner_A", p.id)!.deliveries[0].status, "cancelled");
  assert.deepEqual(store.accounts.list("owner_A"), []);
});

test("OAuth: owner's app keys, PKCE S256 and single-use state bound to the owner", async () => {
  const { db, store } = setup();
  assert.throws(() => authorizeUrl(store, "owner_A", "x"), /developer app/);
  store.apps.save("owner_A", "x", { clientId: "CID", clientSecret: "SECRET" });
  assert.equal(store.apps.view("owner_A", "x").clientSecret, "•••• enregistré", "a secret is never shown back");
  const u = new URL(authorizeUrl(store, "owner_A", "x"));
  assert.equal(u.origin + u.pathname, "https://x.com/i/oauth2/authorize");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("scope"), "tweet.read tweet.write users.read media.write offline.access");
  const state = u.searchParams.get("state")!;
  const pending = db.prepare("SELECT verifier_enc FROM social_oauth_pending").get() as { verifier_enc: string };
  assert.match(pending.verifier_enc, /^v2:/);
  // Another owner cannot use A's state.
  await assert.rejects(finishOAuth(store, noHttp, "owner_B", { state, code: "c" }), /expired or was already used/);
  const sent: HttpReq[] = [];
  const http: Http = async (r) => {
    sent.push(r);
    if (/oauth2\/token$/.test(r.url)) return { status: 200, headers: {}, json: { access_token: "AT", refresh_token: "RT", expires_in: 7200, scope: "tweet.read tweet.write users.read media.write offline.access" }, text: "" };
    if (/users\/me$/.test(r.url)) return { status: 200, headers: {}, json: { data: { id: "42", username: "sklubs", name: "SKLUBS" } }, text: "" };
    throw new Error(r.url);
  };
  // owner_B's failed try consumed nothing of A's: the state is checked against the owner before it is removed.
  const accts = await finishOAuth(store, http, "owner_A", { state, code: "CODE" });
  assert.equal(accts[0].handle, "@sklubs");
  const tok = sent[0];
  assert.equal(tok.form!.code_verifier.length > 40, true);
  assert.equal(pkceChallenge(tok.form!.code_verifier), u.searchParams.get("code_challenge"));
  assert.match(tok.headers!.authorization, /^Basic /);
  assert.equal(store.accounts.ctx("owner_A", accts[0].id).creds.refreshToken, "RT");
  await assert.rejects(finishOAuth(store, http, "owner_A", { state, code: "CODE" }), /already used/);
});

test("a restart keeps everything: a new store on the same database sees posts, approvals and the queue", async () => {
  const { db, store, acc } = setup();
  const p = approvedPost(store, acc.id);
  const again = createSocialStore(db);
  const v = again.posts.view("owner_A", p.id)!;
  assert.equal(v.deliveries[0].status, "scheduled");
  assert.equal(v.deliveries[0].approval?.status, "approved");
  assert.deepEqual(await createPublisher(again, noHttp).tick(), ["published"]);
});

test("agents can read status and prepare drafts, never approve, publish or delete", async () => {
  const { socialAgentTools } = await import("../src/social-agent-tools.js");
  const names = socialAgentTools.map((t) => t.spec.name);
  assert.deepEqual(names, ["social_account_status", "social_status", "social_draft_create", "social_draft_revise", "social_schedule_propose", "social_request_approval"]);
  assert.deepEqual(socialAgentTools.filter((t) => t.activity === "reading").map((t) => t.spec.name),
    ["social_account_status", "social_status"]);
  assert.ok(!names.some((n) => /approve$|publish|delete/.test(n)));
});

test("a Postiz account left from before the network was removed is disconnected once at start-up", () => {
  const { db, store } = setup();
  const old = store.accounts.upsert("owner_A", "postiz" as never, { externalId: "int1", handle: "linkedin · sklubs", displayName: "Old", creds: { apiKey: "KEY" }, scopes: ["public API"] });
  createSocialStore(db);
  const row = db.prepare("SELECT status FROM social_accounts WHERE id = ?").get(old.id) as { status: string };
  assert.equal(row.status, "revoked");
  assert.ok(!store.accounts.list("owner_A").some((a: { id: string }) => a.id === old.id), "no longer listed");
  assert.ok(store.accounts.list("owner_A").some((a: { network: string }) => a.network === "sandbox"), "other accounts untouched");
  createSocialStore(db); // a second start changes nothing more
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM social_audit WHERE action = 'account.revoke'").get() as { n: number }).n, 1);
});

test("SO01: a network connects with the server's shared app; the owner's own complete app wins; no shared key reaches a browser", () => {
  const { store } = setup();
  assert.deepEqual(sharedAppEnvNames("linkedin"), ["SOCIAL_APP_LINKEDIN_CLIENT_ID", "SOCIAL_APP_LINKEDIN_CLIENT_SECRET"]);
  assert.equal(sharedAppKeys("linkedin", { SOCIAL_APP_LINKEDIN_CLIENT_ID: "id-only" }), null, "incomplete: not shared");
  assert.equal(sharedAppKeys("bluesky", {}), null, "no developer app needed at all");
  const before = { id: process.env.SOCIAL_APP_LINKEDIN_CLIENT_ID, secret: process.env.SOCIAL_APP_LINKEDIN_CLIENT_SECRET };
  try {
    assert.equal(store.apps.configured("owner_A", "linkedin"), false);
    process.env.SOCIAL_APP_LINKEDIN_CLIENT_ID = "SKLUBOT_ID"; process.env.SOCIAL_APP_LINKEDIN_CLIENT_SECRET = "SKLUBOT_SECRET";
    assert.equal(store.apps.shared("linkedin"), true);
    assert.equal(store.apps.configured("owner_A", "linkedin"), true);
    assert.equal(store.apps.configured("owner_B", "linkedin"), true, "every user, without any setup");
    assert.deepEqual(store.apps.keys("owner_A", "linkedin"), { clientId: "SKLUBOT_ID", clientSecret: "SKLUBOT_SECRET" });
    assert.deepEqual(store.apps.view("owner_A", "linkedin"), { clientId: "", clientSecret: "" }, "the browser never sees the shared app");
    store.apps.save("owner_A", "linkedin", { clientId: "MINE", clientSecret: "MY_SECRET" });
    assert.deepEqual(store.apps.keys("owner_A", "linkedin"), { clientId: "MINE", clientSecret: "MY_SECRET" });
    assert.deepEqual(store.apps.keys("owner_B", "linkedin"), { clientId: "SKLUBOT_ID", clientSecret: "SKLUBOT_SECRET" });
  } finally {
    for (const [k, v] of [["SOCIAL_APP_LINKEDIN_CLIENT_ID", before.id], ["SOCIAL_APP_LINKEDIN_CLIENT_SECRET", before.secret]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
