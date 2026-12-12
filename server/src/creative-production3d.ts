import {createHash} from "node:crypto";
import {exact,id,short} from "./creative-design-document.js";
const fail=():never=>{throw Error("Invalid 3D production plan");};
function n(v:unknown,min:number,max:number,integer=false){if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max||integer&&!Number.isSafeInteger(v))return fail();return v;}
function arr(v:unknown,min:number,max:number){if(!Array.isArray(v)||v.length<min||v.length>max)return fail();return Array.from(v) as unknown[];}
function vec(v:unknown,min=-100,max=100){return arr(v,3,3).map(x=>n(x,min,max)) as [number,number,number];}
function hash(v:unknown){if(typeof v!=="string"||!/^[a-f0-9]{64}$/.test(v))return fail();return v;}
function unique<T extends {id:string}>(xs:T[]){if(new Set(xs.map(x=>x.id)).size!==xs.length)return fail();return xs;}
const rgba=(v:unknown)=>{if(typeof v!=="string"||!/^#[0-9a-f]{6}$/i.test(v))return fail();return v.toLowerCase();};
function angle(position:number[],target:number[]){if(Math.hypot(...position.map((x,i)=>x-target[i]))<.01)return fail();}
export function parseProduction3D(raw:unknown){
 const o=exact(raw,["version","revision","title","assetSha256","identity","fps","width","height","renderer","lights","shots","rigTracks","faceTracks"]);
 if(o.version!==1||!["cycles","eevee"].includes(o.renderer as string)||![24,25,30].includes(o.fps as number))return fail();
 const identity=arr(o.identity,1,16).map(v=>short(v,200));
 const lights=unique(arr(o.lights,1,6).map(v=>{const l=exact(v,["id","position","target","power","size","color"]),position=vec(l.position),target=vec(l.target);angle(position,target);return {id:id(l.id),position,target,power:n(l.power,1,10000),size:n(l.size,.05,30),color:rgba(l.color)};}));
 let end=0;
 const shots=unique(arr(o.shots,1,16).map(v=>{const s=exact(v,["id","label","start","end","lens","camera"]),start=n(s.start,0,1800,true),last=n(s.end,1,1800,true);if(start!==end||last<=start)return fail();end=last;
 const camera=arr(s.camera,2,20).map(v=>{const k=exact(v,["frame","position","target"]),position=vec(k.position),target=vec(k.target);angle(position,target);return {frame:n(k.frame,start,last,true),position,target};});
 if(camera[0].frame!==start||camera.at(-1)!.frame!==last||camera.some((k,i)=>i>0&&k.frame<=camera[i-1].frame))return fail();
 // Reject linear paths that pass through their own look-at target between keys.
 for(let i=1;i<camera.length;i++){const a=camera[i-1],b=camera[i],u=a.position.map((p,j)=>p-a.target[j]),v=b.position.map((p,j)=>p-b.target[j]-u[j]),vv=v.reduce((sum,x)=>sum+x*x,0),t=vv?Math.max(0,Math.min(1,-u.reduce((sum,x,j)=>sum+x*v[j],0)/vv)):0;if(Math.hypot(...u.map((x,j)=>x+t*v[j]))<.01)return fail();}
 return {id:id(s.id),label:short(s.label,100),start,end:last,lens:n(s.lens,18,120),camera};}));
 // Existing skeleton/morph targets only. These declarations do not create or validate a rig.
 const rigTracks=arr(o.rigTracks,0,32).map(v=>{const t=exact(v,["object","bone","keys"]),keys=arr(t.keys,2,24).map(v=>{const k=exact(v,["frame","rotation"]);return {frame:n(k.frame,0,end,true),rotation:vec(k.rotation,-180,180)};});if(keys.some((k,i)=>i>0&&k.frame<=keys[i-1].frame))return fail();return {object:short(t.object,100),bone:short(t.bone,100),keys};});
 const faceTracks=arr(o.faceTracks,0,32).map(v=>{const t=exact(v,["object","morph","keys"]),keys=arr(t.keys,2,24).map(v=>{const k=exact(v,["frame","weight"]);return {frame:n(k.frame,0,end,true),weight:n(k.weight,0,1)};});if(keys.some((k,i)=>i>0&&k.frame<=keys[i-1].frame))return fail();return {object:short(t.object,100),morph:short(t.morph,100),keys};});
 const pairs=(xs:string[])=>new Set(xs).size===xs.length;
 if(!pairs(rigTracks.map(t=>JSON.stringify([t.object,t.bone])))||!pairs(faceTracks.map(t=>JSON.stringify([t.object,t.morph]))))return fail();
 const width=n(o.width,320,1920,true),height=n(o.height,320,1920,true);if(width*height>2073600)return fail();
 return {version:1 as const,revision:n(o.revision,1,1000000,true),title:short(o.title,100),assetSha256:hash(o.assetSha256),identity,fps:o.fps as number,width,height,renderer:o.renderer as "cycles"|"eevee",lights,shots,rigTracks,faceTracks};
}
export function productionDigest(raw:unknown){return createHash("sha256").update(JSON.stringify(parseProduction3D(raw))).digest("hex");}
export function prepareProduction3D(raw:unknown,asset:{sha256:string;skins:number;morphTargets:number}){
 const p=parseProduction3D(raw);if(p.assetSha256!==asset.sha256||p.rigTracks.length&&!asset.skins||p.faceTracks.length&&!asset.morphTargets)throw Error("Asset or animation capability mismatch");
 return {plan:p,digest:productionDigest(p),frames:p.shots.at(-1)!.end,duration:p.shots.at(-1)!.end/p.fps,rigTargetNamesVerified:false,faceTargetNamesVerified:false,rendered:false,executed:false,notes:"Camera/light and existing rig/morph animation instructions. Verify names in the imported Blender scene; identity statements do not prove visual fidelity."};
}
export function reviseProduction3D(before:unknown,after:unknown,expected:unknown){
 const a=parseProduction3D(before),b=parseProduction3D(after);
 if(productionDigest(a)!==expected||b.revision!==a.revision+1||b.assetSha256!==a.assetSha256||JSON.stringify(b.identity)!==JSON.stringify(a.identity))throw Error("Identity or revision changed");
 return b;
}
