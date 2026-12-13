// Manual operator qualification only, never registered as an assistant tool or production route.
// Run on the dedicated Comfy worker's machine, with its network isolated and a reviewed SDXL model.
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {stat,mkdtemp,writeFile} from "node:fs/promises";
import {basename,join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as delay} from "node:timers/promises";
import {createComfyImageClient,type ComfyTransport} from "../src/creative-comfy-client.js";
const argv=process.argv.slice(2);
async function main(){
 if((argv.length!==3&&argv.length!==4)||argv[2]!=="--license-reviewed"||argv.length===4&&argv[3]!=="--render")throw Error("Usage: tsx scripts/creative-comfy-smoke.ts /absolute/checkpoint.safetensors expected_sha256 --license-reviewed [--render]");
 const [file,expected]=argv,name=basename(file);
 if(!/^[a-zA-Z0-9_.-]{1,160}\.safetensors$/.test(name)||!/^[a-f0-9]{64}$/.test(expected))throw Error("Invalid checkpoint or expected digest");
 const before=await stat(file);if(!before.isFile()||before.size<=0||before.size>30_000_000_000)throw Error("Invalid checkpoint size");
 const h=createHash("sha256");for await(const chunk of createReadStream(file))h.update(chunk);
 const after=await stat(file);if(before.size!==after.size||before.ino!==after.ino||before.mtimeMs!==after.mtimeMs||h.digest("hex")!==expected)throw Error("Checkpoint verification failed");
 const origin="http://127.0.0.1:8188";
 const transport:ComfyTransport=(path,init)=>{
  if(!(/^\/object_info\/(CheckpointLoaderSimple|CLIPTextEncode|EmptyLatentImage|KSampler|VAEDecode|SaveImage)$/.test(path)&&init.method==="GET"||path==="/prompt"&&init.method==="POST"||/^\/history\/[a-f0-9-]{36}$/.test(path)&&init.method==="GET"||path.startsWith("/view?")&&init.method==="GET"))throw Error("Unexpected worker route");
  const url=new URL(path,origin);if(url.origin!==origin)throw Error("Worker origin changed");
  return fetch(url,{method:init.method,body:init.body,signal:init.signal,redirect:"error",headers:init.body?{"content-type":"application/json"}:undefined});
 };
 const controller=new AbortController();
 process.once("SIGINT",()=>controller.abort());
 const client=createComfyImageClient(transport,{file:name,family:"sdxl",licenseReviewed:true,sha256:expected});
 const preflight=await client.preflight(controller.signal);
 console.log(JSON.stringify({preflight,localFileHashVerified:true,workerFileIdentityVerified:false,renderRequested:argv.includes("--render")}));
 if(!preflight.compatibleCandidate)throw Error("Worker preflight failed");
 if(!argv.includes("--render"))return;
 const scene={version:1,revision:1,references:[],locked:[],brief:{purpose:"photography",objective:"Synthetic smoke test",audience:"Test reviewers",subject:"One unbranded matte ceramic sphere",concept:"Minimal studio test",composition:"Centered on a neutral plinth",lighting:"Soft daylight",materials:"Matte ceramic",palette:"Neutral grey",typography:"",exactCopy:[],preserve:[],avoid:["Text","Logos"],aspect:"1:1",quality:"draft"}};
 const job=await client.submit({scene,width:512,height:512,seed:42,steps:20},controller.signal);
 console.log(JSON.stringify(job));
 const deadline=Date.now()+300000;
 while(Date.now()<deadline){
  await delay(2000,undefined,{signal:controller.signal});
  const result=await client.poll(job.promptId,controller.signal);
  if(result.state==="failed")throw Error("Worker reported failure");
  if(result.state==="image-retrieved"){
   const dir=await mkdtemp(join(tmpdir(),"sklubot-comfy-smoke-"));
   await writeFile(join(dir,"synthetic.png"),result.bytes,{flag:"wx"});
   await writeFile(join(dir,"report.json"),JSON.stringify({job:job.promptId,report:result.report,sceneDigest:result.sceneDigest,checkpointDigest:result.checkpointDigest,synthetic:true},null,2),{flag:"wx"});
   console.log(JSON.stringify({outputDirectory:dir,technicalInspectionPassed:true,artisticQualityVerified:false}));return;
  }
 }
 throw Error("Polling deadline reached. The worker job may still be running; reconcile the printed promptId locally. No automatic retry or interrupt.");
}
main().catch(e=>{console.error(String(e instanceof Error?e.message:e));console.error("No automatic retry. A submitted job may remain active; inspect the dedicated worker.");process.exitCode=1;});
