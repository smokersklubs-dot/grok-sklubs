import {createHash} from "node:crypto";
import {directArt,parseArtBrief,type ArtBrief} from "./creative-direction.js";
export type ReferenceLock={id:string;sha256:string;kind:"product"|"character"|"artwork"|"scene";preserve:string[]};
export type MasterScene={version:1;revision:number;brief:ArtBrief;references:ReferenceLock[];locked:string[]};
const invalid=():never=>{throw new Error("Invalid creative workflow");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function str(v:unknown,max:number,empty=false){if(typeof v!=="string"||v.length>max||!empty&&!v.trim())return invalid();return v;}
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))return invalid();return v;}
function list(v:unknown,max:number){if(!Array.isArray(v)||v.length>max)return invalid();return Array.from(v) as unknown[];}
function int(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
export function parseMasterScene(raw:unknown):MasterScene{
 const o=obj(raw,["version","revision","brief","references","locked"]);if(o.version!==1)return invalid();
 const brief=parseArtBrief(o.brief);
 const references=list(o.references,8).map(v=>{const r=obj(v,["id","sha256","kind","preserve"]);if(typeof r.sha256!=="string"||!/^[a-f0-9]{64}$/.test(r.sha256)||!["product","character","artwork","scene"].includes(r.kind as string))return invalid();const preserve=list(r.preserve,12).map(x=>str(x,200));if(!preserve.length)return invalid();return {id:id(r.id),sha256:r.sha256,kind:r.kind as ReferenceLock["kind"],preserve};});
 if(new Set(references.map(r=>r.id)).size!==references.length)return invalid();
 const locked=list(o.locked,20).map(v=>str(v,200));if(new Set(locked).size!==locked.length)return invalid();
 return {version:1,revision:int(o.revision,1,1000000),brief,references,locked};
}
export function sceneDigest(scene:MasterScene){return createHash("sha256").update(JSON.stringify(parseMasterScene(scene))).digest("hex");}
export function proposeSceneRevision(raw:unknown,request:unknown){
 const scene=parseMasterScene(raw),r=obj(request,["expectedRevision","expectedDigest","changes","preserve","region"]);
 if(r.expectedRevision!==scene.revision||r.expectedDigest!==sceneDigest(scene))throw new Error("Reference scene changed");
 const changes=list(r.changes,8).map(v=>str(v,500));if(!changes.length)return invalid();
 const preserve=list(r.preserve,12).map(v=>str(v,200));
 let region:null|{x:number;y:number;width:number;height:number}=null;
 if(r.region!==null){const b=obj(r.region,["x","y","width","height"]),x=int(b.x,0,9999),y=int(b.y,0,9999);region={x,y,width:int(b.width,1,10000-x),height:int(b.height,1,10000-y)};}
 return {baseRevision:scene.revision,baseDigest:sceneDigest(scene),changes,preserve:[...new Set([...scene.locked,...scene.references.flatMap(r=>r.preserve),...preserve])],region,requiresReferenceWorkflow:scene.references.length>0,requiresMask:region!==null,applied:false,rendered:false,approved:false};
}
// Operator-controlled allowlist. Never accept model filename or custom nodes from assistant arguments.
export type ApprovedCheckpoint={file:string;family:"sdxl";licenseReviewed:boolean;sha256:string};
export function buildComfyTextWorkflow(raw:unknown,approved:ApprovedCheckpoint,jobId:string){
 const o=obj(raw,["scene","width","height","seed","steps"]);
 const scene=parseMasterScene(o.scene),direction=directArt(scene.brief);
 if(direction.medium!=="image-generation"||scene.references.length||scene.locked.length||scene.brief.preserve.length||scene.brief.exactCopy.length)throw new Error("Text-only workflow cannot guarantee reference, locked content or exact copy fidelity");
 if(!approved.licenseReviewed||approved.family!=="sdxl"||! /^[a-zA-Z0-9_.-]{1,160}\.safetensors$/.test(approved.file)||! /^[a-f0-9]{64}$/.test(approved.sha256))return invalid();
 if(!/^[a-f0-9]{32}$/.test(jobId))return invalid();
 const width=int(o.width,512,1536),height=int(o.height,512,1536),seed=int(o.seed,0,2147483647),steps=int(o.steps,15,40);
 if(width%64||height%64||width*height>1572864)return invalid();
 const ratios:Record<string,number>={"1:1":1,"4:5":4/5,"3:2":3/2,"2:3":2/3,"16:9":16/9,"9:16":9/16};
 if(scene.brief.aspect!=="custom"&&Math.abs(width/height-ratios[scene.brief.aspect])>0.04)return invalid();
 const prefix="sklubot_"+jobId;
 const prompt={
 "1":{class_type:"CheckpointLoaderSimple",inputs:{ckpt_name:approved.file}},
 "2":{class_type:"CLIPTextEncode",inputs:{clip:["1",1],text:direction.prompt}},
 "3":{class_type:"CLIPTextEncode",inputs:{clip:["1",1],text:scene.brief.avoid.join("; ")}},
 "4":{class_type:"EmptyLatentImage",inputs:{width,height,batch_size:1}},
 "5":{class_type:"KSampler",inputs:{model:["1",0],positive:["2",0],negative:["3",0],latent_image:["4",0],seed,steps,cfg:6,sampler_name:"dpmpp_2m",scheduler:"karras",denoise:1}},
 "6":{class_type:"VAEDecode",inputs:{samples:["5",0],vae:["1",2]}},
 "7":{class_type:"SaveImage",inputs:{images:["6",0],filename_prefix:prefix}}
 };
 return {prompt,outputNode:"7",prefix,width,height,seed,steps,checkpointDigest:approved.sha256,sceneDigest:sceneDigest(scene),executed:false,authorization:"not-granted" as const};
}
