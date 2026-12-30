import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, writeFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runLocalGpuMedia} from "../../server/src/local-gpu-media-worker.ts";

// Synthetic subprocess report, not a model or CUDA test. The real archived MP4
// is used as input so the envelope has real container bytes.
async function fixture(t, claimedPrecision, claimedQuality=false, product=false) {
  const root=await mkdtemp(join(tmpdir(),"ollobu-media-precision-test-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const script=join(root,"worker.mjs");
  const artifact=new URL("../../docs/intelligence/kaggle-v4/wan-text.mp4",import.meta.url).pathname;
  await writeFile(script,`
    import {readFileSync,writeFileSync} from "node:fs";
    import {createHash} from "node:crypto";
    if(process.env.UNAUTHORIZED_PAID_KEY) process.exit(2);
    if(process.env.HF_HUB_OFFLINE!=="1" || process.argv[process.argv.indexOf("--wan-precision")+1]!=="bf16") process.exit(3);
    if (${product} && process.argv[process.argv.indexOf("--wan-profile")+1]!=="product-wide") process.exit(4);
    const bytes=readFileSync(${JSON.stringify(artifact)});
    writeFileSync(process.argv[process.argv.indexOf("--output")+1],bytes);
    console.log(JSON.stringify({model:"wan22-ti2v-5b",mode:"text-to-video",mime:"video/mp4",
      sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length,local_only:true,
      peak_gpu_mib:1024,seconds:1,width:448,height:256,frames:17,fps:16,time_projection_calls:1,
      wan_profile:${product}?"product-wide":"baseline",denoising_steps:${product}?40:24,
      precision:${JSON.stringify(claimedPrecision)},visual_quality_qualified:${JSON.stringify(claimedQuality)}}));
  `);
  return {OLLOBU_GPU_QUALIFICATION_ENABLED:"1",OLLOBU_GPU_ISOLATED_LAB:"1",OLLOBU_GPU_MEDIA_LAB:"1",
    OLLOBU_GPU_WAN_LAB:"1", OLLOBU_GPU_WAN_PRECISION:"bf16",OLLOBU_GPU_MEDIA_PYTHON:process.execPath,
    OLLOBU_GPU_MEDIA_SCRIPT:script,OLLOBU_GPU_WAN_SNAPSHOT:root,OLLOBU_GPU_WAN_MANIFEST:join(root,"manifest"),
    UNAUTHORIZED_PAID_KEY:"synthetic-not-a-secret"};
}
test("explicit BF16 profile reaches local worker without paid keys; quality stays unverified",async t=>{
  const result=await runLocalGpuMedia(await fixture(t,"bf16"),"wan-text",AbortSignal.timeout(10000));
  assert.equal(result.precision,"bf16");assert.equal(result.visualInspectionComplete,false);
});
test("reject worker precision mismatch, and visual self-certification",async t=>{
  for(const [precision,quality] of [["fp16",false],["bf16",true]])
    await assert.rejects(runLocalGpuMedia(await fixture(t,precision,quality),"wan-text",AbortSignal.timeout(10000)),/verification failed/);
});
test("reject unspecified automatic precision profile",async t=>{
  const env=await fixture(t,"bf16");env.OLLOBU_GPU_WAN_PRECISION="auto";
  await assert.rejects(runLocalGpuMedia(env,"wan-text",AbortSignal.timeout(10000)),/Invalid Wan precision/);
});

test("product-wide requires a matching 40-step worker report and stays unqualified",async t=>{
  const env=await fixture(t,"bf16",false,true);
  env.OLLOBU_GPU_WAN_T2V_PROFILE="product-wide";
  const result=await runLocalGpuMedia(env,"wan-text",AbortSignal.timeout(10000));
  assert.equal(result.denoisingSteps,40);
  assert.equal(result.wanProfile,"product-wide");
  assert.equal(result.visualInspectionComplete,false);
  const old=await fixture(t,"bf16");
  old.OLLOBU_GPU_WAN_T2V_PROFILE="product-wide";
  await assert.rejects(runLocalGpuMedia(old,"wan-text",AbortSignal.timeout(10000)),/profile verification failed/);
  old.OLLOBU_GPU_WAN_T2V_PROFILE="unknown";
  await assert.rejects(runLocalGpuMedia(old,"wan-text",AbortSignal.timeout(10000)),/Invalid Wan T2V/);
});

test("locked photo profile checks mode, steps and actual worker arguments",async t=>{
  const {createHash}=await import("node:crypto");
  const {readFile}=await import("node:fs/promises");
  const env=await fixture(t,"bf16");
  const source=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  env.OLLOBU_GPU_MEDIA_SOURCE=join(env.OLLOBU_GPU_WAN_SNAPSHOT,"source.png");
  env.OLLOBU_GPU_MEDIA_SOURCE_SHA256=createHash("sha256").update(source).digest("hex");
  await writeFile(env.OLLOBU_GPU_MEDIA_SOURCE,source);
  const script=env.OLLOBU_GPU_MEDIA_SCRIPT;
  const worker=(await readFile(script,"utf8")).replace('mode:"text-to-video"','mode:"image-to-video"')
    .replace(/wan_profile:.*denoising_steps:.*,/,'wan_profile:"product-locked",denoising_steps:40,');
  await writeFile(script,worker+'\nif(process.argv[process.argv.indexOf("--wan-profile")+1]!=="product-locked") process.exit(8);');
  const run=()=>runLocalGpuMedia(env,"wan-image",AbortSignal.timeout(10000));
  const result=await run();
  assert.equal(result.wanProfile,"product-locked");
  assert.equal(result.denoisingSteps,40);
  assert.equal(result.visualInspectionComplete,false);
  for(const invalid of [worker.replace("steps:40","steps:24"),worker.replace("product-locked","product-wide")]){
    await writeFile(script,invalid);
    await assert.rejects(run(),/profile verification failed/);
  }
  env.OLLOBU_GPU_WAN_I2V_PROFILE="unknown";
  await assert.rejects(run(),/Invalid Wan I2V/);
});
