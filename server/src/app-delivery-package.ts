import { createHash } from "node:crypto";
import { writeZipAsync, type ZipFile } from "./zipwrite.js";
import { textAtDigest, LIMITS } from "./botfileops.js";
import type { VersionFile } from "./missiontypes.js";

/** A source handoff, not a build receipt or an installable native application. */
export const APP_SOURCE_LIMITS={files:80,bytes:8*1024*1024,pathBytes:400};
const MANIFEST="ollobu-delivery.json";
const KEPT=new Set([".gitignore",".gitattributes",".editorconfig",".nvmrc",".prettierrc"]);
const digest=(bytes:Buffer|string)=>createHash("sha256").update(bytes).digest("hex");
export class AppDeliveryError extends Error{constructor(readonly status:400|409|413|429,readonly code:string){super(code);}}
function portable(p:unknown):p is string {
 if(typeof p!=="string"||!p||Buffer.byteLength(p)>APP_SOURCE_LIMITS.pathBytes||p!==p.normalize("NFC")||/[\\:\x00-\x1f\x7f<>"|?*]/.test(p))return false;
 const parts=p.split("/");
 return parts.every((s,i)=>s&&s!=="."&&s!==".."&&!/[ .]$/.test(s)&&!(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))&&
  (!s.startsWith(".")||(i===parts.length-1&&KEPT.has(s)))&&!/^(node_modules|__pycache__|\.git)$/i.test(s)&&
  !/^(?:credentials|service[-_]?account|private[-_]?key|secrets?)(?:\.|$)|\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(s));
}
const bad=()=>new AppDeliveryError(400,"unsupported_sources");
const unavailable=()=>new AppDeliveryError(409,"source_unavailable");
export async function makeAppSourcePackage(botId:string,version:{id:string;n:number;files:VersionFile[]}):Promise<Buffer>{
 if(!Array.isArray(version.files)||!version.files.length)throw bad();
 if(version.files.length>APP_SOURCE_LIMITS.files)throw new AppDeliveryError(413,"package_too_large");
 const names=new Set<string>([MANIFEST]);
 for(const f of version.files){
  if(!f||f.kind!=="library"||!portable(f.path))throw bad();
  const key=f.path.toLowerCase();
  // Cross-platform archive paths cannot collide as a file, case variant or parent directory.
  if([...names].some(n=>n===key||n.startsWith(key+"/")||key.startsWith(n+"/")))throw bad();
  names.add(key);
  if(typeof f.digest!=="string"||!(/^[a-f0-9]{64}$/.test(f.digest)))throw unavailable();
 }
 const fixed=new Date(1980,0,1), packed:ZipFile[]=[], files:{path:string;bytes:number;sha256:string}[]=[];
 let total=0;
 for(const f of [...version.files].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)){
  let value:ReturnType<typeof textAtDigest>;
  try{value=textAtDigest(botId,f.path,f.digest);}catch{throw unavailable();}
  if(!value.exact||value.path!==f.path||value.text===null)throw unavailable();
  const bytes=Buffer.from(value.text,"utf8"),hash=digest(bytes);
  // Text conversion must preserve the recorded bytes exactly (including BOM, if any). Never silently substitute.
  if(hash!==f.digest)throw unavailable();
  if(bytes.length>LIMITS.textBytes||(total+=bytes.length)>APP_SOURCE_LIMITS.bytes)throw new AppDeliveryError(413,"package_too_large");
  files.push({path:f.path,bytes:bytes.length,sha256:hash});packed.push({name:f.path,data:bytes,mtime:fixed});
 }
 const manifest={format:"ollobu-app-source-package-1",kind:"source-only",versionId:version.id,version:version.n,
  qualification:{build:"not-run",tests:"not-run",signing:"not-run",publication:"not-run"},files};
 packed.push({name:MANIFEST,data:JSON.stringify(manifest,null,2)+"\n",mtime:fixed});
 return writeZipAsync(packed);
}
