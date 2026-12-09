import {createHash} from "node:crypto";
import {parseDesignDocument,exact,id,short,reachableScreens,type DesignDocument,type Layer} from "./creative-design-document.js";
import {auditDesignSystem} from "./creative-design-system.js";
export const designDigest=(raw:unknown)=>createHash("sha256").update(JSON.stringify(parseDesignDocument(raw))).digest("hex");
export function patchDesignDocument(raw:unknown,expectedRevision:unknown,expectedDigest:unknown,operations:unknown){
 const d=parseDesignDocument(raw);
 if(d.revision!==expectedRevision||designDigest(d)!==expectedDigest)throw Error("Design version changed");
 if(!Array.isArray(operations)||operations.length<1||operations.length>20)throw Error("Invalid edit batch");
 const changes:string[]=[];
 for(const rawOp of operations){
  const op=exact(rawOp,["kind","screen","layer","value"]);
  const s=d.screens.find(s=>s.id===id(op.screen)),l=s?.layers.find(l=>l.id===id(op.layer));
  if(!s||!l||l.locked)throw Error("Layer unavailable or locked");
  switch(op.kind){
   case "text":l.text=short(op.value,160);break;
   case "detail":l.detail=short(op.value,500,true);break;
   case "variant":l.variant=op.value as Layer["variant"];break;
   case "visibility":if(typeof op.value!=="boolean")throw Error("Invalid visibility");l.visible=op.value;break;
   case "span":l.span=op.value as Layer["span"];break;
   case "target":l.target=op.value as Layer["target"];break;
   case "reorder":{
    if(typeof op.value!=="number"||!Number.isInteger(op.value)||op.value<0||op.value>=s.layers.length)throw Error("Invalid layer order");
    const i=s.layers.indexOf(l),j=op.value;
    if(s.layers.slice(Math.min(i,j),Math.max(i,j)+1).some(x=>x.locked))throw Error("Cannot cross locked layer");
    s.layers.splice(i,1);s.layers.splice(j,0,l);break;
   }
   default:throw Error("Unsupported edit");
  }
  changes.push(s.id+"/"+l.id+": "+op.kind);
 }
 d.revision++;
 return {document:parseDesignDocument(d),changes,appliedToSavedArtifact:false};
}
export function auditDesignDocument(raw:unknown,importedIds:readonly string[]=[]){
 const d=parseDesignDocument(raw),tokens=auditDesignSystem(d.system),reachability=reachableScreens(d);
 const issues:{code:string;screen:string|null;layer:string|null;detail:string}[]=[];
 for(const s of d.screens){
  if(!reachability.find(r=>r.id===s.id)?.reachable)issues.push({code:"unreachable",screen:s.id,layer:null,detail:"No visible button path from the start screen"});
  if(!s.layers.some(l=>l.visible))issues.push({code:"empty-screen",screen:s.id,layer:null,detail:"No visible layers"});
  for(const l of s.layers.filter(l=>l.visible)){
   const c=d.components.find(c=>c.id===l.component)!;
   if(c.kind==="button"&&!l.target)issues.push({code:"local-action-only",screen:s.id,layer:l.id,detail:"No navigation target; only local prototype acknowledgement"});
   if(c.kind==="image-slot"&&!importedIds.includes(l.detail))issues.push({code:"asset-placeholder",screen:s.id,layer:l.id,detail:"Reference slot has no imported preview"});
   if((c.kind==="field"||c.kind==="button")&&l.span[0]<6)issues.push({code:"mobile-width",screen:s.id,layer:l.id,detail:"Review touch width on narrow screens"});
  }
 }
 const proposed:{kind:"span";screen:string;layer:string;value:Layer["span"]}[]=[];
 for(const x of issues.filter(x=>x.code==="mobile-width")){
  const l=d.screens.find(s=>s.id===x.screen)!.layers.find(l=>l.id===x.layer)!;
  if(!l.locked)proposed.push({kind:"span",screen:x.screen!,layer:x.layer!,value:[12,l.span[1],l.span[2]]});
 }
 return {digest:designDigest(d),revision:d.revision,issues,contrastFailures:tokens.checks.filter(c=>!c.pass),reachability,proposed:proposed.slice(0,20),browserVerified:false,accessibilityCertified:false,artisticQualityVerified:false};
}
export function compareDesignDocuments(before:unknown,after:unknown){
 const a=parseDesignDocument(before),b=parseDesignDocument(after),changes:string[]=[];
 const A=new Map(a.screens.flatMap(s=>s.layers.map((l,i)=>[s.id+"/"+l.id,{...l,index:i}] as const))),B=new Map(b.screens.flatMap(s=>s.layers.map((l,i)=>[s.id+"/"+l.id,{...l,index:i}] as const)));
 for(const [k,v] of A){const w=B.get(k);if(!w)changes.push(k+": removed");else if(JSON.stringify(v)!==JSON.stringify(w))changes.push(k+": changed");}
 for(const k of B.keys())if(!A.has(k))changes.push(k+": added");
 const lockedChanges=[...A].filter(([k,v])=>v.locked&&JSON.stringify(v)!==JSON.stringify(B.get(k))).map(([k])=>k);
 return {beforeDigest:designDigest(a),afterDigest:designDigest(b),changes,lockedChanges,tokensChanged:JSON.stringify(a.system)!==JSON.stringify(b.system),componentsChanged:JSON.stringify(a.components)!==JSON.stringify(b.components),briefChanged:JSON.stringify(a.brief)!==JSON.stringify(b.brief),screenStructureChanged:JSON.stringify(a.screens.map(({id,title,description})=>({id,title,description})))!==JSON.stringify(b.screens.map(({id,title,description})=>({id,title,description}))),startChanged:a.start!==b.start,visualComparison:false};
}
