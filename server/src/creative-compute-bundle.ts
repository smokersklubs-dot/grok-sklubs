import {createHash} from "node:crypto";
import {writeZip} from "./zipwrite.js";
import {inspectCreativeGLB} from "./creative-glb-inspect.js";
import {inspectCreativeImage} from "./creative-image-inspection.js";
import type {createCreativeQueue} from "./creative-compute-queue.js";
type Job=ReturnType<ReturnType<typeof createCreativeQueue>["read"]>;
export type StagedBundle={manifest:Buffer;files:readonly {path:string;bytes:Buffer}[]};
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const digest=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const fail=():never=>{throw Error("compute-bundle-refused");};
const modelNames=["scene.blend","model.glb","preview.png"];
const gameNames=["game/project.godot","game/main.tscn","game/main.gd"];
// Trusted host only after real stop and independent verifier. ZIP is download-only,
// not an executable artifact. No arbitrary paths, archives, or uploaded scripts.
export async function prepareComputeBundle(job:Job,stage:StagedBundle){
 if(job.state!=="succeeded"||!digest(job.artifact)||!Buffer.isBuffer(stage.manifest)||stage.manifest.length<1||stage.manifest.length>65536)return fail();
 const model=job.engine==="blender-cpu"&&["blender-render","blender-cloth"].includes(job.operation);
 const game=job.engine==="godot-linux"&&job.operation==="godot-export";
 if(!model&&!game)return fail();
 const allowed=model?modelNames:gameNames;
 if(!Array.isArray(stage.files)||stage.files.length!==allowed.length)return fail();
 const manifest=Buffer.from(stage.manifest);
 if(sha(manifest)!==job.artifact)return fail();
 const m=JSON.parse(manifest.toString("utf8"));
 if(!m||m.version!==1||m.inputSha256!==job.digest||m.operation!==job.operation||!Array.isArray(m.artifacts)||m.artifacts.length!==allowed.length)return fail();
 const source=new Map<string,Buffer>();let total=0;
 for(const f of stage.files){
  if(!f||!allowed.includes(f.path)||source.has(f.path)||!Buffer.isBuffer(f.bytes)||f.bytes.length<1)return fail();
  total+=f.bytes.length;if(total>24*1024*1024)return fail();
  if(game&&f.bytes.length>65536)return fail();
  source.set(f.path,Buffer.from(f.bytes));
 }
 const seen=new Set<string>();
 for(const e of m.artifacts){
  if(!e||Object.keys(e).sort().join(",")!=="bytes,path,sha256"||!allowed.includes(e.path)||seen.has(e.path)||!Number.isSafeInteger(e.bytes)||!digest(e.sha256))return fail();
  seen.add(e.path);const b=source.get(e.path);
  if(!b||b.length!==e.bytes||sha(b)!==e.sha256)return fail();
 }
 if(model){
  const blend=source.get("scene.blend")!;
  if(!blend.subarray(0,7).equals(Buffer.from("BLENDER"))&&!blend.subarray(0,4).equals(Buffer.from([0x28,0xb5,0x2f,0xfd])))return fail();
  const [,image]=await Promise.all([inspectCreativeGLB(source.get("model.glb")!),inspectCreativeImage(source.get("preview.png")!)]);
  if(image.format!=="png"||image.width>512||image.height>512)return fail();
 }else{
  // Worker template output is verified byte-for-byte, not claimed safe to execute.
  const decoder=new TextDecoder("utf-8",{fatal:true});
  for(const [name,b] of source){
   const text=decoder.decode(b);
   if(text.includes("\u0000")||!text.trim())return fail();
   if(name==="game/project.godot"&&!text.startsWith("config_version=5\n"))return fail();
   if(name==="game/main.tscn"&&!text.startsWith("[gd_scene "))return fail();
   if(name==="game/main.gd"&&!text.startsWith("extends Node3D\n"))return fail();
  }
 }
 const report={version:1,jobId:job.id,inputSha256:job.digest,manifestSha256:job.artifact,operation:job.operation,files:allowed.map(path=>({path,sha256:sha(source.get(path)!)})),downloadOnly:true,activeSourceReviewRequired:true,artisticQualityVerified:false,productionQualified:false};
 const mtime=new Date(2000,0,1);
 const zip=writeZip([...allowed.map(name=>({name,data:source.get(name)!,mtime})),{name:"manifest.json",data:manifest,mtime},{name:"SKLUBOT-report.json",data:JSON.stringify(report,null,2),mtime},{name:"README.txt",data:"Private SKLUBOT source bundle. Review active source before opening. Do not enable automatic execution. No guarantee of artistic quality or production certification.\n",mtime}]);
 if(zip.length>25*1024*1024)return fail();
 return {zip,sha256:sha(zip),report};
}
