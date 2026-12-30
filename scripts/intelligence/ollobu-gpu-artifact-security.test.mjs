import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, truncate, symlink, rm, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBoundedGpuArtifact, runLocalGpuMedia } from "../../server/src/local-gpu-media-worker.ts";

test("bounded artifact accepts exact bytes and a 16 MiB boundary", async(t)=>{
  const root=await mkdtemp(join(tmpdir(),"ollobu-artifact-test-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,"regular");
  await writeFile(path,Buffer.from("synthetic artifact"));
  assert.deepEqual(await readBoundedGpuArtifact(path),Buffer.from("synthetic artifact"));
  await truncate(path,16*1024*1024);
  assert.equal((await readBoundedGpuArtifact(path)).length,16*1024*1024);
  await truncate(path,16*1024*1024+1);
  await assert.rejects(readBoundedGpuArtifact(path),/Invalid local artifact/);
});
test("bounded artifact denies symlinks, missing files, empty files, directories and FIFOs", async(t)=>{
  const root=await mkdtemp(join(tmpdir(),"ollobu-artifact-test-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const target=join(root,"target");
  await writeFile(target,"synthetic");
  await symlink(target,join(root,"link"));
  await writeFile(join(root,"empty"),"");
  await mkdir(join(root,"directory"));
  for (const name of ["link","missing","empty","directory"])
    await assert.rejects(readBoundedGpuArtifact(join(root,name)));
  if(process.platform==="linux") {
    const fifo=join(root,"fifo");
    execFileSync("mkfifo",[fifo]);
    await assert.rejects(readBoundedGpuArtifact(fifo),/Invalid local artifact/);
  }
});

test("native media adapter rejects a subprocess-created artifact symlink", async(t)=>{
  const root=await mkdtemp(join(tmpdir(),"ollobu-worker-security-test-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const target=join(root,"outside.png");
  const script=join(root,"fixture.mjs");
  const png=Buffer.from([137,80,78,71,13,10,26,10,1,2,3]);
  await writeFile(target,png);
  await writeFile(script,`
    import {symlinkSync} from "node:fs";
    symlinkSync(${JSON.stringify(target)},process.argv[process.argv.indexOf("--output")+1]);
    console.log("{}");
  `);
  const env={OLLOBU_GPU_QUALIFICATION_ENABLED:"1",OLLOBU_GPU_ISOLATED_LAB:"1",OLLOBU_GPU_MEDIA_LAB:"1",
    OLLOBU_GPU_MEDIA_PYTHON:process.execPath,OLLOBU_GPU_MEDIA_SCRIPT:script,
    OLLOBU_GPU_FLUX_SNAPSHOT:root,OLLOBU_GPU_FLUX_MANIFEST:join(root,"manifest")};
  await assert.rejects(runLocalGpuMedia(env,"flux-text",AbortSignal.timeout(10000)),
    err=>err.code==="ELOOP");
});
