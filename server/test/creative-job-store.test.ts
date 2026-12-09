import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import sharp from "sharp";
import {prepareCreativeJob} from "../src/creative-job-state.js";
import type {ComfyTransport} from "../src/creative-comfy-client.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-creative-jobs-"));
process.env.SESSION_SECRET="synthetic-test-secret-creative-jobs";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
delete process.env.DB_PATH;delete process.env.CREATIVE_JOBS_ENABLED;
const {users,bots}=await import("../src/store.js");
const {q}=await import("../src/db.js");
const {creativeJobStore}=await import("../src/creative-job-store.js");
const {createCreativeJobRunner}=await import("../src/creative-job-runner.js");
const workerId="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const checkpoint={file:"synthetic.safetensors",family:"sdxl" as const,licenseReviewed:true,sha256:"a".repeat(64)};
const scene={version:1,revision:1,references:[],locked:[],brief:{purpose:"photography",objective:"Synthetic fixture",audience:"Testers",subject:"Matte sphere",concept:"Minimal",composition:"One subject",lighting:"Softbox",materials:"Ceramic",palette:"Grey",typography:"",exactCopy:[],preserve:[],avoid:[],aspect:"1:1",quality:"draft"}};
const input={scene,width:512,height:512,seed:42,steps:20};
test("disabled by default, encrypted state and owner/bot/thread/worker isolation; recovered job cannot resubmit",()=>{
 const a=users.create("jobs-a@example.test","Synthetic A","unused-test-hash"),b=users.create("jobs-b@example.test","Synthetic B","unused-test-hash");
 const bot=bots.create(a.id,{name:"Creative",hidden:true}),other=bots.create(b.id,{name:"Other",hidden:true});
 const scope={userId:a.id,botId:bot.id,generation:bot.generation,thread:0,workerId},state=prepareCreativeJob(input,checkpoint,workerId).state;
 assert.throws(()=>creativeJobStore.create(scope,state));process.env.CREATIVE_JOBS_ENABLED="1";
 try{
  creativeJobStore.create(scope,state);const s=creativeJobStore.transition(scope,state.id,1,"submitting");
  assert.equal(s.revision,2);assert.throws(()=>creativeJobStore.transition(scope,state.id,1,"submitted"));
  assert.equal(creativeJobStore.recover(scope,state.id).phase,"submission-unknown");
  assert.throws(()=>creativeJobStore.transition(scope,state.id,3,"submitting"));
  assert.throws(()=>creativeJobStore.read({...scope,thread:1},state.id));
  assert.throws(()=>creativeJobStore.read({...scope,workerId:"bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee"},state.id));
  assert.throws(()=>creativeJobStore.read({...scope,userId:b.id,botId:other.id,generation:other.generation},state.id));
  const row=q.get<{state_enc:string}>("SELECT state_enc FROM creative_jobs WHERE id=?",state.id)!;
  assert.ok(row.state_enc.startsWith("v2:"));assert.ok(!row.state_enc.includes(state.workflowDigest));
 }finally{delete process.env.CREATIVE_JOBS_ENABLED;}
});
test("runner persists before submission, reconciles late verified output and detects changed bytes",async()=>{
 const user=users.create("jobs-runner@example.test","Synthetic runner","unused-test-hash"),bot=bots.create(user.id,{name:"Creative",hidden:true});
 const scope={userId:user.id,botId:bot.id,generation:bot.generation,thread:0,workerId};
 let id="",prefix="",submits=0,history=false;
 let bytes=await sharp({create:{width:512,height:512,channels:3,background:"#ffffff"}}).png().toBuffer();
 const transport:ComfyTransport=async(path,init)=>{
  if(path.startsWith("/object_info/")){const node=path.split("/").at(-1)!;return Response.json({[node]:node==="CheckpointLoaderSimple"?{input:{required:{ckpt_name:[[checkpoint.file]]}}}:{}});}
  if(path==="/prompt"){submits++;const body=JSON.parse(init.body!);assert.equal(body.prompt_id,id);assert.equal(creativeJobStore.read(scope,id).phase,"submitting");prefix=body.prompt["7"].inputs.filename_prefix;throw Error("Synthetic lost acknowledgement");}
  if(path==="/api/jobs/"+id+"/cancel")return Response.json({cancelled:true});
  if(path==="/history/"+id)return Response.json(history?{[id]:{status:{completed:true,status_str:"success"},outputs:{"7":{images:[{filename:prefix+"_00001_.png",subfolder:"",type:"output"}]}}}}:{});
  if(path.startsWith("/view?"))return new Response(new Uint8Array(bytes));
  throw Error("Unexpected route");
 };
 process.env.CREATIVE_JOBS_ENABLED="1";
 try{
  const worker={scope,transport,checkpoint,qualifiedProtocol:true as const,dedicatedOwnerWorker:true as const,checkpointIdentityVerified:true as const};
  const r=createCreativeJobRunner(worker),prepared=r.prepare(input);id=prepared.id;
  const submitted=await r.submit(id,input,1,new AbortController().signal);assert.equal(submitted.phase,"submission-unknown");
  await assert.rejects(r.submit(id,input,submitted.revision,new AbortController().signal));assert.equal(submits,1);
  const resumed=createCreativeJobRunner(worker);assert.equal((await resumed.reconcile(id,new AbortController().signal)).job.phase,"submission-unknown");
  const cancel=await resumed.requestCancel(id,submitted.revision,new AbortController().signal);assert.equal(cancel.phase,"cancel-dispatched");
  history=true;const out=await resumed.reconcile(id,new AbortController().signal);assert.equal(out.job.phase,"output-verified");assert.equal(out.delivered,false);
  bytes=await sharp({create:{width:512,height:512,channels:3,background:"#000000"}}).png().toBuffer();
  await assert.rejects(resumed.reconcile(id,new AbortController().signal));
 }finally{delete process.env.CREATIVE_JOBS_ENABLED;}
});
