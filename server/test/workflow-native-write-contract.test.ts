import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {capabilityProjection} from "../src/universal-capabilities.js";
import {parseConnectorWriteOp,pinnedConnectorWrite,connectorWriteHash,executePinnedLabel} from "../src/workflow-native-write-contract.js";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const dir=mkdtempSync(join(tmpdir(),"ollobu-native-contract-"));
process.env.DATA_DIR=dir;process.env.SESSION_SECRET="fixture-native-contract-secret";delete process.env.DB_PATH;
const {fillJson}=await import("../src/workflow-http.js");
const {db}=await import("../src/db.js");
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
const source={adapter:"native" as const,connectionId:"acc",connectionName:"Fixture",connectionState:"configured",operation:"mail_label",effect:"write-declared" as const,
 schema:{type:"object",properties:{id:{type:"string"},add:{type:"array",items:{type:"string"}},archive:{type:"boolean"},remove:{type:"array",items:{type:"string"}}},required:["id"]}};
const cap=capabilityProjection([source])[0]!;
const raw={kind:"connector_write",bot_id:"bot",capability_id:cap.id,schema_hash:cap.schemaHash,input:{id:"{{/message}}",add:"{{/labels}}"}};
const scope={ownerId:"owner",draftId:"d",revision:1,runId:"run",nodeId:"w",botId:"bot",generation:1};
const identity={accountId:"acc",app:"gmail",identity:"fixture@example.test",credentialFingerprint:"a".repeat(64)};
const pin=()=>{const p=pinnedConnectorWrite([source],scope,parseConnectorWriteOp(raw),identity,fillJson(raw.input,{message:"m1",labels:["Label_42"]}));if(p.operation!=="mail_label")throw Error("Wrong fixture contract");return p;};
test("typed mapping must resolve to exact declared safe write arguments, invalid or foreign contracts fail",()=>{
 const p=pin();assert.deepEqual(p.args,{id:"m1",add:["Label_42"]});
 for(const input of [{id:"m1",add:["TRASH"]},{id:"m1",add:["Label_42"],remove:["Label_1"]},{id:null,add:["Label_42"]},{id:"m1",add:"Label_42"}])
 assert.throws(()=>pinnedConnectorWrite([source],scope,parseConnectorWriteOp(raw),identity,input));
 assert.throws(()=>pinnedConnectorWrite([source],scope,parseConnectorWriteOp(raw),{...identity,app:"outlook"},p.args));
 assert.throws(()=>pinnedConnectorWrite([source],{...scope,botId:"other"},parseConnectorWriteOp(raw),identity,p.args));
 assert.throws(()=>pinnedConnectorWrite([{...source,effect:"unknown"}],scope,parseConnectorWriteOp(raw),identity,p.args));
 assert.throws(()=>parseConnectorWriteOp({...raw,input:{id:"prefix-{{/message}}",add:["Label_42"]}}));
 assert.notEqual(connectorWriteHash(p),connectorWriteHash({...p,revision:2}));
 assert.notEqual(connectorWriteHash(p),connectorWriteHash({...p,credentialFingerprint:"b".repeat(64)}));
});
test("local fixture verifies actual write response, refuses revoked consent and unverified result, never retries",async t=>{
 let writes=0,mode:"ok"|"bad"="ok",consent=true;
 const server=createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  if(req.method==="GET"){res.end(JSON.stringify([{id:"Label_42",type:"user"},{id:"TRASH",type:"system"}]));return;}
  if(req.method==="POST"){writes++;const chunks=[];for await(const chunk of req)chunks.push(chunk);assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()),{addLabelIds:["Label_42"]});res.end(JSON.stringify({id:"m1",labelIds:mode==="ok"?["Label_42"]:[]}));return;}
  res.writeHead(404).end();
 });
 await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));t.after(()=>new Promise<void>(r=>server.close(()=>r())));
 const base="http://127.0.0.1:"+(server.address() as {port:number}).port;
 const ports={current:()=>consent,labels:async()=>await (await fetch(base+"/labels")).json(),modify:async(id:string,labels:string[])=>{assert.equal(id,"m1");return (await fetch(base+"/modify",{method:"POST",body:JSON.stringify({addLabelIds:labels})})).json();}};
 assert.deepEqual(await executePinnedLabel(pin(),ports),{messageId:"m1",addedLabelIds:["Label_42"],verified:true});
 assert.equal(writes,1);
 await assert.rejects(()=>executePinnedLabel(pin(),{...ports,labels:async()=>{const v=await ports.labels();consent=false;return v;}}));
 assert.equal(writes,1);
 consent=true;mode="bad";await assert.rejects(()=>executePinnedLabel(pin(),ports),/non vérifiable/);assert.equal(writes,2);
});
