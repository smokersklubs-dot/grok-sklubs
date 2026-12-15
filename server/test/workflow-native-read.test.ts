import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { after,test } from "node:test";

// Native connector read: a fake Google on 127.0.0.1 only. No real account, no provider, no credential.
process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),"sklubot-wf-native-"));
process.env.SESSION_SECRET="wf-native-secret-wf-native-secret-12";
process.env.NO_SCHEDULER="1";process.env.ALLOW_PRIVATE_FETCH="1";process.env.COMPUTER="browser";
process.env.DEFAULT_MODEL="demo:demo";
for(const k of ["HOSTED_MODE","DATA_KEYS","DATA_KEY","AUX_MODEL","FALLBACK_MODEL","FALLBACK_MODELS"])delete process.env[k];
const { users,bots }=await import("../src/store.js");
const { seal }=await import("../src/auth.js");
const { q,db }=await import("../src/db.js");
const { accounts }=await import("../src/native/accounts.js");
const { routines }=await import("../src/routines.js");
const { runDataRoutine,pinDataRoutine }=await import("../src/workflow-routine-runtime.js");
const { createWorkflowDraftStore }=await import("../src/workflow-draft-store.js");
const { universalCapabilitySources }=await import("../src/universal-capability-source.js");
const { capabilityProjection }=await import("../src/universal-capabilities.js");
await import("../src/automations.js");
const store=createWorkflowDraftStore(db);

const hits:string[]=[];
const server=createServer((req,res)=>{
 hits.push(req.method+" "+req.url);
 if(req.headers.authorization!=="Bearer fixture-access"){res.writeHead(401).end();return;}
 const u=new URL(req.url!,"http://x");
 res.setHeader("content-type","application/json");
 if(u.pathname==="/gmail/v1/users/me/messages")return void res.end(JSON.stringify({messages:[{id:"m1"}]}));
 if(u.pathname==="/gmail/v1/users/me/messages/m1")return void res.end(JSON.stringify({id:"m1",threadId:"t1",internalDate:"1700000000000",snippet:"hello",payload:{headers:[{name:"From",value:"a@example.test"},{name:"Subject",value:"Fixture"},{name:"Date",value:"Tue, 14 Nov 2023 22:13:20 GMT"}]}}));
 res.writeHead(404).end("{}");
});
await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
process.env.GOOGLE_API_URL="http://127.0.0.1:"+(server.address() as {port:number}).port;
after(()=>{server.closeAllConnections();server.close();});

const owner=users.create("wf-native-owner@example.test","Owner","x","en");
const bot=bots.create(owner.id,{name:"WF native"});
const acc=accounts.create(owner.id,"gmail","fixture");
q.run("UPDATE native_accounts SET status='ready', tokens_enc=? WHERE id=?",seal(JSON.stringify({access:"fixture-access"})),acc.id);

test("WF native read: a built-in app read is refused at activation with no vendor call (text-only answers are not pinnable)",async()=>{
 const src=universalCapabilitySources(owner.id,bot.id).filter(s=>s.adapter==="native"&&s.operation==="mail_search");
 assert.equal(src.length,1);
 assert.equal(src[0]!.effect,"read-declared");
 const cap=capabilityProjection(src)[0]!;
 store.create(owner.id,{id:"n1",ownerId:owner.id,version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"In",config:{input:{}}},{id:"x",kind:"action",label:"Read",config:{operation:{kind:"connector_read",capability_id:cap.id,schema_hash:cap.schemaHash,input:{query:"in:inbox",max:5}}}},{id:"r",kind:"report",label:"Out"}],edges:[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"r"}]});
 const r=routines.create(bot.id,{name:"native read",trigger:"cron",schedule:"0 * * * *",timezone:"UTC",prompt:"x",paused:true});
 assert.throws(()=>pinDataRoutine(r,bot,"n1@1"),/cannot be pinned in a workflow yet/);
 // Even if a graph reached the runner unpinned, the run fails: no structured data, so no success and no stored text.
 await assert.rejects(()=>runDataRoutine(r,bot,"n1@1"));
 assert.ok(hits.length<=2,"at most the one read the chain itself makes; never a retry");
});
