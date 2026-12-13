import {createHash} from "node:crypto";
import type {CreativeOperation} from "./creative-compute-policy.js";
const operations=["preview","web-export","blender-cloth","nedo-cloth","blender-render","godot-export"] as const;
type Plan={version:1;operation:CreativeOperation;shape:"sphere"|"cube"|"torus";color:string;size:number;frames:number;format:"glb"|"gltf"|"obj"|"fbx"};
export function parseConversationCompute(raw:unknown):Plan{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("invalid compute plan");
 const p=raw as Record<string,unknown>;
 if(Object.keys(p).sort().join(",")!=="color,format,frames,operation,shape,size"||!operations.includes(p.operation as CreativeOperation)||!["sphere","cube","torus"].includes(String(p.shape))||typeof p.shape!=="string"||typeof p.color!=="string"||!/^#[0-9a-fA-F]{6}$/.test(p.color)||typeof p.size!=="number"||!Number.isInteger(p.size)||p.size<128||p.size>512||p.size%2||typeof p.frames!=="number"||!Number.isInteger(p.frames)||p.frames<2||p.frames>24||typeof p.format!=="string"||!["glb","gltf","obj","fbx"].includes(p.format))throw Error("invalid compute plan");
 return {version:1,operation:p.operation as CreativeOperation,shape:p.shape as Plan["shape"],color:p.color.toLowerCase(),size:p.size,frames:p.frames,format:p.format as Plan["format"]};
}
export function prepareConversationCompute(raw:unknown){
 const plan=parseConversationCompute(raw);
 const candidates:Record<CreativeOperation,string[]>={preview:["three-webgpu","three-webgl"],"web-export":["three-webgl"],"blender-cloth":["blender-cpu"],"nedo-cloth":["nedo-webgpu","nedo-cuda"],"blender-render":["blender-cpu","blender-gpu"],"godot-export":["godot-linux"]};
 const digest=createHash("sha256").update(JSON.stringify(plan)).digest("hex");
 return {plan,digest,candidates:candidates[plan.operation],state:"plan-only" as const,executed:false,queued:false,productionQualified:false,requiresHostAdmission:true};
}
// Fixed template. No raw model-generated script or HTML. The sandbox may deny WebGPU;
// a capability probe is only a local observation, not a server admission decision.
export function computePlanHtml(raw:unknown){
 const r=prepareConversationCompute(raw), json=JSON.stringify(r).replace(/</g,"\\u003c");
 return '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Creative Studio — plan</title><style>body{font:16px system-ui;margin:20px;max-width:680px}pre{white-space:pre-wrap;overflow-wrap:anywhere}button{padding:10px}canvas{width:100%;max-width:420px}</style><h2>Creative Studio — plan privé</h2><p>Plan uniquement : aucun rendu, aucune tâche serveur lancée.</p><canvas id="sample" width="420" height="180"></canvas><p><button id="probe">Tester WebGPU sur cet appareil</button></p><p id="result" role="status">Compatibilité non testée.</p><pre id="details"></pre><script>const r='+json+';document.getElementById("details").textContent=JSON.stringify(r,null,2);const ctx=document.getElementById("sample").getContext("2d");ctx.fillStyle=r.plan.color;ctx.fillRect(20,20,380,140);ctx.fillStyle="#fff";ctx.strokeStyle="#000";ctx.lineWidth=3;ctx.font="16px system-ui";ctx.strokeText("Échantillon couleur — pas un rendu 3D",35,95);ctx.fillText("Échantillon couleur — pas un rendu 3D",35,95);document.getElementById("probe").onclick=async()=>{const el=document.getElementById("result");try{const a=await Promise.race([navigator.gpu?.requestAdapter()??Promise.resolve(null),new Promise(resolve=>setTimeout(()=>resolve(null),3000))]);el.textContent=a&&a.limits.maxStorageBuffersPerShaderStage>=8?"Adaptateur détecté. Solveur non qualifié.":"WebGPU indisponible dans cet aperçu.";}catch{el.textContent="WebGPU indisponible dans cet aperçu.";}};</script></html>';
}
