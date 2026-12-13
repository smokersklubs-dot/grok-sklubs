// Planning only. A declared engine is not an installed or authorized executable.
export const creativeEngines = {
 video: { existing:"SKLUBOT Video Studio", candidates:["FFmpeg/FFmpeg","mltframework/mlt","AcademySoftwareFoundation/OpenTimelineIO"] },
 image: { existing:"sharp + existing image tools", candidates:["lovell/sharp","Comfy-Org/ComfyUI","huggingface/diffusers"] },
 graphic: { existing:"React/HTML artifacts", candidates:["konvajs/konva","fabricjs/fabric.js"] },
 ui: { existing:"React artifact editor", candidates:["penpot/penpot","excalidraw/excalidraw"] },
 scene3d: { existing:null, candidates:["blender/blender","mrdoob/three.js","pmndrs/react-three-fiber","donmccurdy/glTF-Transform"] },
 game: { existing:null, candidates:["phaserjs/phaser","godotengine/godot","pixijs/pixijs"] },
 audio: { existing:"Studio audio tracks and local voice tools", candidates:["katspaugh/wavesurfer.js","Tonejs/Tone.js","m-bain/whisperX"] },
 motion: { existing:"Studio motion layers", candidates:["motion-canvas/motion-canvas","AcademySoftwareFoundation/OpenColorIO"] },
 capture: { existing:null, candidates:["obsproject/obs-studio"] },
} as const;
export type CreativeDomain=keyof typeof creativeEngines;
export const creativeOperations={
 "video-edit":{domain:"video",accept:["video","image","audio"],output:"video"},
 "image-edit":{domain:"image",accept:["image"],output:"image"},
 "graphic-design":{domain:"graphic",accept:["image","vector"],output:"vector"},
 "ui-prototype":{domain:"ui",accept:["image","vector"],output:"interface"},
 "scene-model":{domain:"scene3d",accept:["image","vector","model"],output:"model"},
 "scene-render":{domain:"scene3d",accept:["model","image"],output:"image"},
 "game-build":{domain:"game",accept:["image","vector","model","audio","interface"],output:"game"},
 "audio-edit":{domain:"audio",accept:["audio"],output:"audio"},
 "motion-render":{domain:"motion",accept:["image","vector","model","audio","video"],output:"video"},
 "capture-plan":{domain:"capture",accept:[],output:"brief"},
} as const;
export type Operation=keyof typeof creativeOperations;
export type AssetKind="video"|"image"|"audio"|"vector"|"interface"|"model"|"game"|"brief";
export type CreativeAsset={id:string;kind:AssetKind;label:string};
export type CreativeStep={id:string;operation:Operation;inputs:string[];outputId:string;instruction:string};
export type CreativePlan={version:1;title:string;assets:CreativeAsset[];steps:CreativeStep[]};
const invalid=():never=>{throw new Error("Invalid creative production plan");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function list(v:unknown,max:number){if(!Array.isArray(v)||v.length>max)return invalid();return Array.from(v) as unknown[];}
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))return invalid();return v;}
function str(v:unknown,max:number){if(typeof v!=="string"||!v.trim()||v.length>max)return invalid();return v;}
export function parseCreativePlan(raw:unknown):CreativePlan{
 const o=obj(raw,["version","title","assets","steps"]);if(o.version!==1)return invalid();
 const kinds=new Map<string,AssetKind>(),stepIds=new Set<string>();
 const assets=list(o.assets,50).map(v=>{const a=obj(v,["id","kind","label"]),key=id(a.id);
 if(kinds.has(key)||!["video","image","audio","vector","interface","model","game","brief"].includes(a.kind as string))return invalid();
 const kind=a.kind as AssetKind;kinds.set(key,kind);return {id:key,kind,label:str(a.label,160)};});
 const steps=list(o.steps,40).map(v=>{const s=obj(v,["id","operation","inputs","outputId","instruction"]),key=id(s.id),outputId=id(s.outputId);
 if(stepIds.has(key)||kinds.has(outputId)||typeof s.operation!=="string"||!Object.hasOwn(creativeOperations,s.operation))return invalid();
 const operation=s.operation as Operation,def=creativeOperations[operation],inputs=list(s.inputs,12).map(id);
 if(new Set(inputs).size!==inputs.length||inputs.some(i=>!kinds.has(i)||!(def.accept as readonly AssetKind[]).includes(kinds.get(i)!)))return invalid();
 if(["video-edit","image-edit","scene-render","audio-edit"].includes(operation)&&!inputs.length)return invalid();
 if(operation==="scene-render"&&!inputs.some(i=>kinds.get(i)==="model")||operation==="video-edit"&&!inputs.some(i=>["video","image"].includes(kinds.get(i)!)))return invalid();
 stepIds.add(key);kinds.set(outputId,def.output);return {id:key,operation,inputs,outputId,instruction:str(s.instruction,1000)};});
 if(!steps.length)return invalid();
 return {version:1,title:str(o.title,160),assets,steps};
}
export function describeCreativePlan(raw:unknown){
 const plan=parseCreativePlan(raw);
 return {plan,executed:false as const,authorization:"not-granted",steps:plan.steps.map(s=>{
 const d=creativeOperations[s.operation],engine=creativeEngines[d.domain];
 return {id:s.id,domain:d.domain,outputId:s.outputId,outputKind:d.output,existingCandidate:engine.existing,repositories:engine.candidates,status:"requires-runtime-and-authorization-check" as const};
 }),limitations:["Asset IDs are descriptive, not file access permissions.","No engine is launched, installed or purchased by this planner.","Existing candidates must be checked in the active account and environment before execution.","Model and asset licenses are separate from engine licenses."]};
}
