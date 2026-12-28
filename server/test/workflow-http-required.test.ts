import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test, after } from "node:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"wf-required-write-"));
process.env.SESSION_SECRET="fixture-secret-fixture-secret";
process.env.ALLOW_PRIVATE_FETCH="1";
const { resolveRequest, runHttpBlock, sendRequest }=await import("../src/workflow-http.js");
const { runWorkflow }=await import("../src/workflow-runner.js");
const { writeApprovals }=await import("../src/workflow-write-approvals.js");
const { users }=await import("../src/store.js");
const { hashPassword }=await import("../src/auth.js");
const owner=users.create("required-write@example.test","Fixture",hashPassword("fixture-password-1"),"fr");
const hits: Record<string,unknown>[]=[];
const server=createServer((req,res)=>{
 let body="";
 req.on("data",chunk=>body+=chunk);
 req.on("end",()=>{
   hits.push(JSON.parse(body));
   if(req.url==="/uncertain"){res.writeHead(500);res.end("uncertain");}
   else{res.writeHead(200,{"content-type":"application/json"});res.end('{"ok":true}');}
 });
});
const port=await new Promise<number>(r=>server.listen(0,"127.0.0.1",()=>r((server.address() as {port:number}).port)));
after(()=>{server.closeAllConnections();return new Promise<void>(r=>server.close(()=>r()));});
const op=(requiredFields:unknown[]=[],value:unknown={id:"{{/id}}",recipient:"{{/email}}"})=>({kind:"http",method:"POST",url:"http://127.0.0.1:"+port+"/orders",body:{mode:"json",value},requiredFields,retryDelayMs:100,retries:2});
const required=[{path:"/id",type:"string"},{path:"/recipient",type:"string"}];
test("missing mapping never produces synthetic null; explicit null is JSON if not required",()=>{
 assert.throws(()=>resolveRequest(op(),{id:"A"}),/\/body\/recipient.*\/email.*absente/);
 assert.equal(JSON.parse(resolveRequest(op(),{id:"A",email:null}).bodyText!).recipient,null);
 assert.throws(()=>resolveRequest(op(required),{id:"A",email:null}),/\/recipient.*nul/);
 assert.throws(()=>resolveRequest(op(required),{id:"A",email:9}),/\/recipient.*string attendu/);
 assert.throws(()=>resolveRequest(op(required),{id:"A",email:"   "}),/\/recipient.*string attendu/);
 assert.equal(JSON.parse(resolveRequest(op([{path:"/recipient",type:"string",nullable:true}]),{id:"A",email:null}).bodyText!).recipient,null);
});
test("missing named or interpolated field, malformed pointer and required absent do not send",async()=>{
 const before=hits.length;
 assert.throws(()=>resolveRequest(op([], {nested:{"a/b":"prefix {{@Contacts/email}}"}}),{id:"A"},{}),/\/body\/nested\/a~1b.*@Contacts\/email.*absente/);
 assert.throws(()=>resolveRequest(op(required,{id:"A"}),{}),/\/recipient absent/);
 assert.throws(()=>resolveRequest(op([{path:"/length",type:"number"}],[]),{}),/\/length absent/);
 assert.throws(()=>resolveRequest(op([{path:"/recipient~2"}]),{id:"A",email:"ok"}),/invalide/);
 assert.throws(()=>resolveRequest(op([{path:"/recipient",type:"string"},{path:"/recipient"}]),{id:"A",email:"ok"}),/dupliqué/);
 await assert.rejects(runHttpBlock(owner.id,op(required),{id:"A"}),/absente/);
 assert.equal(hits.length,before);
});
test("resolved wire validation rejects altered required body before sending; valid typed references preserved",async()=>{
 const before=hits.length;
 const r=resolveRequest(op(required),{id:"A",email:"a@example.test"});
 await assert.rejects(sendRequest(owner.id,{...r,bodyText:'{"id":"A","recipient":null}'}),/nul/);
 assert.equal(hits.length,before);
 const result=await sendRequest(owner.id,r);
 assert.equal(result.failed,null);
 assert.deepEqual(hits.slice(before),[{id:"A",recipient:"a@example.test"}]);
});
const draft=(input:unknown,operation=op(required))=>({id:"write-"+Math.random().toString(36).slice(2),ownerId:owner.id,version:1 as const,status:"draft" as const,nodes:[{id:"s",kind:"trigger" as const,label:"Source",config:{input}},{id:"w",kind:"action" as const,label:"Écritures",config:{each:{max:5},operation}},{id:"r",kind:"report" as const,label:"Résultat"}],edges:[{id:"e1",source:"s",target:"w"},{id:"e2",source:"w",target:"r"}]});
test("batch with a missing second item rejects all before approval or manual send",async()=>{
 const before=hits.length;
 for(const source of ["manual","schedule"] as const){
   const r=await runWorkflow(draft([{id:"A",email:"a@example.test"},{id:"C"}]),owner.id,{source,revision:1});
   assert.equal(r.status,"error");
   assert.match(r.error,/Élément 2.*\/body\/recipient.*\/email/);
   assert.equal(writeApprovals.list(owner.id,"pending").filter(a=>a.runId===r.id).length,0);
 }
 assert.equal(hits.length,before);
});
test("valid batch sends in order; an uncertain first result stops second item and never retries",async()=>{
 const before=hits.length;
 const input=[{id:"A",email:"a@example.test"},{id:"C",email:"c@example.test"}];
 const valid=await runWorkflow(draft(input),owner.id,{source:"manual",revision:1});
 assert.equal(valid.status,"ok",valid.error);
 assert.deepEqual(hits.slice(before),[{id:"A",recipient:"a@example.test"},{id:"C",recipient:"c@example.test"}]);
 const bad=await runWorkflow(draft(input,{...op(required),url:"http://127.0.0.1:"+port+"/uncertain",continueOnFail:true}),owner.id,{source:"manual",revision:1});
 assert.equal(bad.status,"error");
 assert.equal(bad.steps[1]!.uncertain,true);
 assert.deepEqual(hits.slice(before+2),[{id:"A",recipient:"a@example.test"}]);
});
