import { randomUUID } from "node:crypto";
import type { Context,Hono } from "hono";
import { RateWindow } from "./hardening.js";
import { readBoundedCatalogJson } from "./mcpdiscovery.js";

// Catalogue only, not sessions, user connections, tool execution, remote
// workbench or OAuth. Official API: https://docs.composio.dev/reference/api-reference/toolkits/getToolkits
const ENDPOINT="https://backend.composio.dev/api/v3.1/toolkits";
const SOURCE="composio_native_catalog" as const;
const CONNECTION="not_connected_via_catalog" as const;
const CACHE_MS=60_000,CURSOR_MS=10*60_000;
const object=(o:unknown):o is Record<string,unknown>=>!!o&&typeof o==="object"&&!Array.isArray(o);
const boundedText=(v:unknown,n:number):string|null=>typeof v==="string"&&v.trim()&&v.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v)?v.trim():null;
const slugOk=(v:unknown):v is string=>typeof v==="string"&&/^[a-zA-Z0-9._-]{1,100}$/.test(v);
const queryOk=(v:unknown):v is string=>typeof v==="string"&&/^[\p{L}\p{N}._ -]{0,80}$/u.test(v);
const projectKey=(v:unknown):v is string=>typeof v==="string"&&/^ak_[A-Za-z0-9._-]{8,512}$/.test(v);

/** Deliberately separate from COMPOSIO_API_KEY, OAuth and user Connect keys.
 * Owner/operator may set a dedicated scoped project key with Toolkits: Read only
 * and explicitly enable. There is no client/admin API to supply/edit the key. */
export function composioCatalogConfig(env:NodeJS.ProcessEnv=process.env):string|null{
 const key=env.OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY;
 return env.OLLOBU_COMPOSIO_CATALOG_ENABLED==="1"&&projectKey(key)?key:null;
}
const count=(v:unknown):number|null=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=1_000_000?v:null;
const schemes=(v:unknown):string[]|null=>Array.isArray(v)?[...new Set(v.slice(0,20).filter((x):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,32}$/.test(x)))]:null;
export type ComposioCatalogItem={slug:string;name:string;description:string|null;version:string|null;toolsCount:number|null;triggersCount:number|null;authSchemes:string[]|null;managedAuthSchemes:string[]|null;noAuth:boolean|null;categories:{id:string;name:string}[];verification:"unverified";connectable:false;connectionState:typeof CONNECTION};
function project(o:unknown):ComposioCatalogItem|null{
 // API is project-scoped; request native only and fail closed on private,
 // local, custom and deprecated entries even if upstream ignores the filter.
 if(!object(o)||o.type!=="native"||o.access!=="all"||o.is_local_toolkit!==false||o.toolkit_type!=="api"||o.deprecated||!slugOk(o.slug))return null;
 const name=boundedText(o.name,100);if(!name)return null;
 const meta=object(o.meta)?o.meta:{};
 const categories=Array.isArray(meta.categories)?meta.categories.slice(0,12).flatMap(c=>{if(!object(c)||!slugOk(c.id))return [];const name=boundedText(c.name,100);return name?[{id:c.id,name}]:[];}):[];
 // Never return arbitrary URLs, icons, raw auth configs or connected-account
 // records. Counts are provider metadata, not our qualified/available tools.
 return {slug:o.slug,name,description:boundedText(meta.description,1000),version:boundedText(meta.version,100),toolsCount:count(meta.tools_count),triggersCount:count(meta.triggers_count),authSchemes:schemes(o.auth_schemes),managedAuthSchemes:schemes(o.composio_managed_auth_schemes),noAuth:typeof o.no_auth==="boolean"?o.no_auth:null,categories,verification:"unverified",connectable:false,connectionState:CONNECTION};
}
class CatalogError extends Error{constructor(readonly status:400|429|503,readonly code:string){super(code);}}
const invalid=()=>new CatalogError(400,"invalid_query");const unavailable=()=>new CatalogError(503,"catalog_unavailable");const throttled=()=>new CatalogError(429,"rate_limited");
type Page={results:ComposioCatalogItem[];next:string|null;skipped:number;providerTotal:number|null;fetchedAt:number};
type Filter={q:string;category:string;limit:number};
const disabled=()=>({source:SOURCE,enabled:false,connectionState:CONNECTION,results:[],nextCursor:null,skipped:0,providerTotal:null,fetchedAt:null});
async function readPage(fetcher:typeof fetch,key:string,filter:Filter,cursor:string|null,signal:AbortSignal,fetchedAt:number):Promise<Page>{
 const url=new URL(ENDPOINT);url.searchParams.set("type","native");url.searchParams.set("include_deprecated","false");url.searchParams.set("sort_by","alphabetically");url.searchParams.set("limit",String(filter.limit));
 if(filter.q)url.searchParams.set("search",filter.q);if(filter.category)url.searchParams.set("category",filter.category);if(cursor!==null)url.searchParams.set("cursor",cursor);
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(8000)]);
 const response=await fetcher(url,{method:"GET",headers:{accept:"application/json","user-agent":"Ollobu","x-api-key":key},credentials:"omit",redirect:"error",signal:deadline});
 const data=await readBoundedCatalogJson(response,deadline,ENDPOINT);
 if(!object(data)||!Array.isArray(data.items)||data.items.length>filter.limit)throw unavailable();
 const n=data.next_cursor;if(n!==undefined&&n!==null&&n!==""&&(typeof n!=="string"||n.length>1024||/[\x00-\x1f\x7f]/.test(n)||n===cursor||n.includes(key)))throw unavailable();
 const results:ComposioCatalogItem[]=[],seen=new Set<string>();for(const i of data.items){const x=project(i);if(x&&!JSON.stringify(x).includes(key)&&!seen.has(x.slug)){seen.add(x.slug);results.push(x);}}
 return {results,next:typeof n==="string"&&n?n:null,skipped:data.items.length-results.length,providerTotal:count(data.total_items),fetchedAt};
}

export function createComposioCatalog({fetcher=globalThis.fetch,config=composioCatalogConfig,clock=Date.now}:{fetcher?:typeof fetch;config?:()=>string|null;clock?:()=>number}={}){
 const limits=new RateWindow(8,60_000),global=new RateWindow(30,60_000,1);
 const cache=new Map<string,Page>(),cursors=new Map<string,{owner:string;filterKey:string;upstream:string;expires:number}>();
 let activeKey:string|null=null,running=0,epoch=0;
 function current():string|null{const k=config();const key=projectKey(k)?k:null;if(key!==activeKey){activeKey=key;epoch++;cache.clear();cursors.clear();}return key;}
 return async(owner:string,filter:Filter,token:string|null,signal:AbortSignal)=>{
  const key=current(),generation=epoch;if(!key)return disabled();
  if(!queryOk(filter.q)||filter.category!==""&&!slugOk(filter.category)||!Number.isSafeInteger(filter.limit)||filter.limit<1||filter.limit>20)throw invalid();
  const now=clock(),filterKey=JSON.stringify(filter);let upstream:string|null=null;
  if(token!==null){const c=cursors.get(token);if(!c||c.owner!==owner||c.expires<=now||c.filterKey!==filterKey)throw invalid();upstream=c.upstream;}
  if(limits.over(owner,now))throw throttled();
  const cacheKey=JSON.stringify([filterKey,upstream]);let entry=cache.get(cacheKey);
  if(!entry||entry.fetchedAt+CACHE_MS<=now){
   if(running>=4||global.over("composio",now))throw throttled();running++;
   try{entry=await readPage(fetcher,key,filter,upstream,signal,now);}catch{throw unavailable();}finally{running--;}
   // Config may be revoked/rotated while network is in flight. Do not retain
   // or return metadata from the old project/key or re-use its cursor.
   if(current()!==key||epoch!==generation)throw unavailable();
   cache.delete(cacheKey);cache.set(cacheKey,entry);while(cache.size>64)cache.delete(cache.keys().next().value!);
  }
  let nextCursor:string|null=null;if(entry.next){nextCursor=randomUUID();cursors.set(nextCursor,{owner,filterKey,upstream:entry.next,expires:now+CURSOR_MS});while(cursors.size>512)cursors.delete(cursors.keys().next().value!);}
  return {source:SOURCE,enabled:true,connectionState:CONNECTION,results:entry.results,nextCursor,skipped:entry.skipped,providerTotal:entry.providerTotal,fetchedAt:entry.fetchedAt};
 };
}

export function registerComposioCatalog(api:Hono<any>,discover=createComposioCatalog(),refusal:(c:Context,msg:string)=>string=(_c,msg)=>msg){
 api.get("/connectors/composio/catalog",async c=>{
  c.header("Cache-Control","private, no-store");const owner=c.get("user")?.id;if(typeof owner!=="string"||!owner)return c.json({error:refusal(c,"Please sign in.")},401);
  const params=new URL(c.req.url).searchParams,q=(params.get("q")??"").trim(),category=(params.get("category")??"").trim(),limit=params.get("limit"),token=params.get("cursor");
  if([...params.keys()].some(k=>!["q","category","limit","cursor"].includes(k)||params.getAll(k).length!==1)||!queryOk(q)||category&&!slugOk(category)||limit!==null&&!/^(?:[1-9]|1\d|20)$/.test(limit)||token!==null&&!/^[a-f0-9-]{36}$/.test(token))return c.json({error:refusal(c,"Invalid query"),code:"invalid_query"},400);
  try{return c.json(await discover(owner,{q,category,limit:limit===null?20:Number(limit)},token,c.req.raw.signal));}
  catch(err){const e=err instanceof CatalogError?err:unavailable();if(e.status===429)c.header("Retry-After","60");return c.json({error:refusal(c,e.status===400?"Invalid query":e.status===429?"Too many searches. Try again in a minute.":"The search was interrupted."),code:e.code},e.status);}
 });
}
