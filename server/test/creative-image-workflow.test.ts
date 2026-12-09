import {test} from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {parseMasterScene,sceneDigest,proposeSceneRevision,buildComfyTextWorkflow} from "../src/creative-image-workflow.js";
import {inspectCreativeImage,compareOutsideRegion} from "../src/creative-image-inspection.js";
import {createComfyImageClient,type ComfyTransport} from "../src/creative-comfy-client.js";
const brief={purpose:"photography",objective:"Fictional campaign",audience:"Professionals",subject:"Matte container",concept:"Quiet editorial",composition:"One hero",lighting:"Softbox left",materials:"Matte film",palette:"Charcoal",typography:"",exactCopy:[],preserve:[],avoid:["Clutter"],aspect:"1:1",quality:"premium"};
const scene={version:1,revision:1,brief,references:[],locked:[]};
const approved={file:"synthetic.safetensors",family:"sdxl" as const,licenseReviewed:true,sha256:"a".repeat(64)};
const input={scene,width:512,height:512,seed:42,steps:25};
const jobId="12345678-1234-1234-1234-123456789abc";
test("typed text-only workflow has a fixed seven-node graph and no authorization",()=>{
 const r=buildComfyTextWorkflow(input,approved,"b".repeat(32));assert.equal(Object.keys(r.prompt).length,7);assert.equal(r.prompt["1"].inputs.ckpt_name,approved.file);assert.equal(r.prompt["7"].inputs.filename_prefix,"sklubot_"+"b".repeat(32));assert.equal(r.executed,false);
 for(const bad of [{...input,width:513},{...input,steps:100},{...input,scene:{...scene,locked:["Logo"]}},{...input,scene:{...scene,brief:{...brief,exactCopy:["Exact"]}}}])assert.throws(()=>buildComfyTextWorkflow(bad,approved,"b".repeat(32)));
 assert.throws(()=>buildComfyTextWorkflow(input,{...approved,file:"../bad.safetensors"},"b".repeat(32)));assert.throws(()=>buildComfyTextWorkflow(input,{...approved,licenseReviewed:false},"b".repeat(32)));
});
test("revision locks keep reference digests and require mask/reference workflow",()=>{
 const s=parseMasterScene({...scene,references:[{id:"hero",sha256:"c".repeat(64),kind:"product",preserve:["Shape"]}],locked:["Artwork"]});
 const change={expectedRevision:1,expectedDigest:sceneDigest(s),changes:["Change background"],preserve:["Text"],region:{x:0,y:0,width:5000,height:5000}};
 const r=proposeSceneRevision(s,change);assert.deepEqual(r.preserve,["Artwork","Shape","Text"]);assert.equal(r.requiresMask,true);assert.equal(r.requiresReferenceWorkflow,true);assert.equal(r.applied,false);assert.throws(()=>proposeSceneRevision(s,{...change,expectedRevision:2}));assert.throws(()=>buildComfyTextWorkflow({...input,scene:s},approved,"b".repeat(32)));
});
const base=Buffer.alloc(64*64*4,255);
const png=(raw:Buffer)=>sharp(raw,{raw:{width:64,height:64,channels:4}}).png().toBuffer();
test("real PNG inspection counts decoded pixels",async()=>{const r=await inspectCreativeImage(await png(base));assert.equal(r.width,64);assert.equal(r.nearWhiteOpaquePixels,4096);assert.equal(r.artisticQualityVerified,false);});
test("localized edit preserves pixels outside rectangle",async()=>{const edit=Buffer.from(base);edit[0]=0;const r=await compareOutsideRegion(await png(base),await png(edit),{x:0,y:0,width:1,height:1});assert.equal(r.changedInside,1);assert.equal(r.changedOutside,0);assert.equal(r.outsideExactlyPreserved,true);});
test("one unexpected pixel outside is detected",async()=>{const edit=Buffer.from(base);edit[4]=0;const a=await png(base),b=await png(edit);assert.equal((await compareOutsideRegion(a,b,{x:0,y:0,width:1,height:1})).changedOutside,1);assert.equal((await compareOutsideRegion(a,b,{x:0,y:0,width:64,height:64})).outsideExactlyPreserved,null);});
test("invalid images and regions fail closed",async()=>{const a=await png(base);await assert.rejects(inspectCreativeImage(Buffer.from("not image")));await assert.rejects(compareOutsideRegion(a,a,{x:64,y:0,width:1,height:1}));});
test("mock Comfy transport retrieves only the submitted job's matching PNG",async()=>{
 let prefix="",bad=false;const calls:string[]=[];
 const rendered=await sharp({create:{width:512,height:512,channels:3,background:"#ffffff"}}).png().toBuffer();
 const transport:ComfyTransport=async(path,init)=>{calls.push(path);if(path==="/prompt"){prefix=JSON.parse(init.body!).prompt["7"].inputs.filename_prefix;return Response.json({prompt_id:jobId});}
 if(path==="/history/"+jobId)return Response.json({[jobId]:{status:{completed:true,status_str:"success"},outputs:{"7":{images:[{filename:bad?"other_00001_.png":prefix+"_00001_.png",subfolder:"",type:"output"}]}}}});
 if(path.startsWith("/view?"))return new Response(new Uint8Array(rendered),{headers:{"content-type":"image/png"}});throw Error("Unexpected route");};
 const client=createComfyImageClient(transport,approved),signal=new AbortController().signal;
 await assert.rejects(client.poll(jobId,signal));await client.submit(input,signal);const out=await client.poll(jobId,signal);assert.equal(out.state,"image-retrieved");
 bad=true;await assert.rejects(client.poll(jobId,signal));assert.equal(calls.filter(p=>p.startsWith("/view?")).length,1);assert.equal(client.forget(jobId),true);await assert.rejects(client.poll(jobId,signal));
});
