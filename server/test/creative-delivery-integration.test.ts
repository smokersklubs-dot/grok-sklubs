import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import sharp from "sharp";
import {prepareCreativeJob} from "../src/creative-job-state.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-creative-delivery-"));
process.env.SESSION_SECRET="synthetic-delivery-test-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
delete process.env.DB_PATH;
const {users,bots,rows}=await import("../src/store.js");
const {q}=await import("../src/db.js");
const {creativeJobStore}=await import("../src/creative-job-store.js");
const {deliverCreativeOutput}=await import("../src/creative-output-delivery.js");
const {storeExactBytes,attachmentAt,readLibraryFile}=await import("../src/computer.js");
const workerId="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",checkpoint={file:"synthetic.safetensors",family:"sdxl" as const,licenseReviewed:true,sha256:"a".repeat(64)};
const scene={version:1,revision:1,references:[],locked:[],brief:{purpose:"photography",objective:"Synthetic fixture",audience:"Testers",subject:"Matte sphere",concept:"Minimal",composition:"One subject",lighting:"Softbox",materials:"Ceramic",palette:"Grey",typography:"",exactCopy:[],preserve:[],avoid:[],aspect:"1:1",quality:"draft"}};
test("verified output delivers only once into its scoped conversation",async()=>{
 const user=users.create("delivery@example.test","Synthetic delivery","unused-test-hash"),bot=bots.create(user.id,{name:"Creative",hidden:true});
 const scope={userId:user.id,botId:bot.id,generation:bot.generation,thread:0,workerId};
 const bytes=await sharp({create:{width:512,height:512,channels:3,background:"#ccddee"}}).png().toBuffer(),digest=createHash("sha256").update(bytes).digest("hex");
 const signal=new AbortController().signal;
 process.env.CREATIVE_JOBS_ENABLED="1";
 try{
  const s=prepareCreativeJob({scene,width:512,height:512,seed:42,steps:20},checkpoint,workerId).state;
  creativeJobStore.create(scope,s);
  await assert.rejects(deliverCreativeOutput(scope,s.id,bytes,signal));
  creativeJobStore.transition(scope,s.id,1,"submitting");
  creativeJobStore.transition(scope,s.id,2,"submitted");
  creativeJobStore.transition(scope,s.id,3,"output-verified",digest);
  await assert.rejects(deliverCreativeOutput({...scope,thread:1},s.id,bytes,signal));
  const result=await deliverCreativeOutput(scope,s.id,bytes,signal);
  assert.equal(result.delivered,true);assert.equal(result.replayed,false);
  const again=await deliverCreativeOutput(scope,s.id,bytes,signal);
  assert.equal(again.replayed,true);assert.equal(again.rowSeq,result.rowSeq);
  const row=rows.get(bot.id,bot.generation,result.rowSeq);
  assert.equal(row?.body.kind,"message");
  if(row?.body.kind==="message")assert.equal(row.body.attachments?.length,2);
  assert.equal(q.get<{n:number}>("SELECT count(*) AS n FROM creative_deliveries WHERE job_id=?",s.id)?.n,1);
  const wrong=await sharp({create:{width:512,height:512,channels:3,background:"#112233"}}).png().toBuffer();
  await assert.rejects(deliverCreativeOutput(scope,s.id,wrong,signal));
 }finally{delete process.env.CREATIVE_JOBS_ENABLED;}
});

test("exact native artifact write never overwrites or chooses a collision suffix",()=>{
 const user=users.create("delivery-exact@example.test","Synthetic exact","unused-test-hash");
 const bot=bots.create(user.id,{name:"Exact",hidden:true});
 const rel="images/exact.json";
 assert.equal(storeExactBytes(bot.id,rel,Buffer.from("one")).path,rel);
 assert.throws(()=>storeExactBytes(bot.id,rel,Buffer.from("two")));
 assert.equal(attachmentAt(bot.id,"images/exact-2.json"),null);
 assert.equal(readLibraryFile(bot.id,rel).toString(),"one");
});
