import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,stat} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as delay} from "node:timers/promises";
import {gpuMediaRuntimeMs,runBoundedGpuJob} from "../../server/src/local-gpu-media-worker.ts";
const run=(code,signal=new AbortController().signal,ms=2000,args=[]) =>
  runBoundedGpuJob(process.execPath,["-e",code,...args],{PATH:"/usr/bin:/bin"},signal,ms);

test("runtime is at most 15 minutes, malformed and longer values refuse",()=>{
  assert.equal(gpuMediaRuntimeMs({}),900000);
  assert.equal(gpuMediaRuntimeMs({OLLOBU_GPU_MEDIA_RUNTIME_SECONDS:"1"}),1000);
  for(const x of ["","0","901","999","900.0","-1","1e2"," 90","099","10000"])
    assert.throws(()=>gpuMediaRuntimeMs({OLLOBU_GPU_MEDIA_RUNTIME_SECONDS:x}));
});
test("real CPU child success and nonzero exit",async()=>{
  assert.equal(await run("console.log('ok')"),"ok\n");
  await assert.rejects(run("process.exit(4)"),/unsuccessfully/);
});
test("refuses already cancelled or out-of-policy runtime",async()=>{
  await assert.rejects(run("process.exit(0)",AbortSignal.abort()),/cancelled before/);
  await assert.rejects(run("process.exit(0)",new AbortController().signal,900001),/bounded Linux/);
});
test("real CPU deadline interrupts a worker",async()=>{
  await assert.rejects(run("setInterval(()=>{},1000)",new AbortController().signal,200),/runtime limit/);
});
test("real cancellation kills ordinary descendants after they start",async()=>{
  const root=await mkdtemp(join(tmpdir(),"ollobu-deadline-test-"));
  const controller=new AbortController();
  const started=join(root,"started"), late=join(root,"late");
  const descendant="require('node:fs').writeFileSync(process.argv[1],'started');setTimeout(()=>require('node:fs').writeFileSync(process.argv[2],'late'),1500)";
  const parent="require('node:child_process').spawn(process.execPath,['-e',process.argv[1],process.argv[2],process.argv[3]],{stdio:'ignore'});setInterval(()=>{},1000)";
  const job=run(parent,controller.signal,10000,[descendant,started,late]);
  const stopped=assert.rejects(job,/cancelled/);
  try{
    let ready=false;
    for(let i=0;i<100;i++){
      try{await stat(started);ready=true;break;}catch(e){if(e.code!=="ENOENT")throw e;}
      await delay(50);
    }
    assert.ok(ready,"descendant did not start");
    controller.abort();
    await stopped;
    assert.equal(await readFile(started,"utf8"),"started");
    await delay(1600);
    await assert.rejects(stat(late),{code:"ENOENT"});
  }finally{controller.abort();await stopped.catch(()=>{});await rm(root,{recursive:true,force:true});}
});
test("real cancellation stops the worker",async()=>{
  const controller=new AbortController();
  const promise=run("setInterval(()=>{},1000)",controller.signal);
  setTimeout(()=>controller.abort(),100);
  await assert.rejects(promise,/cancelled/);
});
test("bounded combined log output and no retry",async()=>{
  await assert.rejects(run("process.stdout.write('a'.repeat(700000));process.stderr.write('b'.repeat(700000));setInterval(()=>{},1000)"),/output limit/);
});
