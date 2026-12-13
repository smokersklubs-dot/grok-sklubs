import {createHash} from "node:crypto";
export type Vec3=[number,number,number];
export type SceneObject={id:string;name:string;shape:"box"|"sphere"|"cylinder";material:string;position:Vec3;rotation:Vec3;scale:Vec3;locked:boolean};
export type Scene3D={version:1;revision:number;title:string;materials:{id:string;color:string;metallic:number;roughness:number}[];objects:SceneObject[];animation:{name:string;duration:number;tracks:{object:string;keys:{time:number;position:Vec3}[]}[]}|null};
const fail=():never=>{throw Error("Invalid 3D scene");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail();return o;}
const id=(v:unknown)=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,48}$/.test(v)?v:fail();
const str=(v:unknown,max:number)=>typeof v==="string"&&v.trim()&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v)?v:fail();
function num(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)return fail();return v;}
function vec(v:unknown,min:number,max:number):Vec3{if(!Array.isArray(v)||v.length!==3)return fail();return Array.from(v,x=>num(x,min,max)) as Vec3;}
function arr(v:unknown,min:number,max:number){if(!Array.isArray(v)||v.length<min||v.length>max)return fail();return Array.from(v) as unknown[];}
function unique<T extends {id:string}>(xs:T[]){if(new Set(xs.map(x=>x.id)).size!==xs.length)return fail();return xs;}
export function parseScene3D(raw:unknown):Scene3D{
 const o=obj(raw,["version","revision","title","materials","objects","animation"]);if(o.version!==1||typeof o.revision!=="number"||!Number.isSafeInteger(o.revision)||o.revision<1||o.revision>1000000)return fail();
 const materials=unique(arr(o.materials,1,16).map(v=>{const m=obj(v,["id","color","metallic","roughness"]);if(typeof m.color!=="string"||!/^#[0-9a-f]{6}$/i.test(m.color))return fail();return {id:id(m.id),color:m.color.toLowerCase(),metallic:num(m.metallic,0,1),roughness:num(m.roughness,0,1)};}));
 const objects=unique(arr(o.objects,1,40).map(v=>{const a=obj(v,["id","name","shape","material","position","rotation","scale","locked"]),material=id(a.material);if(!["box","sphere","cylinder"].includes(a.shape as string)||!materials.some(m=>m.id===material)||typeof a.locked!=="boolean")return fail();return {id:id(a.id),name:str(a.name,100),shape:a.shape as SceneObject["shape"],material,position:vec(a.position,-50,50),rotation:vec(a.rotation,-360,360),scale:vec(a.scale,.01,20),locked:a.locked};}));
 let animation:Scene3D["animation"]=null;
 if(o.animation!==null){const a=obj(o.animation,["name","duration","tracks"]),duration=num(a.duration,.1,30);
 const tracks=arr(a.tracks,1,16).map(v=>{const t=obj(v,["object","keys"]),object=id(t.object);if(!objects.some(x=>x.id===object))return fail();const keys=arr(t.keys,2,20).map(k=>{const r=obj(k,["time","position"]);return {time:num(r.time,0,duration),position:vec(r.position,-50,50)};});if(keys[0].time!==0||keys.at(-1)!.time!==duration||keys.some((k,i)=>i>0&&Math.fround(k.time)<=Math.fround(keys[i-1].time)))return fail();return {object,keys};});
 if(new Set(tracks.map(t=>t.object)).size!==tracks.length)return fail();animation={name:str(a.name,80),duration,tracks};}
 return {version:1,revision:o.revision,title:str(o.title,100),materials,objects,animation};
}
export const scene3dDigest=(raw:unknown)=>createHash("sha256").update(JSON.stringify(parseScene3D(raw))).digest("hex");
export function reviseScene3D(raw:unknown,expectedRevision:unknown,expectedDigest:unknown,changes:unknown){
 const s=parseScene3D(raw);if(s.revision!==expectedRevision||scene3dDigest(s)!==expectedDigest)throw Error("Scene changed");
 for(const v of arr(changes,1,20)){const c=obj(v,["object","position","rotation","scale","material"]),o=s.objects.find(x=>x.id===id(c.object));if(!o||o.locked)throw Error("Object unavailable or locked");o.position=vec(c.position,-50,50);o.rotation=vec(c.rotation,-360,360);o.scale=vec(c.scale,.01,20);o.material=id(c.material);}
 return parseScene3D({...s,revision:s.revision+1});
}
