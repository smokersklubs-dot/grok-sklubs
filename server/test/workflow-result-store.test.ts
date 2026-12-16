import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createWorkflowResultStore,PAYLOAD_TTL,type ReceiptScope } from "../src/workflow-result-store.js";
const scope:ReceiptScope={ownerId:"u",chantierId:"c",goalId:"g",botId:"b",taskKey:"wf-1",attempt:1,generation:0,thread:2};
const result={source:"mcp" as const,trust:"external-untrusted" as const,value:{count:7}};
function fixture(){
 const db=new DatabaseSync(":memory:");db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY); CREATE TABLE chantiers(id TEXT PRIMARY KEY,user_id TEXT); INSERT INTO users VALUES('u'),('other'); INSERT INTO bots VALUES('b'); INSERT INTO chantiers VALUES('c','u');");
 const store=createWorkflowResultStore(db,{seal:s=>Buffer.from(s).toString("base64"),open:s=>Buffer.from(s,"base64").toString(),redact:(_o,s)=>s.replaceAll("test-secret","[hidden]")});
 return {db,store};
}
test("UC04.5 metadata only by default, opt-in and exact scope for structured output",()=>{
 const {db,store}=fixture();
 const a=store.begin("a",scope,"call-a","tool",null,100)!;
 assert.equal(store.finish(a,"done",result,101,true),true);
 assert.equal(store.history("u","c",102)[0]!.hasResult,false);
 assert.equal(store.setPolicy("other","c",true),false);
 assert.equal(store.setPolicy("u","c",true),true);
 const b=store.begin("b",scope,"call-b","tool","exe",103)!;
 store.finish(b,"done",result,104,true);
 assert.deepEqual(store.read("u","c","b",105),result);
 assert.equal(store.read("other","c","b",105),null);
 assert.equal(store.begin("duplicate",scope,"call-b","tool",null,106),null);
 assert.equal(store.finish(b,"failed",undefined,106,true),false);
 assert.equal(store.history("u","c",105).find(x=>x.id==="b")!.executionId,"exe");
 store.setPolicy("u","c",false);assert.equal(store.read("u","c","b",107),null);
 assert.equal(db.prepare("SELECT payload_enc FROM workflow_tool_receipts WHERE id='b'").get()!.payload_enc,null);
 db.close();
});
test("UC04.5 revoked, secret-containing, expired and uncertain results never become readable",()=>{
 const {db,store}=fixture();store.setPolicy("u","c",true);
 const a=store.begin("a",scope,"a","tool",null,100)!;
 store.finish(a,"done",{...result,value:"test-secret"},101,true);
 assert.equal(store.read("u","c","a",102),null);
 const b=store.begin("b",scope,"b","tool",null,103)!;store.finish(b,"done",result,104,false);
 assert.equal(store.read("u","c","b",105),null);
 const c=store.begin("c",scope,"c","tool",null,106)!;store.finish(c,"done",result,107,true);
 assert.equal(store.read("u","c","c",107+PAYLOAD_TTL),null);
 const d=store.begin("d",scope,"d","tool",null,108+PAYLOAD_TTL)!;
 assert.equal(store.recover(109+PAYLOAD_TTL),1);
 assert.equal(store.finish(d,"done",result,110+PAYLOAD_TTL,true),false);
 assert.equal(store.history("u","c",111+PAYLOAD_TTL).find(x=>x.id==="d")!.status,"uncertain");
 db.close();
});
