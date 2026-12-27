import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-social-capability-"));
process.env.SESSION_SECRET="social-capability-test-fixture-secret-only";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.DEFAULT_MODEL="demo:demo";
process.env.SOCIAL_REMOTE_NETWORKS="sandbox";process.env.SOCIAL_SANDBOX="1";
for(const k of ["HOSTED_MODE","DATA_KEYS","DATA_KEY","AUX_MODEL","FALLBACK_MODEL","FALLBACK_MODELS"])delete process.env[k];
const { users,bots }=await import("../src/store.js");
const { social }=await import("../src/social-service.js");
const { sandboxState }=await import("../src/social-net-sandbox.js");
const { registerAppsRoutes }=await import("../src/appsroutes.js");
const { universalCapabilities }=await import("../src/universal-capability-source.js");
const { parseConnectorReadOp,runConnectorRead,preflightConnectorRead }=await import("../src/workflow-connector-block.js");
const owner=users.create("social-owner@example.test","Owner","x","en");
const other=users.create("social-other@example.test","Other","x","en");
const bot=bots.create(owner.id,{name:"Social read fixture"});
const stranger=bots.create(other.id,{name:"Other agent"});
const first=social.accounts.upsert(owner.id,"sandbox",{externalId:"A",handle:"@a",displayName:"A",creds:{token:"fixture-credential-not-for-output"},meta:{private:"fixture-meta-not-for-output"},scopes:["sandbox.write"]});
const second=social.accounts.upsert(other.id,"sandbox",{externalId:"B",handle:"@other",displayName:"B",creds:{token:"other-credential"}});
const cap=()=>universalCapabilities(owner.id,bot.id).operations.find(c=>c.adapter==="social"&&c.connectionId===first.id)!;
const op=(id=bot.id,input:object={})=>parseConnectorReadOp({kind:"connector_read",bot_id:id,capability_id:cap().id,schema_hash:cap().schemaHash,input});
function routes(u:typeof owner){
 const api=new Hono<{Variables:{user:typeof owner}}>();
 api.use("*",async(c,next)=>{c.set("user",u);await next();});
 registerAppsRoutes(api);
 return api;
}
test("the agent reads only its owner's stored identity without contacting the provider", async () => {
  const { socialAgentTools } = await import("../src/social-agent-tools.js");
  const tool = socialAgentTools.find(t => t.spec.name === "social_account_status")!;
  const ctx = { bot } as Parameters<typeof tool.run>[1];
  const calls = sandboxState.calls;
  const local = await tool.run({ account_id: first.id }, ctx);
  assert.deepEqual(JSON.parse(local.content), {
    id: first.id, network: "sandbox", handle: "@a", displayName: "A", status: "connected", remoteVerified: false,
  });
  assert.doesNotMatch(JSON.stringify(local), /fixture-credential|fixture-meta/);
  const foreign = await tool.run({ account_id: second.id }, ctx);
  assert.equal(foreign.isError, true);
  assert.deepEqual(foreign, await tool.run({ account_id: "missing" }, ctx));
  assert.equal(sandboxState.calls, calls);
  assert.equal(social.posts.list(owner.id).length, 0);
});
test("common Apps and Workflow reuse the same owner Social identity, not credentials or a duplicate account",async()=>{
 const api=routes(owner);
 const res=await api.request("/apps");
 assert.equal(res.status,200);
 const body=await res.json() as {apps:{id:string;accounts:unknown[]}[]};
 assert.equal(body.apps.filter(x=>x.id==="social-"+first.id).length,1);
 assert.equal(body.apps.some(x=>x.id==="social-"+second.id),false);
 assert.equal((await routes(other).request("/apps/social-"+first.id)).status,404);
 const listed=cap();assert.equal(listed.executionAuthorized,false);
 assert.equal(listed.operation,"social_account_status");assert.equal(listed.connectionState,"connected");
 assert.ok(!JSON.stringify({body,listed}).match(/fixture-credential|fixture-meta|sandbox\.write|other-credential/));
 assert.equal(universalCapabilities(other.id,stranger.id).operations.some(c=>c.connectionId===first.id),false);
 assert.throws(()=>preflightConnectorRead(owner.id,op(bot.id,{account_id:second.id})));
 const before=sandboxState.calls;
 const result=await runConnectorRead(owner.id,op(),{},"Stored Social account");
 assert.deepEqual(JSON.parse(JSON.stringify(result)),{id:first.id,network:"sandbox",handle:"@a",displayName:"A",status:"connected",remoteVerified:false});
 assert.equal(sandboxState.calls,before);
 assert.equal(social.posts.list(owner.id).length,0);
});
test("policy, reauthorization and revocation immediately prevent an existing pinned read",async()=>{
 const old=op();const before=sandboxState.calls;
 bots.patch(bot.id,{disabledTools:["apps"]});
 try{await assert.rejects(()=>runConnectorRead(owner.id,old,{},"Disabled app"));}
 finally{bots.patch(bot.id,{disabledTools:[]});}
 process.env.SOCIAL_REMOTE_NETWORKS="";
 assert.equal(cap().connectionState,"disabled");assert.throws(()=>preflightConnectorRead(owner.id,old));
 process.env.SOCIAL_REMOTE_NETWORKS="sandbox";
 social.accounts.mark(owner.id,first.id,"needs_reauth","fixture private error");
 assert.equal(cap().connectionState,"needs_reauth");assert.throws(()=>preflightConnectorRead(owner.id,old));
 const apps=await (await routes(owner).request("/apps")).json();
 assert.ok(!JSON.stringify(apps).includes("fixture private error"));
 social.accounts.revoke(owner.id,first.id);
 assert.equal(cap(),undefined);assert.throws(()=>preflightConnectorRead(owner.id,old));
 assert.equal((await routes(owner).request("/apps/social-"+first.id)).status,404);
 assert.equal(sandboxState.calls,before);
});
