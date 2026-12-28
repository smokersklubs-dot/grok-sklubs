import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import type { Context, Hono } from "hono";
import { RateWindow } from "./hardening.js";

// A read-only, bounded public metadata proxy, NOT a connector installer. The
// official MCP Registry is in preview and namespace verification is not a
// security review. See https://modelcontextprotocol.io/registry/registry-aggregators
const REGISTRY = "https://registry.modelcontextprotocol.io/v0.1/servers";
const SOURCE = "official_mcp_registry" as const;
const MAX_BYTES = 2 * 1024 * 1024;
const CACHE_MS = 60_000;
const CURSOR_MS = 10 * 60_000;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const queryOk = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._/-]{3,100}$/.test(v);
const text = (v: unknown, max: number): string | null => typeof v === "string" && v.trim() && v.length <= max && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v) ? v.trim() : null;

// These are display-only hints. No DNS resolution, HTTP call, icon loading or
// header interpolation may be done for publisher-provided addresses here.
function remoteUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1000 || !/^https:\/\//.test(value) || /[\s{}\\]|%7[bd]/i.test(value)) return null;
  try {
    const u = new URL(value), h = u.hostname;
    if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash || u.port || !h.includes(".") ||
        isIP(h.replace(/^\[|\]$/g, "")) || h.endsWith(".") || /(?:^|\.)(?:localhost|local|internal|lan|home|invalid|test)$/i.test(h)) return null;
    return u.href;
  } catch { return null; }
}

type RemoteHint = { type: "streamable-http" | "sse"; url: string; requiresSetup: boolean };
export type McpDiscoveryItem = { name: string; title: string; description: string; version: string; updatedAt: string | null; remotes: RemoteHint[]; verification: "unverified"; connectable: false };
type Page = { results: McpDiscoveryItem[]; next: string | null; skipped: number; fetchedAt: number };

function project(value: unknown, query: string): McpDiscoveryItem | null {
  if (!object(value) || !object(value.server) || !object(value._meta)) return null;
  const s = value.server, m = value._meta["io.modelcontextprotocol.registry/official"];
  // The official API's outer registry metadata (not publisher-supplied server._meta).
  if (!object(m) || m.status !== "active" || m.isLatest !== true || typeof s.name !== "string" || s.name.length > 200 ||
      !/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(s.name) || !s.name.toLowerCase().includes(query.toLowerCase())) return null;
  const description = text(s.description, 100), version = text(s.version, 255);
  if (!description || !version || !/^[A-Za-z0-9._+\-]+$/.test(version) || version.toLowerCase() === "latest" || !Array.isArray(s.remotes)) return null;
  const remotes: RemoteHint[] = [];
  for (const candidate of s.remotes.slice(0, 20)) {
    if (!object(candidate) || (candidate.type !== "streamable-http" && candidate.type !== "sse")) continue;
    if (candidate.variables !== undefined && (!object(candidate.variables) || Object.keys(candidate.variables).length)) continue;
    if (candidate.headers !== undefined && !Array.isArray(candidate.headers)) continue;
    const url = remoteUrl(candidate.url);
    if (!url || remotes.some(r => r.url === url && r.type === candidate.type)) continue;
    remotes.push({ type: candidate.type, url, requiresSetup: Array.isArray(candidate.headers) && candidate.headers.length > 0 });
    if (remotes.length === 4) break;
  }
  if (!remotes.length) return null; // No npm/PyPI/Docker/stdio options in this search.
  const updatedAt = typeof m.updatedAt === "string" && m.updatedAt.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(m.updatedAt) && Number.isFinite(Date.parse(m.updatedAt)) ? m.updatedAt : null;
  return { name: s.name, title: text(s.title,100) ?? s.name, description, version, updatedAt, remotes, verification: "unverified", connectable: false };
}

class DiscoveryError extends Error { constructor(readonly status: 400|429|503, readonly code:string){super(code);} }
const invalid=()=>new DiscoveryError(400,"invalid_query");
const unavailable=()=>new DiscoveryError(503,"registry_unavailable");
const throttled=()=>new DiscoveryError(429,"rate_limited");

export async function readBoundedCatalogJson(response: Response, signal: AbortSignal, endpoint: string, expectedStatus = 200): Promise<unknown> {
  if (response.status !== expectedStatus || response.redirected || (response.url && new URL(response.url).origin + new URL(response.url).pathname !== endpoint) ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "") || Number(response.headers.get("content-length")) > MAX_BYTES || !response.body) {
    void response.body?.cancel().catch(()=>{}); throw unavailable();
  }
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  const cancel = () => { void reader.cancel().catch(()=>{}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    let size = 0;
    for (;;) {
      signal.throwIfAborted();
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > MAX_BYTES) throw unavailable();
      chunks.push(part.value);
    }
    signal.throwIfAborted();
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } finally { signal.removeEventListener("abort",cancel); cancel(); reader.releaseLock(); }
}

async function registryPage(fetcher:typeof fetch, q:string, limit:number, cursor:string|null, signal:AbortSignal, fetchedAt:number):Promise<Page>{
  const url = new URL(REGISTRY);
  url.searchParams.set("search",q);url.searchParams.set("version","latest");url.searchParams.set("limit",String(limit));
  if(cursor!==null)url.searchParams.set("cursor",cursor);
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(8000)]);
  const response=await fetcher(url,{method:"GET",headers:{accept:"application/json","user-agent":"Ollobu"},credentials:"omit",redirect:"error",signal:deadline});
  const data=await readBoundedCatalogJson(response,deadline,REGISTRY);
  if(!object(data)||!Array.isArray(data.servers)||data.servers.length>limit||!object(data.metadata)||data.metadata.count!==data.servers.length)throw unavailable();
  const next=data.metadata.nextCursor;
  if(next!==undefined&&next!==null&&next!==""&&(typeof next!=="string"||next.length>1024||/[\x00-\x1f\x7f]/.test(next)||next===cursor))throw unavailable();
  const results:McpDiscoveryItem[]=[],seen=new Set<string>();
  for(const entry of data.servers){const row=project(entry,q);if(row&&!seen.has(row.name)){seen.add(row.name);results.push(row);}}
  return {results,next:typeof next==="string"&&next?next:null,skipped:data.servers.length-results.length,fetchedAt};
}

// No DB mutation, no credentials. Public cache is bounded and intentionally
// short-lived; per-account cursors cannot expose another account's pagination.
export function createMcpDiscovery({fetcher=globalThis.fetch,clock=Date.now}:{fetcher?:typeof fetch;clock?:()=>number}={}){
 const perOwner=new RateWindow(8,60_000),global=new RateWindow(30,60_000,1);
 const cache=new Map<string,Page>(),cursors=new Map<string,{owner:string;q:string;limit:number;upstream:string;expires:number}>();
 let running=0;
 return async (owner:string,q:string,limit:number,token:string|null,signal:AbortSignal)=>{
  const now=clock();if(!queryOk(q)||!Number.isSafeInteger(limit)||limit<1||limit>20)throw invalid();
  let upstream:string|null=null;
  if(token!==null){const c=cursors.get(token);if(!c||c.expires<=now||c.owner!==owner||c.q!==q||c.limit!==limit)throw invalid();upstream=c.upstream;}
  if(perOwner.over(owner,now))throw throttled();
  const key=JSON.stringify([q,limit,upstream]);let entry=cache.get(key);
  if(!entry||entry.fetchedAt+CACHE_MS<=now){
   if(running>=4||global.over("registry",now))throw throttled();running++;
   try{entry=await registryPage(fetcher,q,limit,upstream,signal,now);cache.delete(key);cache.set(key,entry);while(cache.size>64)cache.delete(cache.keys().next().value!);}catch{throw unavailable();}finally{running--;}
  }
  let nextCursor:string|null=null;
  if(entry.next){nextCursor=randomUUID();cursors.set(nextCursor,{owner,q,limit,upstream:entry.next,expires:now+CURSOR_MS});while(cursors.size>512)cursors.delete(cursors.keys().next().value!);}
  return {source:SOURCE,preview:true,results:entry.results,nextCursor,skipped:entry.skipped,fetchedAt:entry.fetchedAt};
 };
}

// Register below existing account/session/nav gates in routes.ts. Keep this
// separate from /apps and /connectors/catalog: discovery grants no capability.
export function registerMcpDiscovery(api:Hono<any>,discover=createMcpDiscovery(),refusal:(c:Context,msg:string)=>string=(_c,msg)=>msg){
 api.get("/connectors/mcp/discover",async c=>{
  c.header("Cache-Control","private, no-store");
  const owner=c.get("user")?.id;
  if(typeof owner!=="string"||!owner)return c.json({error:refusal(c,"Please sign in.")},401);
  const params=new URL(c.req.url).searchParams;
  const q=params.get("q")?.trim(),rawLimit=params.get("limit"),token=params.get("cursor");
  if([...params.keys()].some(k=>!["q","limit","cursor"].includes(k)||params.getAll(k).length!==1)||!queryOk(q)||
     (rawLimit!==null&&!/^(?:[1-9]|1\d|20)$/.test(rawLimit))||(token!==null&&!/^[a-f0-9-]{36}$/.test(token)))
   return c.json({error:refusal(c,"Invalid query"),code:"invalid_query"},400);
  try{return c.json(await discover(owner,q,rawLimit===null?20:Number(rawLimit),token,c.req.raw.signal));}
  catch(err){const e=err instanceof DiscoveryError?err:unavailable();if(e.status===429)c.header("Retry-After","60");return c.json({error:refusal(c,e.status===400?"Invalid query":e.status===429?"Too many searches. Try again in a minute.":"The search was interrupted."),code:e.code},e.status);}
 });
}
