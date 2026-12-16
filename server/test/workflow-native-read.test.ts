import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { test } from "node:test";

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
const { runWorkflow,checkRunnableFor }=await import("../src/workflow-runner.js");
const { universalCapabilitySources }=await import("../src/universal-capability-source.js");
const { capabilityProjection }=await import("../src/universal-capabilities.js");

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

const owner=users.create("wf-native-owner@example.test","Owner","x","en");
const bot=bots.create(owner.id,{name:"WF native"});
const acc=accounts.create(owner.id,"gmail","fixture");
q.run("UPDATE native_accounts SET status='ready', tokens_enc=? WHERE id=?",seal(JSON.stringify({access:"fixture-access"})),acc.id);

function wf(id:string,op:string,input:unknown,extra:any[]=[]){
 const src=universalCapabilitySources(owner.id,bot.id).filter(s=>s.adapter==="native"&&s.operation===op);
 assert.equal(src.length,1,op);
 const cap=capabilityProjection(src)[0]!;
 const nodes:any[]=[{id:"s",kind:"trigger",label:"In",config:{input:{}}},{id:"x",kind:"action",label:"Read",config:{operation:{kind:"connector_read",bot_id:bot.id,capability_id:cap.id,schema_hash:cap.schemaHash,input}}},...extra,{id:"r",kind:"report",label:"Out"}];
 const edges:any[]=extra.length?[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"p"},{id:"e3",source:"p",target:"r"}]:[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"r"}];
 return {id,ownerId:owner.id,version:1,status:"draft",nodes,edges} as any;
}
const go=(d:any)=>runWorkflow(d,owner.id,{source:"manual",revision:1});
test("WF native read: a Gmail search read runs once through the runner and its text feeds the next block",async()=>{
 const d=wf("n1","mail_search",{query:"in:inbox",max:5},[{id:"p",kind:"action",label:"Pick",config:{operation:{kind:"select",path:"/summary"}}}]);
 checkRunnableFor(d,owner.id);
 assert.equal(hits.length,0,"checking the contract makes no vendor call");
 const run=await go(d);
 assert.equal(run.status,"ok",run.error);
 assert.match(run.result!,/1 message/);
 assert.equal(hits.filter(h=>h.includes("/messages?")).length,1,"one list call");
 assert.equal(hits.filter(h=>h.includes("/messages/m1")).length,1,"one metadata call, no retry");
});
test("WF native read: a vendor error is a failure, never a success, and is not retried",async()=>{
 failNext=true;const before=hits.length;
 try{const run=await go(wf("n2","mail_search",{query:"in:inbox",max:5}));assert.equal(run.status,"error");}
 finally{failNext=false;}
 assert.equal(hits.length-before,1,"one attempt only");
});
test("WF native read: a write tool of the same app is never usable as a read",async()=>{
 const send=universalCapabilitySources(owner.id,bot.id).find(s=>s.adapter==="native"&&s.operation==="mail_send")!;
 assert.notEqual(send.effect,"read-declared");
 const cap=capabilityProjection([send])[0]!;
 const d:any={id:"n3",ownerId:owner.id,version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"In",config:{input:{}}},{id:"x",kind:"action",label:"Send",config:{operation:{kind:"connector_read",bot_id:bot.id,capability_id:cap.id,schema_hash:cap.schemaHash,input:{to:"a@example.test",subject:"x",body:"x"}}}},{id:"r",kind:"report",label:"Out"}],edges:[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"r"}]};
 const before=hits.length;
 assert.throws(()=>checkRunnableFor(d,owner.id),/lecture seule/);
 await assert.rejects(()=>go(d),/lecture seule/);
 assert.equal(hits.length,before);
 server.closeAllConnections();server.close();
});
