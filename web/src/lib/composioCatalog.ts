// The toolkit catalogue does not establish a connection, authorize a tool, or run anything.
export type Toolkit={slug:string;name:string;description:string|null;version:string|null;toolsCount:number|null;triggersCount:number|null;authSchemes:string[]|null;managedAuthSchemes:string[]|null;noAuth:boolean|null;categories:{id:string;name:string}[];verification:"unverified";connectable:false;connectionState:"not_connected_via_catalog"};
export type ToolkitPage={source:"composio_native_catalog";enabled:boolean;connectionState:"not_connected_via_catalog";results:Toolkit[];nextCursor:string|null;skipped:number;providerTotal:number|null;fetchedAt:number|null};
const obj=(o:unknown):o is Record<string,unknown>=>!!o&&typeof o==="object"&&!Array.isArray(o);
const text=(x:unknown,n:number):x is string=>typeof x==="string"&&!!x.trim()&&x.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const slug=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9._-]{1,100}$/.test(x);
const count=(v:unknown)=>v===null||typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=1_000_000;
const schemes=(v:unknown)=>v===null||Array.isArray(v)&&v.length<=20&&v.every(s=>typeof s==="string"&&/^[A-Za-z0-9_-]{1,32}$/.test(s));
export const validToolkitQuery=(q:string)=>/^[\p{L}\p{N}._ -]{0,80}$/u.test(q.trim());
export function toolkitPath(q:string,category:string,cursor?:string){const p=new URLSearchParams({q:q.trim(),limit:"12"});if(category)p.set("category",category);if(cursor)p.set("cursor",cursor);return `/connectors/composio/catalog?${p}`;}
function validToolkit(x:unknown):x is Toolkit{
 return obj(x)&&slug(x.slug)&&text(x.name,100)&&(x.description===null||text(x.description,1000))&&(x.version===null||text(x.version,100))&&count(x.toolsCount)&&count(x.triggersCount)&&schemes(x.authSchemes)&&schemes(x.managedAuthSchemes)&&(x.noAuth===null||typeof x.noAuth==="boolean")&&Array.isArray(x.categories)&&x.categories.length<=12&&x.categories.every(c=>obj(c)&&slug(c.id)&&text(c.name,100))&&x.verification==="unverified"&&x.connectable===false&&x.connectionState==="not_connected_via_catalog";
}
export function parseToolkitPage(x:unknown):ToolkitPage|null{
 if(!obj(x)||x.source!=="composio_native_catalog"||typeof x.enabled!=="boolean"||x.connectionState!=="not_connected_via_catalog"||!Array.isArray(x.results)||x.results.length>12||!x.results.every(validToolkit)||new Set(x.results.map(r=>r.slug)).size!==x.results.length||!(x.nextCursor===null||typeof x.nextCursor==="string"&&/^[a-f0-9-]{36}$/.test(x.nextCursor))||typeof x.skipped!=="number"||!Number.isInteger(x.skipped)||x.skipped<0||x.skipped+x.results.length>12||!count(x.providerTotal))return null;
 if(!x.enabled&&(x.results.length||x.nextCursor!==null||x.skipped!==0||x.providerTotal!==null||x.fetchedAt!==null))return null;
 if(x.enabled&&(typeof x.fetchedAt!=="number"||!Number.isFinite(x.fetchedAt)||x.fetchedAt<0))return null;
 return x as unknown as ToolkitPage;
}
