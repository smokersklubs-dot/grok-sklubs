import { randomBytes } from "node:crypto";
export const STATIC_PREVIEW_TTL_MS=60_000,STATIC_PREVIEW_MAX_BYTES=1_000_000;
export type StaticProjectRef={kind:"creation"|"page";projectId:string;version:string};
export type StaticPreviewProject=StaticProjectRef & {title:string};
export type StaticPreviewScope=StaticProjectRef & {ownerId:string;botId:string;generation:number;sessionHash:string;origin:string};
const ID=/^[A-Za-z0-9_-]{1,80}$/;
export const PREVIEW_TICKET=/^[A-Za-z0-9_-]{43}$/;
export function parseStaticProjectRef(input:unknown):StaticProjectRef|null{
 if(!input||typeof input!=="object"||Array.isArray(input))return null;
 const x=input as StaticProjectRef;
 if(Object.keys(x).sort().join(",")!=="kind,projectId,version"||!["creation","page"].includes(x.kind)||
    typeof x.projectId!=="string"||!ID.test(x.projectId)||typeof x.version!=="string"||!ID.test(x.version))return null;
 if(x.kind==="page"&&(!/^[1-9][0-9]*$/.test(x.version)||!Number.isSafeInteger(Number(x.version))))return null;
 return {kind:x.kind,projectId:x.projectId,version:x.version};
}
type Grant={scope:StaticPreviewScope;expiresAt:number};
export function createStaticPreviewGrants(clock:()=>number=Date.now,generate:()=>string=()=>randomBytes(32).toString("base64url")){
 const pending=new Map<string,Grant>();
 const sweep=()=>{const t=clock();for(const [id,g] of pending)if(g.expiresAt<=t)pending.delete(id);};
 return {
  issue(scope:StaticPreviewScope){
   sweep();
   // Only one pending grant per session and bot. Do not evict other accounts' grants.
   for(const [id,g] of pending)if(g.scope.ownerId===scope.ownerId&&g.scope.botId===scope.botId&&g.scope.sessionHash===scope.sessionHash)pending.delete(id);
   if(pending.size>=256||[...pending.values()].filter(g=>g.scope.ownerId===scope.ownerId).length>=4)return null;
   const ticket=generate();if(!PREVIEW_TICKET.test(ticket)||pending.has(ticket))return null;
   const expiresAt=clock()+STATIC_PREVIEW_TTL_MS;pending.set(ticket,{scope:{...scope},expiresAt});return {ticket,expiresAt};
  },
  take(ticket:string,origin:string){
   sweep();if(!PREVIEW_TICKET.test(ticket))return null;
   const g=pending.get(ticket);if(!g)return null;
   pending.delete(ticket); // even a failed scope recheck cannot replay this grant
   return g.scope.origin===origin?g.scope:null;
  },
  revoke(ticket:string,ownerId:string,botId:string,sessionHash:string){
   sweep();const g=pending.get(ticket);
   if(!g||g.scope.ownerId!==ownerId||g.scope.botId!==botId||g.scope.sessionHash!==sessionHash)return false;
   return pending.delete(ticket);
  },
 };
}
/** A passive HTML snapshot: no scripts, forms, remote assets, frames, navigations under script control or session storage. */
export function staticPreviewHeaders(appOrigin:string):Record<string,string>{
 return {"content-type":"text/html; charset=utf-8","cache-control":"private, no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff","x-robots-tag":"noindex, nofollow","x-dns-prefetch-control":"off","permissions-policy":"camera=(), microphone=(), geolocation=(), payment=(), usb=()",
 "content-security-policy":`sandbox; default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors ${appOrigin}`};
}
/** A version record must name exactly one bounded, retained library HTML file, never a path supplied by the caller. */
export function recordedHtml(filesJson:string):{path:string;digest:string}|null{
 let files:unknown;try{files=JSON.parse(filesJson)}catch{return null;}
 if(!Array.isArray(files)||files.length!==1)return null;
 const f=files[0];
 if(!f||f.kind!=="library"||typeof f.path!=="string"||!f.path.toLowerCase().endsWith(".html")||
    f.path.startsWith("/")||f.path.includes("\\")||f.path.includes(":")||f.path.includes("\u0000")||f.path.split("/").some((p:string)=>!p||p.startsWith("."))||
    typeof f.digest!=="string"||!/^([a-f0-9]{64})$/.test(f.digest)||
    !Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>STATIC_PREVIEW_MAX_BYTES)return null;
 return {path:f.path,digest:f.digest};
}
