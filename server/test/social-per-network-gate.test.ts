import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "ollobu-social-gate-"));
process.env.SESSION_SECRET = "social-gate-fixture-only";
process.env.NO_SCHEDULER = "1";
process.env.SOCIAL_SANDBOX = "1";
delete process.env.SOCIAL_REMOTE_NETWORKS;
const { socialStudio } = await import("../src/migrations/social-studio-candidate.js");
const { createSocialStore } = await import("../src/social-store.js");
const { createPublisher } = await import("../src/social-publisher.js");
const { sandboxState } = await import("../src/social-net-sandbox.js");
const { NETWORKS } = await import("../src/social-registry.js");
const { authorizeUrl, finishOAuth } = await import("../src/social-oauth.js");
const { socialAgentToolsEnabled } = await import("../src/social-local-policy.js");
import type { Http } from "../src/social-types.js";

const owner = "owner_A";
const setup = () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('owner_A');");
  socialStudio(db);
  const store = createSocialStore(db);
  sandboxState.posts.length = 0; sandboxState.failNext.length = 0; sandboxState.calls = 0;
  const account = store.accounts.upsert(owner, "sandbox", { externalId: "sb_a", handle: "@fixture", displayName: "Fixture", creds: { token: "fixture" } });
  const post = store.posts.create(owner, { text: "Original fixture", accounts: [account.id], scheduledAt: new Date(Date.now() - 60000).toISOString() }, "user");
  store.posts.requestApproval(owner, post.id, "user");
  store.posts.decide(owner, post.id, "approved", "user:" + owner);
  return { db, store, account, post };
};
const noHttp: Http = async () => { throw Error("No external HTTP allowed in this test"); };

test("a removed network cannot dispatch a previously approved delivery merely because another network is enabled", async () => {
  process.env.SOCIAL_REMOTE_NETWORKS = "bluesky";
  try {
    const { store, account, post } = setup();
    const publisher = createPublisher(store, noHttp);
    await publisher.tick();
    assert.equal(sandboxState.calls, 0, "disabled network must not publish");
    const d = store.posts.view(owner, post.id)!.deliveries[0];
    assert.equal(d.status, "draft", "unstarted delivery needs a fresh review after re-enabling");
    assert.equal(d.approval?.status, "revoked");
    process.env.SOCIAL_REMOTE_NETWORKS = "sandbox";
    assert.deepEqual(await publisher.tick(), [], "re-enabling cannot revive an earlier approval");
    assert.equal(sandboxState.calls, 0);
    store.posts.requestApproval(owner, post.id, "user");
    store.posts.decide(owner, post.id, "approved", "user:" + owner);
    assert.deepEqual(await publisher.tick(), ["published"]);
    assert.equal(sandboxState.calls, 1);
    assert.ok(store.posts.view(owner,post.id)!.deliveries.find(d=>d.accountId===account.id)?.externalId);
  } finally { delete process.env.SOCIAL_REMOTE_NETWORKS; }
});

test("disabling a network blocks status, metrics and remote delete without a provider call", async () => {
  process.env.SOCIAL_REMOTE_NETWORKS = "sandbox";
  const { store, account, post } = setup();
  const publisher = createPublisher(store, noHttp);
  await publisher.tick();
  const row = store.pub.delivery(post.id, account.id)!;
  store.pub.set(row, { remote_status: "processing", verified_at: null });
  const saved = store.posts.view(owner, post.id)!.deliveries[0];
  const mod = NETWORKS.sandbox;
  const originals = { status: mod.status, metrics: mod.metrics, remove: mod.remove };
  let calls = 0;
  mod.status = async () => { calls++; return { status: "published" }; };
  mod.metrics = async () => { calls++; return { likes: 99 }; };
  mod.remove = async () => { calls++; };
  process.env.SOCIAL_REMOTE_NETWORKS = "bluesky";
  try {
    await publisher.verify();
    assert.deepEqual(await publisher.refreshMetrics(owner, post.id), { [account.id]: "unavailable" });
    await assert.rejects(publisher.removeRemote(owner, post.id, account.id), /not enabled/i);
    assert.equal(calls, 0);
    const kept = store.posts.view(owner,post.id)!.deliveries[0];
    assert.equal(kept.remoteStatus, saved.remoteStatus);
    assert.equal(kept.metrics, null);
  } finally { Object.assign(mod, originals); delete process.env.SOCIAL_REMOTE_NETWORKS; }
});

test("an OAuth callback cannot exchange credentials after its network has been disabled", async () => {
  process.env.SOCIAL_REMOTE_NETWORKS = "x";
  try {
    const { store } = setup();
    store.apps.save(owner, "x", { clientId: "fixture-id", clientSecret: "fixture-secret" });
    const callback = new URL(authorizeUrl(store, owner, "x")).searchParams.get("state")!;
    process.env.SOCIAL_REMOTE_NETWORKS = "sandbox";
    let calls = 0;
    const fake: Http = async () => { calls++; return { status: 200, json: { access_token: "fixture" }, headers: {}, text: "" }; };
    await assert.rejects(finishOAuth(store, fake, owner, { state: callback, code: "fixture" }), /not enabled/i);
    assert.equal(calls, 0);
  } finally { delete process.env.SOCIAL_REMOTE_NETWORKS; }
});

test("revoked consent while reconciling cannot resume an ambiguous send", async () => {
  process.env.SOCIAL_REMOTE_NETWORKS = "sandbox";
  const { store, account, post } = setup();
  let current = Date.now();
  const publisher = createPublisher(store, noHttp, () => current);
  sandboxState.failNext.push("timeout-before-send");
  assert.deepEqual(await publisher.tick(), ["ambiguous"]);
  const mod = NETWORKS.sandbox, orig = mod.find;
  let begin!: () => void, finish!: () => void;
  const began = new Promise<void>(r => { begin = r; });
  const done = new Promise<void>(r => { finish = r; });
  mod.find = async () => { begin(); await done; return null; };
  current += 61_000;
  try {
    const pending = publisher.tick();
    await began;
    store.accounts.revoke(owner, account.id);
    finish();
    await pending;
    assert.equal(sandboxState.calls, 1, "only the first ambiguous attempt reached the provider");
    assert.notEqual(store.posts.view(owner, post.id)!.deliveries[0].status, "published");
  } finally { mod.find = orig; finish(); delete process.env.SOCIAL_REMOTE_NETWORKS; }
});

test("local draft tools stay visible without enabling remote provider operations", () => {
  assert.equal(socialAgentToolsEnabled(), true);
});

test("weekly published count is unique confirmed posts, not pending provider receipts or deliveries", () => {
  const { store, account, post } = setup();
  const second = store.accounts.upsert(owner, "sandbox", { externalId: "sb_other", handle: "@second", displayName: "Second", creds: { token: "fixture" } });
  // A second delivery of the same post with the same provider receipt date cannot inflate the post count.
  const p = store.posts.view(owner, post.id)!;
  const edited = store.posts.update(owner, post.id, p.revision, { accounts: [account.id, second.id] }, "user");
  assert.equal(edited.deliveries.length, 2);
  for (const id of [account.id, second.id]) {
    const d = store.pub.delivery(post.id, id)!;
    store.pub.set(d, { status: "published", remote_status: "published", published_at: Date.now(), verified_at: Date.now() });
  }
  const pending = store.posts.create(owner, { text: "Accepted but not visible", accounts: [account.id] }, "user");
  store.pub.set(store.pub.delivery(pending.id, account.id)!, { status: "published", remote_status: "processing", published_at: Date.now() });
  assert.equal(store.stats(owner, Date.now()-60000).publishedWeek, 1);
});

test("agent local tools prepare and revise a real draft; request approval remains guarded", async () => {
  const { users, bots } = await import("../src/store.js");
  const { builtinTools } = await import("../src/agent/tools.js");
  const { social } = await import("../src/social-service.js");
  const { socialAgentTools } = await import("../src/social-agent-tools.js");
  const user = users.create("social-agent-local@example.invalid","Agent fixture","unused");
  const other = users.create("social-agent-other@example.invalid","Other fixture","unused");
  const bot = bots.create(user.id, { name: "Social fixture" });
  delete process.env.SOCIAL_REMOTE_NETWORKS;
  const tools = builtinTools({owner: user.id});
  const names = tools.map(t=>t.spec.name);
  assert.ok(names.includes("social_draft_create") && names.includes("social_status") && names.includes("social_draft_revise"));
  assert.ok(!names.includes("social_request_approval"));
  const ctx = {bot,user,depth:0,origin:"user",signal:AbortSignal.timeout(5000)} as any;
  const made = await tools.find(t=>t.spec.name==="social_draft_create")!.run({text:"Fixture conversation draft"},ctx);
  assert.equal(made.isError, undefined);
  const postId = JSON.parse(made.content).id;
  assert.equal(social.posts.view(user.id,postId)?.createdBy,`agent:${bot.id}`);
  const revised = await tools.find(t=>t.spec.name==="social_draft_revise")!.run({postId,expectedRevision:1,text:"Revised local draft"},ctx);
  assert.equal(revised.isError,undefined);
  assert.equal(social.posts.view(user.id,postId)?.text,"Revised local draft");
  assert.equal(social.posts.view(other.id,postId),null);
  const approval = await socialAgentTools.find(t=>t.spec.name==="social_request_approval")!.run({postId},ctx);
  assert.equal(approval.isError,true);
  assert.equal(social.posts.view(user.id,postId)?.status,"draft");
  assert.equal(sandboxState.calls,0);
});

test("the owner disconnects locally before waiting for a slow remote revoke", async () => {
  process.env.SOCIAL_REMOTE_NETWORKS = "sandbox";
  const { api } = await import("../src/routes.js");
  const { users } = await import("../src/store.js");
  const { social, publisher } = await import("../src/social-service.js");
  const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
  const user = users.create("social-disconnect@example.invalid", "Disconnect fixture", "unused");
  const account = social.accounts.upsert(user.id, "sandbox", {externalId:"sb_slow",handle:"@slow",displayName:"Slow",creds:{token:"fixture"}});
  const p = social.posts.create(user.id, {text:"Never send",accounts:[account.id],scheduledAt:new Date(Date.now()-60000).toISOString()},"user");
  social.posts.requestApproval(user.id,p.id,"user");
  social.posts.decide(user.id,p.id,"approved","user:"+user.id);
  const mod=NETWORKS.sandbox, orig=mod.revoke;
  let entered!:()=>void, leave!:()=>void;
  const started=new Promise<void>(r=>{entered=r;}), done=new Promise<void>(r=>{leave=r;});
  mod.revoke=async()=>{entered();await done;};
  sandboxState.calls=0;
  try {
    const request=api.request("/social/accounts/"+account.id,{method:"DELETE",headers:{cookie:SESSION_COOKIE+"="+createSession(user.id).token}});
    await started;
    await publisher.tick();
    const beforeReply=social.accounts.row(user.id,account.id)!.status;
    const sends=sandboxState.calls;
    leave();
    const res=await request;
    assert.equal(res.status,200);
    assert.equal(beforeReply,"revoked");
    assert.equal(sends,0,"publisher cannot race a remote disconnect request");
    assert.equal(social.posts.view(user.id,p.id)!.deliveries[0].status,"cancelled");
  } finally { mod.revoke=orig; leave(); delete process.env.SOCIAL_REMOTE_NETWORKS; }
});

test("no additional provider request may start in a multi-step send after revocation", async () => {
  process.env.SOCIAL_REMOTE_NETWORKS = "sandbox";
  const { store, account, post }=setup();
  const mod=NETWORKS.sandbox, orig=mod.publish;
  let calls=0;
  const fake:Http=async()=>{calls++;if(calls===1)store.accounts.revoke(owner,account.id);return {status:200,json:{},headers:{},text:""};};
  mod.publish=async http=>{
    await http({method:"POST",url:"https://fixture.invalid/post"});
    await http({method:"POST",url:"https://fixture.invalid/comment"});
    return {externalId:"fixture",status:"published"};
  };
  try {
    await createPublisher(store,fake).tick();
    assert.equal(calls,1);
    assert.equal(store.posts.view(owner,post.id)!.deliveries[0].status,"needs_check","first request may have been accepted; no automatic replay");
  } finally {mod.publish=orig;delete process.env.SOCIAL_REMOTE_NETWORKS;}
});

test("an uncertain delivery cannot be edited or reopened into a duplicate before checking the provider", async () => {
  process.env.SOCIAL_REMOTE_NETWORKS = "sandbox";
  const {store,account,post} = setup();
  const publisher=createPublisher(store,noHttp);
  sandboxState.failNext.push("timeout-after-send");
  try{
    assert.deepEqual(await publisher.tick(),["ambiguous"]);
    assert.equal(sandboxState.posts.length,1);
    const latest=store.posts.view(owner,post.id)!;
    assert.throws(()=>store.posts.update(owner,post.id,latest.revision,{text:"Changed draft"},"user"),/check|uncertain/i);
    assert.throws(()=>store.posts.remove(owner,post.id,"user"),/check|uncertain/i);
    const cancelled=store.posts.cancel(owner,post.id,"user");
    assert.equal(cancelled.deliveries[0].status,"needs_check","cancelling must stop work but preserve the uncertain receipt");
    assert.equal(cancelled.deliveries[0].approval?.status,"revoked");
    assert.equal(store.posts.reopen(owner,post.id,"user").deliveries[0].status,"needs_check");
    assert.deepEqual(await publisher.tick(),[]);
    const resolved=store.posts.resolveCheck(owner,post.id,account.id,false,"user:"+owner);
    assert.equal(resolved.deliveries[0].status,"draft","explicit check with revoked approval cannot revive the queue");
    assert.equal(sandboxState.calls,1);
  }finally{delete process.env.SOCIAL_REMOTE_NETWORKS;}
});
