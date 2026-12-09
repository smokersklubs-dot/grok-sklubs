// Offline preflight for owner-approved Tripo/Blender GLB exports. Never publishes or modifies an asset.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { COMPANION_IDS } from "../../server/src/companions.ts";

const MAX_BYTES=20*1024*1024,MAX_JSON=2*1024*1024;
const requiredClips=["idle","thinking","working","waiting","speaking","happy","sleeping","listening","euphoric"];
const faceTargets=["blinkLeft","blinkRight","jawOpen","lookLeft","lookRight","lookUp","lookDown"];
const deny=reason=>{throw new Error(reason)};
const array=v=>Array.isArray(v)?v:[];
const object=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
const uint=v=>Number.isSafeInteger(v)&&v>=0;

export function inspectGlb(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<20||bytes.length>MAX_BYTES)deny("glb-size");
 if(bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)deny("glb-header");
 let offset=12,json=null,bin=0,binSeen=false;
 while(offset<bytes.length){
  if(offset+8>bytes.length)deny("glb-chunk-header");
  const size=bytes.readUInt32LE(offset),kind=bytes.readUInt32LE(offset+4);
  if(size%4!==0||offset+8+size>bytes.length)deny("glb-chunk-size");
  const start=offset+8,end=start+size;
  if(offset===12){
   if(kind!==0x4e4f534a||size>MAX_JSON)deny("glb-json");
   try{json=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(start,end)))}catch{deny("glb-json")}
  }else if(kind===0x004e4942&&!binSeen){bin=size;binSeen=true}
  else deny("glb-unqualified-chunk");
  offset=end;
 }
 if(!object(json)||json.asset?.version!=="2.0"||!array(json.meshes).length||!array(json.scenes).length||!array(json.nodes).length||!binSeen)deny("glb-scene");
 // Self-contained assets only. Unknown required extensions need separate renderer qualification.
 if(array(json.extensionsRequired).length)deny("glb-required-extension");
 const pending=[json];let inspected=0;
 while(pending.length){
  const v=pending.pop();if(++inspected>200000)deny("glb-complexity");
  if(v&&typeof v==="object"){
   if(Object.hasOwn(v,"uri"))deny("glb-external-or-inline-uri");
   for(const child of Object.values(v))if(child&&typeof child==="object")pending.push(child);
  }
 }
 const buffers=array(json.buffers);
 if(buffers.length!==1||!uint(buffers[0]?.byteLength)||buffers[0].byteLength>bin||bin-buffers[0].byteLength>3)deny("glb-buffer");
 for(const v of array(json.bufferViews)){
  if(!object(v)||v.buffer!==0||!uint(v.byteOffset??0)||!uint(v.byteLength)||(v.byteOffset??0)+v.byteLength>buffers[0].byteLength)deny("glb-buffer-view");
 }
 for(const i of array(json.images)){
  if(!object(i)||!uint(i.bufferView)||i.bufferView>=array(json.bufferViews).length||!["image/png","image/jpeg"].includes(i.mimeType))deny("glb-image");
 }
 const clips=new Set(array(json.animations).map(a=>a?.name).filter(n=>typeof n==="string"));
 const morphs=new Set(array(json.meshes).flatMap(m=>array(m?.extras?.targetNames)).filter(n=>typeof n==="string"));
 const missingClips=requiredClips.filter(n=>!clips.has(n));
 const missingMorphs=faceTargets.filter(n=>!morphs.has(n));
 // Names are an inventory, not proof of working animation channels or visual fidelity.
 return {bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),meshes:json.meshes.length,
  skins:array(json.skins).length,clips:[...clips].sort(),morphs:[...morphs].sort(),missingClips,missingMorphs,
  preflightPassed:true,productionQualified:false};
}

export function inspectDirectory(dir){
 const allowed=new Set(COMPANION_IDS),models=[],rejected=[];
 for(const entry of readdirSync(dir,{withFileTypes:true}).filter(e=>e.name.endsWith(".glb")).sort((a,b)=>a.name.localeCompare(b.name))){
  const id=entry.name.slice(0,-4),file=join(dir,entry.name);
  if(!entry.isFile()||!allowed.has(id)){rejected.push({id,reason:"unapproved-catalog-id-or-file"});continue}
  try{
   if(statSync(file).size>MAX_BYTES)deny("glb-size");
   models.push({id,...inspectGlb(readFileSync(file))});
  }catch(e){rejected.push({id,reason:e instanceof Error?e.message:"preflight-failed"})}
 }
 const found=new Set(models.map(m=>m.id));
 return {catalogImages:COMPANION_IDS.length,models,rejected,missing:COMPANION_IDS.filter(id=>!found.has(id)),productionQualified:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const dir=process.argv[2];if(!dir){console.error("Usage: node --experimental-strip-types scripts/companions/inspect-glb.mjs <approved GLB directory>");process.exitCode=2}
 else {try{const report=inspectDirectory(dir);console.log(JSON.stringify(report,null,2));if(report.rejected.length)process.exitCode=1}catch{console.error("Cannot inspect GLB directory");process.exitCode=2}}
}
