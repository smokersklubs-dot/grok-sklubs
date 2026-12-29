// Registry entries are metadata, never capabilities, URLs to follow, or install commands.
export type RemoteHint={type:"streamable-http"|"sse";url:string;requiresSetup:boolean};
export type DiscoveryItem={name:string;title:string;description:string;version:string;updatedAt:string|null;remotes:RemoteHint[];verification:"unverified";connectable:false};
export type DiscoveryPage={source:"official_mcp_registry";preview:true;results:DiscoveryItem[];nextCursor:string|null;skipped:number;fetchedAt:number};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const text=(x:unknown,n:number):x is string=>typeof x==="string"&&!!x.trim()&&x.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
export const validDiscoveryQuery=(q:string)=>/^[A-Za-z0-9._/-]{3,100}$/.test(q.trim());
export function discoveryPath(q:string,cursor?:string){const p=new URLSearchParams({q:q.trim(),limit:"12"});if(cursor)p.set("cursor",cursor);return `/connectors/mcp/discover?${p}`;}
function validRemote(x:unknown):x is RemoteHint{
 if(!obj(x)||!text(x.url,1000)||typeof x.requiresSetup!=="boolean"||!(x.type==="streamable-http"||x.type==="sse"))return false;
 try{const u=new URL(x.url);return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&!u.port&&!/[\s{}\\]|%7[bd]/i.test(x.url);}catch{return false;}
}
function validItem(x:unknown):x is DiscoveryItem{
 return obj(x)&&text(x.name,200)&&/^[A-Za-z0-9.-]+\/[A-Za-z0-9._-]+$/.test(x.name)&&text(x.title,100)&&text(x.description,100)&&text(x.version,255)&&/^[A-Za-z0-9._+\-]+$/.test(x.version)&&x.version.toLowerCase()!=="latest"&&(x.updatedAt===null||text(x.updatedAt,40)&&Number.isFinite(Date.parse(x.updatedAt)))&&Array.isArray(x.remotes)&&x.remotes.length>0&&x.remotes.length<=4&&x.remotes.every(validRemote)&&x.verification==="unverified"&&x.connectable===false;
}
export function parseDiscoveryPage(x:unknown):DiscoveryPage|null{
 if(!obj(x)||x.source!=="official_mcp_registry"||x.preview!==true||!Array.isArray(x.results)||x.results.length>12||!x.results.every(validItem)||new Set(x.results.map(r=>r.name)).size!==x.results.length||!(x.nextCursor===null||typeof x.nextCursor==="string"&&/^[a-f0-9-]{36}$/.test(x.nextCursor))||typeof x.skipped!=="number"||!Number.isInteger(x.skipped)||x.skipped<0||x.skipped+x.results.length>12||typeof x.fetchedAt!=="number"||!Number.isFinite(x.fetchedAt)||x.fetchedAt<0)return null;
 return x as unknown as DiscoveryPage;
}
