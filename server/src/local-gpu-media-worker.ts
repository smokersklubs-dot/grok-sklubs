import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { MediaCase } from "./local-gpu-lab-routes.js";

const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const LIMIT = 16*1024*1024;
type Environment = Record<string,string|undefined>;
const MAX_RUNTIME_MS = 15 * 60 * 1000;
const MAX_OUTPUT = 1024 * 1024;

/** The policy is deliberately capped even when operator configuration is malformed.
 * This bounds the local Linux worker, not a remote Kaggle session or its billing. */
export function gpuMediaRuntimeMs(env: Environment): number {
  const raw = env.OLLOBU_GPU_MEDIA_RUNTIME_SECONDS ?? "900";
  if (!/^[1-9]\d{0,2}$/.test(raw) || Number(raw)>900)
    throw new Error("Media lab runtime must be 1–900 seconds.");
  return Number(raw)*1000;
}

/** One bounded local process group, no shell, no retry. The trusted worker must
 * not daemonize or escape its process group. Linux only, fail closed elsewhere. */
export async function runBoundedGpuJob(binary:string, argv:string[], env:NodeJS.ProcessEnv,
  signal:AbortSignal, timeoutMs:number):Promise<string> {
  if(process.platform!=="linux" || !Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>MAX_RUNTIME_MS)
    throw new Error("Supported bounded Linux media execution required.");
  if(signal.aborted)throw new Error("GPU job cancelled before execution.");
  return new Promise((resolve,reject)=>{
    const child=spawn(binary,argv,{env,detached:true,stdio:["ignore","pipe","pipe"],shell:false});
    let failure:Error|undefined;
    let size=0;
    const stdout:Buffer[]=[];
    const killGroup=()=>{
      if(child.pid===undefined)return;
      try{process.kill(-child.pid,"SIGKILL");}
      catch(e){
        if((e as NodeJS.ErrnoException).code!=="ESRCH"){
          failure??=new Error("Could not confirm process group stop.");
          child.kill("SIGKILL");
        }
      }
    };
    const stop=(message:string)=>{failure??=new Error(message);killGroup();};
    const cancel=()=>stop("GPU job cancelled.");
    const timer=setTimeout(()=>stop("GPU job runtime limit exceeded."),timeoutMs);
    signal.addEventListener("abort",cancel,{once:true});
    // Cover a cancellation between the initial check and listener installation.
    if(signal.aborted)cancel();
    child.on("error",()=>{failure??=new Error("GPU worker process failed.");});
    function read(chunk:Buffer,save:boolean){
      size+=chunk.length;
      if(size>MAX_OUTPUT){stop("GPU job output limit exceeded.");return;}
      if(save&&!failure)stdout.push(chunk);
    }
    child.stdout.on("data",(chunk:Buffer)=>read(chunk,true));
    child.stderr.on("data",(chunk:Buffer)=>read(chunk,false));
    child.once("close",(code)=>{
      clearTimeout(timer);
      signal.removeEventListener("abort",cancel);
      // Also remove any same-group child which closed its inherited pipes.
      killGroup();
      if(failure)reject(failure);
      else if(code!==0)reject(new Error("GPU worker exited unsuccessfully."));
      else resolve(Buffer.concat(stdout).toString("utf8"));
    });
  });
}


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
// Bound allocation even if a concurrent writer changes the file; inspect and read
// the same descriptor, reject final-component symlinks and never block on a FIFO.
// Parent directories are still trusted operator paths or our private temp directory.
export async function readBoundedGpuArtifact(path:string) {
  if (typeof constants.O_NOFOLLOW !== "number" || typeof constants.O_NONBLOCK !== "number")
    throw new Error("Safe local artifact open unavailable.");
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const stat=await file.stat();
    if (!stat.isFile() || stat.size<=0 || stat.size>LIMIT) throw new Error("Invalid local artifact size or type.");
    const data=Buffer.alloc(stat.size+1);
    let offset=0;
    while(offset<data.length) {
      const {bytesRead}=await file.read(data,offset,data.length-offset,offset);
      if(bytesRead===0)break;
      offset+=bytesRead;
    }
    const after=await file.stat();
    if(offset!==stat.size || after.size!==stat.size || after.mtimeMs!==stat.mtimeMs || after.ctimeMs!==stat.ctimeMs)
      throw new Error("Artifact changed during read.");
    return data.subarray(0,offset);
  } finally {await file.close();}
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
  const imageProfile=env.OLLOBU_GPU_WAN_I2V_PROFILE??"product-locked";
  if(testCase==="wan-image" && !["baseline","product-locked"].includes(imageProfile))
    throw new Error("Invalid Wan I2V profile.");
  const locked=testCase==="wan-image" && imageProfile==="product-locked";
  const wide=testCase==="wan-text" && env.OLLOBU_GPU_WAN_T2V_PROFILE==="product-wide";
  if(testCase==="wan-text" && !["baseline","product-wide"].includes(env.OLLOBU_GPU_WAN_T2V_PROFILE??"baseline"))
    throw new Error("Invalid Wan T2V profile.");
  const timeoutMs=gpuMediaRuntimeMs(env);
  const root=await mkdtemp(join(tmpdir(),"ollobu-media-lab-"));
  try {
    const artifact=join(root,video?"result.mp4":"result.png");
    const argv=[script,"render","--model",model,"--mode",mode,"--snapshot",snapshot,
      "--sha256-manifest",manifest,"--prompt",prompt,"--output",artifact,"--gpu",gpu];
    const profile=locked?"product-locked":wide?"product-wide":"baseline";
    if(profile!=="baseline")argv.push("--wan-profile",profile);
    if(video)argv.push("--wan-precision",precision);
    if(testCase==="flux-edit"||testCase==="wan-image"){
      const source=await readBoundedGpuArtifact(absolute(env.OLLOBU_GPU_MEDIA_SOURCE));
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
    const stdout=await runBoundedGpuJob(python,argv,childEnv,signal,timeoutMs);
    const report=JSON.parse(stdout.trim().split("\n").at(-1)??"");
    const bytes=await readBoundedGpuArtifact(artifact);
    const sha256=digest(bytes);
    const mime=video?"video/mp4":"image/png";
    const magic=video?bytes.subarray(4,8).toString()==="ftyp":bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    if (profile!=="baseline" && (report.wan_profile!==profile || report.denoising_steps!==40)) throw new Error("Wan profile verification failed.");
    if (!magic || report.model!==model || report.mode!==mode || report.mime!==mime || report.sha256!==sha256 ||
      report.bytes!==bytes.length || report.local_only!==true || !Number.isFinite(report.peak_gpu_mib) || report.peak_gpu_mib<=256 ||
      !Number.isFinite(report.seconds) || report.seconds<=0 || report.width!==(video?448:768) || report.height!==(video?256:768) ||
      (video && (report.frames!==17 || report.fps!==16 || report.precision!==precision || report.visual_quality_qualified!==false || !Number.isInteger(report.time_projection_calls) || report.time_projection_calls<=0))) throw new Error("Worker artifact verification failed.");
    return {model,mode,mime,sha256,bytes:bytes.length,width:report.width,height:report.height,
      ...(profile!=="baseline"?{wanProfile:profile,denoisingSteps:40}:{}),
      ...(video?{frames:report.frames,fps:report.fps,precision}:{}),seconds:report.seconds,peakGpuMib:report.peak_gpu_mib,
      artifactBase64:bytes.toString("base64"),visualInspectionComplete:false};
  } finally {await rm(root,{recursive:true,force:true});}
}
