import {createConnection} from "node:net";
import {createHash} from "node:crypto";
import type {DispatcherPorts} from "./creative-compute-dispatch.js";
import type {StagedBundle} from "./creative-compute-bundle.js";
type Config={socketPath:string;token:string;workerId?:string};
type Job=Parameters<DispatcherPorts["verifyAndStage"]>[0];
const fail=()=>Error("native-broker-unavailable");
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const id=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function createNativeBrokerPorts(c:Config){
 const workerId=c.workerId??"contabo-linux";
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(workerId))throw fail();
 if(!/^\/[A-Za-z0-9_/-]+\.sock$/.test(c.socketPath)||c.socketPath.length>100||!/^[!-~]{32,128}$/.test(c.token))throw fail();
 function request(op:string,jobId:string,extra:Record<string,unknown>,parent:AbortSignal,ms:number,cap:number):Promise<unknown>{
  if(!id(jobId))throw fail();
  const signal=AbortSignal.any([parent,AbortSignal.timeout(ms)]);signal.throwIfAborted();
  const payload=JSON.stringify({token:c.token,op,jobId,...extra})+"\n";
  if(Buffer.byteLength(payload)>16384)throw fail();
  return new Promise((resolve,reject)=>{
   const conn=createConnection({path:c.socketPath});let ended=false,total=0;const chunks:Buffer[]=[];
   const finish=(e?:Error,v?:unknown)=>{if(ended)return;ended=true;signal.removeEventListener("abort",abort);conn.destroy();if(e)reject(e);else resolve(v);};
   const abort=()=>finish(fail());
   conn.on("error",()=>finish(fail()));conn.on("close",()=>{if(!ended)finish(fail());});
   signal.addEventListener("abort",abort,{once:true});if(signal.aborted){abort();return;}
   conn.on("connect",()=>{if(signal.aborted){abort();return;}conn.write(payload);});
   conn.on("data",b=>{if(!Buffer.isBuffer(b)){finish(fail());return;}total+=b.length;if(total>cap){finish(fail());return;}chunks.push(b);});
   conn.on("end",()=>{try{const raw=Buffer.concat(chunks).toString("utf8");if(!raw.endsWith("\n")||raw.trim().includes("\n"))throw fail();const x:unknown=JSON.parse(raw);if(!record(x)||x.ok!==true||!Object.hasOwn(x,"value"))throw fail();finish(undefined,x.value);}catch{finish(fail());}});
  });
 }
 function decode(value:unknown,cap:number){
  if(typeof value!=="string"||value.length>Math.ceil(cap/3)*4||/[^A-Za-z0-9+/=]/.test(value)||value.length%4!==0)throw fail();
  const b=Buffer.from(value,"base64");if(!b.length||b.length>cap||b.toString("base64")!==value)throw fail();return b;
 }
 const manifest=async(job:Job,signal:AbortSignal)=>{
  if(job.worker!==workerId)throw fail();
  const raw=decode(await request("manifest",job.id,{},signal,5000,100000),65536);
  const x:unknown=JSON.parse(raw.toString("utf8"));
  if(!record(x)||x.version!==1||x.operation!==job.operation||x.inputSha256!==job.digest||!Array.isArray(x.artifacts)||x.artifacts.length!==3)throw fail();
  const allowed=job.engine==="godot-linux"&&job.operation==="godot-export"?["game/project.godot","game/main.tscn","game/main.gd"]:job.engine==="blender-cpu"&&["blender-render","blender-cloth"].includes(job.operation)?["scene.blend","model.glb","preview.png"]:[];
  let total=0;const seen=new Set<string>();
  const entries=x.artifacts.map((e:unknown)=>{
   if(!record(e)||Object.keys(e).sort().join(",")!=="bytes,path,sha256"||typeof e.path!=="string"||!allowed.includes(e.path)||seen.has(e.path)||typeof e.bytes!=="number"||!Number.isSafeInteger(e.bytes)||e.bytes<1||typeof e.sha256!=="string"||!/^[a-f0-9]{64}$/.test(e.sha256))throw fail();
   total+=e.bytes;if(total>24*1024*1024)throw fail();seen.add(e.path);return {path:e.path,bytes:e.bytes,sha256:e.sha256};
  });
  return {raw,entries};
 };
 const readBundle=async(job:Job,signal:AbortSignal):Promise<StagedBundle>=>{
  const m=await manifest(job,signal);if(job.state==="succeeded"&&hash(m.raw)!==job.artifact)throw fail();
  const files=[];
  for(const entry of m.entries){
   const b=decode(await request("artifact",job.id,{name:entry.path},signal,8000,34*1024*1024),entry.bytes);
   if(b.length!==entry.bytes||hash(b)!==entry.sha256)throw fail();files.push({path:entry.path,bytes:b});
  }
  return {manifest:m.raw,files};
 };
 const ports:Pick<DispatcherPorts,"run"|"stopAndConfirm"|"verifyAndStage">={
  async run(job,worker,lease,input,signal){
   if(worker.id!==workerId||job.worker!==worker.id||lease.jobId!==job.id||lease.workerId!==worker.id||hash(Buffer.from(input))!==job.digest)throw fail();
   const x=await request("run",job.id,{lease,input:Buffer.from(input).toString("base64")},signal,175000,4096);
   if(!record(x)||typeof x.exitCode!=="number"||![0,1].includes(x.exitCode))throw fail();
   return {exitCode:x.exitCode};
  },
  async stopAndConfirm(job,worker,signal){if(worker.id!==workerId||job.worker!==worker.id)return false;return await request("stop",job.id,{},signal,9000,4096)===true;},
  async verifyAndStage(job,signal){const m=await manifest(job,signal);return hash(m.raw);}
 };
 return {...ports,readBundle};
}
