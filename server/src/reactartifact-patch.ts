import {parseReactProject,reactSourcePath,ReactArtifactError,type ReactProject} from "./reactartifact-compiler.js";
function invalid():never{throw new ReactArtifactError("Invalid source patch");}
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return invalid();return o;}
export function patchReactProject(raw:ReactProject,operations:unknown){
 const original=parseReactProject(raw);if(!Array.isArray(operations)||!operations.length||operations.length>20)return invalid();
 const files=new Map(original.files.map(f=>[f.path,f.content]));let entry=original.entry,bytes=0;const touched=new Set<string>();
 for(const operation of operations){
  const kind=(operation as {kind?:unknown}|null)?.kind;
  const o=exact(operation,kind==="add"||kind==="replace"?["kind","path","content"]:["kind","path"]);
  const path=reactSourcePath(o.path);if(!path)return invalid();
  if(kind==="entry"){if(!/\.[jt]sx?$/.test(path))return invalid();entry=path;continue;}
  if(touched.has(path))return invalid();touched.add(path);
  if(kind==="remove"){if(!files.has(path))return invalid();files.delete(path);}
  else if(kind==="add"||kind==="replace"){
   if(typeof o.content!=="string"||(kind==="add"?files.has(path):!files.has(path)))return invalid();
   const n=Buffer.byteLength(o.content);bytes+=n;if(n>100000||bytes>500000)throw new ReactArtifactError("Patch source byte limit exceeded.",413);
   files.set(path,o.content);
  }else return invalid();
 }
 const project=parseReactProject({...original,entry,files:[...files].map(([path,content])=>({path,content}))});
 const before=new Map(original.files.map(f=>[f.path,f.content])),after=new Map(project.files.map(f=>[f.path,f.content]));
 const changes=[...new Set([...before.keys(),...after.keys()])].sort().flatMap<{path:string;status:"added"|"removed"|"modified"}>(path=>!before.has(path)?[{path,status:"added"}]:!after.has(path)?[{path,status:"removed"}]:before.get(path)!==after.get(path)?[{path,status:"modified"}]:[]);
 return {project,changes,entryChanged:entry!==original.entry};
}
