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

const hits:string[]=[];let failNext=false;
const server=createServer((req,res)=>{
 hits.push(req.method+" "+req.url);
 if(req.headers.authorization!=="Bearer fixture-access"){res.writeHead(401).end();return;}
 if(failNext){res.writeHead(500).end("{}");return;}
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

function graph(id:string,op:string,input:unknown,extra:unknown[]=[]){
 const src=universalCapabilitySources(owner.id,bot.id).filter(s=>s.adapter==="native"&&s.operation===op);
 assert.equal(src.length,1,op);
 const cap=capabilityProjection(src)[0]!;
 store.create(owner.id,{id,ownerId:owner.id,version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"In",config:{input:{}}},{id:"x",kind:"action",label:"Read",config:{operation:{kind:"connector_read",capability_id:cap.id,schema_hash:cap.schemaHash,input}}},...extra as any[],{id:"r",kind:"report",label:"Out"}],edges:extra.length?[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"p"},{id:"e3",source:"p",target:"r"}]:[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"r"}]});
 return {cap,r:routines.create(bot.id,{name:"native "+id,trigger:"cron",schedule:"0 * * * *",timezone:"UTC",prompt:"x",paused:true}),target:id+"@1"};
}
test("WF native read: a Gmail search read is pinned, runs once through the native chain and leaves a receipt",async()=>{
 const g=graph("n1","mail_search",{query:"in:inbox",max:5},[{id:"p",kind:"action",label:"Pick",config:{operation:{kind:"select",path:"/summary"}}}]);
 assert.equal(universalCapabilitySources(owner.id,bot.id).find(s=>s.operation==="mail_search")!.effect,"read-declared");
 const pinned=pinDataRoutine(g.r,bot,g.target);
 assert.equal(hits.length,0,"pinning makes no vendor call");
 const note=await runDataRoutine(g.r,bot,pinned);
 assert.match(note,/; connector reads: 1; result SHA-256 [a-f0-9]{64}/);
 assert.equal(hits.filter(h=>h.includes("/messages?")).length,1,"one list call");
 assert.equal(hits.filter(h=>h.includes("/messages/m1")).length,1,"one metadata call, no retry");
 // The value is the sanitised text the agent would see, wrapped verbatim: the digest is stable for the same answer.
 const note2=await runDataRoutine(g.r,bot,pinned);
 assert.equal(note2,note);
});
test("WF native read: a vendor error is a failure, never a success, and is not retried",async()=>{
 const g=graph("n2","mail_search",{query:"in:inbox",max:5});const pinned=pinDataRoutine(g.r,bot,g.target);
 failNext=true;const before=hits.length;
 try{await assert.rejects(()=>runDataRoutine(g.r,bot,pinned),/refused, unavailable or failed/);}finally{failNext=false;}
 assert.equal(hits.length-before,1,"one attempt only");
});
test("WF native read: a write tool of the same app is never pinnable as a read",()=>{
 const send=universalCapabilitySources(owner.id,bot.id).find(s=>s.adapter==="native"&&s.operation==="mail_send")!;
 assert.notEqual(send.effect,"read-declared");
 const cap=capabilityProjection([send])[0]!;
 store.create(owner.id,{id:"n3",ownerId:owner.id,version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"In",config:{input:{}}},{id:"x",kind:"action",label:"Send",config:{operation:{kind:"connector_read",capability_id:cap.id,schema_hash:cap.schemaHash,input:{to:"a@example.test",subject:"x",body:"x"}}}},{id:"r",kind:"report",label:"Out"}],edges:[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"r"}]});
 const r=routines.create(bot.id,{name:"native n3",trigger:"cron",schedule:"0 * * * *",timezone:"UTC",prompt:"x",paused:true});
 const before=hits.length;
 assert.throws(()=>pinDataRoutine(r,bot,"n3@1"),/declared read-only/);
 assert.equal(hits.length,before);
});
