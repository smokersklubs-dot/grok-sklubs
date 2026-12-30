import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { MediaCase } from "./local-gpu-lab-routes.js";

const run = promisify(execFile);
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const LIMIT = 16*1024*1024;
type Environment = Record<string,string|undefined>;
const CASES = {
  "flux-text":["flux2-klein-4b","text-to-image","A blue unbranded paper pouch on a neutral studio backdrop."],
  "flux-edit":["flux2-klein-4b","image-edit","Change the background to pale gray, preserve the product shape."],
  "wan-text":["wan22-ti2v-5b","text-to-video","A navy unbranded paper pouch slowly rotates on a pale studio platform, fixed soft light."],
  "wan-image":["wan22-ti2v-5b","image-to-video","Slow camera orbit around the product pouch. Preserve materials, shape and color."],
} as const;
const absolute = (value: string|undefined) => {
  if (!value || !isAbsolute(value)) throw new Error("Trusted local lab path required.");
  return value;
};
async function boundedFile(path:string) {
  const stat=await lstat(path);
  if (!stat.isFile() || stat.size<=0 || stat.size>LIMIT) throw new Error("Invalid local artifact size or type.");
  const data=await readFile(path);
  if(data.length!==stat.size)throw new Error("Artifact size changed.");
  return data;
}
/** Native isolated media adapter. Only operator-controlled local paths; no caller URLs or prompts.
 * PYTHON and SCRIPT are absolute paths to a trusted local virtualenv and checked-out worker.
 * Network isolation is an operator prerequisite, not established by this function. */
export async function runLocalGpuMedia(env: Environment, testCase: MediaCase, signal: AbortSignal) {
  if (env.OLLOBU_GPU_QUALIFICATION_ENABLED!=="1" || env.OLLOBU_GPU_ISOLATED_LAB!=="1" || env.OLLOBU_GPU_MEDIA_LAB!=="1") throw new Error("Lab disabled.");
  const video=testCase.startsWith("wan-");
  if(video && env.OLLOBU_GPU_WAN_LAB!=="1")throw new Error("Wan lab disabled.");
  const [model,mode,prompt]=CASES[testCase];
  const prefix=video?"OLLOBU_GPU_WAN_":"OLLOBU_GPU_FLUX_";
  const python=absolute(env.OLLOBU_GPU_MEDIA_PYTHON);
  const script=absolute(env.OLLOBU_GPU_MEDIA_SCRIPT);
  const snapshot=absolute(env[prefix+"SNAPSHOT"]);
  const manifest=absolute(env[prefix+"MANIFEST"]);
  const gpu=env.OLLOBU_GPU_MEDIA_INDEX??"0";
  if(!/^\d{1,2}$/.test(gpu))throw new Error("Invalid GPU index.");
  const precision=env.OLLOBU_GPU_WAN_PRECISION??"fp16";
  if(video && precision!=="fp16" && precision!=="bf16")throw new Error("Invalid Wan precision profile.");
  const root=await mkdtemp(join(tmpdir(),"ollobu-media-lab-"));
  try {
    const artifact=join(root,video?"result.mp4":"result.png");
    const argv=[script,"render","--model",model,"--mode",mode,"--snapshot",snapshot,
      "--sha256-manifest",manifest,"--prompt",prompt,"--output",artifact,"--gpu",gpu];
    if(video)argv.push("--wan-precision",precision);
    if(testCase==="flux-edit"||testCase==="wan-image"){
      const source=await boundedFile(absolute(env.OLLOBU_GPU_MEDIA_SOURCE));
      const hash=env.OLLOBU_GPU_MEDIA_SOURCE_SHA256;
      if(!hash || !/^[a-fA-F0-9]{64}$/.test(hash) || digest(source)!==hash.toLowerCase())throw new Error("Source hash mismatch.");
      if(!source.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error("Expected source PNG.");
      const path=join(root,"source.png");
      const {writeFile}=await import("node:fs/promises");
      await writeFile(path,source,{mode:0o600,flag:"wx"});
      argv.push("--source",path);
    }
    // Never inherit app API keys or auth tokens. Do not retry or fall back.
    const childEnv:NodeJS.ProcessEnv={PATH:env.PATH??"/usr/bin:/bin",HOME:root,TMPDIR:root,
      HF_HUB_OFFLINE:"1",TRANSFORMERS_OFFLINE:"1",HF_HUB_DISABLE_TELEMETRY:"1",
      OLLOBU_GPU_ISOLATED_LAB:"1",OLLOBU_GPU_MEDIA_LAB:"1",OLLOBU_GPU_WAN_LAB:video?"1":"0",PYTHONNOUSERSITE:"1"};
    if(env.CUDA_VISIBLE_DEVICES)childEnv.CUDA_VISIBLE_DEVICES=env.CUDA_VISIBLE_DEVICES;
    const {stdout}=await run(python,argv,{env:childEnv,signal,timeout:video?10800000:900000,maxBuffer:1024*1024,killSignal:"SIGKILL"});
    const report=JSON.parse(stdout.trim().split("\n").at(-1)??"");
    const bytes=await boundedFile(artifact);
    const sha256=digest(bytes);
    const mime=video?"video/mp4":"image/png";
    const magic=video?bytes.subarray(4,8).toString()==="ftyp":bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    if (!magic || report.model!==model || report.mode!==mode || report.mime!==mime || report.sha256!==sha256 ||
      report.bytes!==bytes.length || report.local_only!==true || !Number.isFinite(report.peak_gpu_mib) || report.peak_gpu_mib<=256 ||
      !Number.isFinite(report.seconds) || report.seconds<=0 || report.width!==(video?448:768) || report.height!==(video?256:768) ||
      (video && (report.frames!==17 || report.fps!==16 || report.precision!==precision || report.visual_quality_qualified!==false || !Number.isInteger(report.time_projection_calls) || report.time_projection_calls<=0))) throw new Error("Worker artifact verification failed.");
    return {model,mode,mime,sha256,bytes:bytes.length,width:report.width,height:report.height,
      ...(video?{frames:report.frames,fps:report.fps,precision}:{}),seconds:report.seconds,peakGpuMib:report.peak_gpu_mib,
      artifactBase64:bytes.toString("base64"),visualInspectionComplete:false};
  } finally {await rm(root,{recursive:true,force:true});}
}
