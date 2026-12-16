import type {ReactArtifactProject} from "./reactArtifact.ts";
const extensions=/\.(tsx|ts|jsx|js|css|json)$/;
export function sourcePath(value:unknown):value is string{
 if(typeof value!=="string"||value.length>120||!extensions.test(value))return false;
 const parts=value.split("/");return parts.length<=4&&parts.every(p=>/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$/.test(p)&&!p.includes(".."));
}
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw new Error("Invalid project object");const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error("Invalid project fields");return o;}
export function validatePortableProject(raw:unknown):ReactArtifactProject{
 const p=exact(raw,["format","version","entry","files"]);if(p.format!=="sklubot-react-project"||p.version!==1||!sourcePath(p.entry)||!/\.[jt]sx?$/.test(p.entry)||!Array.isArray(p.files)||!p.files.length||p.files.length>20)throw new Error("Invalid project format, entry or file count");
 let bytes=0;const encoder=new TextEncoder(),seen=new Set<string>();
 const files=Array.from(p.files,v=>{const f=exact(v,["path","content"]);if(!sourcePath(f.path)||typeof f.content!=="string"||seen.has(f.path))throw new Error("Invalid or duplicate file");seen.add(f.path);const n=encoder.encode(f.content).byteLength;bytes+=n;if(n>100000||bytes>500000)throw new Error("Source byte limit exceeded");return {path:f.path,content:f.content};});
 if(!seen.has(p.entry))throw new Error("Entry file missing");
 return {format:"sklubot-react-project",version:1,entry:p.entry,files};
}
export function importPortableProject(json:string){if(typeof json!=="string"||json.length>3100000)throw new Error("Import limit");return validatePortableProject(JSON.parse(json));}
export type FileOperation={kind:"add";path:string;content:string}|{kind:"remove";path:string}|{kind:"entry";path:string};
export function changeProjectFiles(p:ReactArtifactProject,operation:FileOperation){
 const original=validatePortableProject(p);
 if(operation.kind==="add"){if(original.files.some(f=>f.path===operation.path))throw new Error("File already exists");return validatePortableProject({...original,files:[...original.files,{path:operation.path,content:operation.content}]});}
 if(operation.kind==="remove"){if(operation.path===original.entry)throw new Error("Choose another entry before removal");if(!original.files.some(f=>f.path===operation.path))throw new Error("Unknown file");return validatePortableProject({...original,files:original.files.filter(f=>f.path!==operation.path)});}
 if(operation.kind==="entry")return validatePortableProject({...original,entry:operation.path});
 throw new Error("Unknown operation");
}
export function projectChanges(original:ReactArtifactProject,next:ReactArtifactProject){
 const a=new Map(original.files.map(f=>[f.path,f.content])),b=new Map(next.files.map(f=>[f.path,f.content]));
 const paths=[...new Set([...a.keys(),...b.keys()])].sort();
 return {entryChanged:original.entry!==next.entry,files:paths.flatMap<{path:string;status:"added"|"removed"|"modified"}>(path=>!a.has(path)?[{path,status:"added" as const}]:!b.has(path)?[{path,status:"removed" as const}]:a.get(path)!==b.get(path)?[{path,status:"modified" as const}]:[])};
}
export function sourceUsage(p:ReactArtifactProject){const encoder=new TextEncoder();return {files:p.files.length,bytes:p.files.reduce((n,f)=>n+encoder.encode(f.content).byteLength,0)};}
