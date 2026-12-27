import type { Context,Hono } from "hono";
import { getCookie } from "hono/cookie";
import { SESSION_COOKIE } from "./auth.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { bots,pages,sha256,users,now,type BotRecord,type UserRecord } from "./store.js";
import { operatorHeld } from "./hosted.js";
import { pageBlocked } from "./pagemoderation.js";
import { pageVersions } from "./pagefiles.js";
import { textAtDigest } from "./botfileops.js";
import { pagesOrigin,onPagesHost } from "./pagesorigin.js";
import { createStaticPreviewGrants,recordedHtml,parseStaticProjectRef,staticPreviewHeaders,STATIC_PREVIEW_MAX_BYTES,type StaticProjectRef,type StaticPreviewProject,type StaticPreviewScope } from "./developer-static-preview-core.js";

const grants=createStaticPreviewGrants();
interface SavedCreation { id:string;title:string;bot_id:string;current_version_id:string }
interface SavedVersion { id:string;files:string;creation_id:string }
const version=(projectId:string,revision:string)=>q.get<SavedVersion>("SELECT id,files,creation_id FROM creation_versions WHERE creation_id=? AND id=?",projectId,revision);
function currentBot(scope:Pick<StaticPreviewScope,"ownerId"|"botId"|"generation">){
 const b=bots.byId(scope.botId);return b&&b.kind==="agent"&&b.userId===scope.ownerId&&b.generation===scope.generation&&!operatorHeld(scope.ownerId)?b:null;
}
function sessionHash(c:Context,owner:string):string|null{
 const token=getCookie(c,SESSION_COOKIE);if(!token)return null;
 const hash=sha256(token);return sessionCurrent(hash,owner)?hash:null;
}
function sessionCurrent(hash:string,owner:string){
 const row=q.get<{user_id:string;expires_at:number}>("SELECT user_id,expires_at FROM sessions WHERE token_hash=?",hash);
 return !!row&&row.user_id===owner&&row.expires_at>=now()&&!!users.byId(owner);
}
function listProjects(bot:BotRecord):StaticPreviewProject[]{
 if(!currentBot({ownerId:bot.userId,botId:bot.id,generation:bot.generation}))return [];
 const result:StaticPreviewProject[]=[];
 for(const c of q.all<SavedCreation>("SELECT id,title,bot_id,current_version_id FROM creations WHERE bot_id=? AND current_version_id IS NOT NULL ORDER BY updated_at DESC LIMIT 50",bot.id)){
  const v=version(c.id,c.current_version_id);if(v&&recordedHtml(v.files))result.push({kind:"creation",projectId:c.id,version:v.id,title:c.title});
 }
 for(const p of pages.list(bot.userId,config.publicUrl).filter(p=>p.botId===bot.id&&p.visibility==="private"&&p.path.toLowerCase().endsWith(".html")).slice(0,50)){
  if(pageBlocked(bot.id,p.path))continue;
  const v=pageVersions.list(bot.id,p.path)[0];if(v?.current&&v.files===0&&v.bytes>0&&v.bytes<=STATIC_PREVIEW_MAX_BYTES)result.push({kind:"page",projectId:p.token,version:String(v.id),title:p.title});
 }
 return result.slice(0,50);
}
/** Only the exact current saved version of one owned project. Never fetch a URL or arbitrary file, nor create a page. */
function resolveHtml(scope:StaticPreviewScope):string|null{
 if(!currentBot(scope)||!sessionCurrent(scope.sessionHash,scope.ownerId))return null;
 try{
  let html:string|null=null;
  if(scope.kind==="creation"){
   const c=q.get<SavedCreation>("SELECT id,title,bot_id,current_version_id FROM creations WHERE id=? AND bot_id=?",scope.projectId,scope.botId);
   if(!c||c.current_version_id!==scope.version)return null;
   const v=version(c.id,scope.version),f=v&&recordedHtml(v.files);if(!f)return null;
   const text=textAtDigest(scope.botId,f.path,f.digest);if(!text.exact||text.text===null)return null;html=text.text;
  }else{
   const p=pages.byToken(scope.projectId,config.publicUrl);
   if(!p||p.botId!==scope.botId||p.userId!==scope.ownerId||p.visibility!=="private"||!p.path.toLowerCase().endsWith(".html")||pageBlocked(scope.botId,p.path))return null;
   const v=pageVersions.list(scope.botId,p.path)[0];if(!v?.current||String(v.id)!==scope.version||v.files!==0)return null;
   const snapshot=pageVersions.get(scope.botId,p.path,v.id);if(!snapshot||snapshot.files.length!==0)return null;html=snapshot.html;
  }
  return typeof html==="string"&&Buffer.byteLength(html)>0&&Buffer.byteLength(html)<=STATIC_PREVIEW_MAX_BYTES?html:null;
 }catch{return null;}
}
type Own=(c:Context)=>{bot:BotRecord;user:UserRecord}|null;
const deny=(c:Context,status:404|409|429=404)=>c.json({error:status===409?"Preview origin is not configured.":status===429?"Too many pending previews.":"Preview is unavailable."},status,{"cache-control":"no-store"});
export function registerDeveloperStaticPreviewApi(api:Hono<any>,own:Own){
 api.get("/bots/:id/developer/previews",(c)=>{
  const o=own(c);if(!o||!sessionHash(c,o.user.id))return deny(c);
  if(!pagesOrigin())return deny(c,409);
  return c.json({projects:listProjects(o.bot)},200,{"cache-control":"private, no-store"});
 });
 api.post("/bots/:id/developer/previews",async c=>{
  const o=own(c);if(!o)return deny(c);const hash=sessionHash(c,o.user.id);if(!hash)return deny(c);
  const origin=pagesOrigin();if(!origin)return deny(c,409);
  const ref=parseStaticProjectRef(await c.req.json().catch(()=>null));if(!ref)return deny(c);
  const scope:StaticPreviewScope={...ref,ownerId:o.user.id,botId:o.bot.id,generation:o.bot.generation,sessionHash:hash,origin};
  if(resolveHtml(scope)===null)return deny(c);
  const g=grants.issue(scope);if(!g)return deny(c,429);
  return c.json({...g,url:origin+"/p/dev-preview",mode:"static-snapshot"},200,{"cache-control":"private, no-store"});
 });
 api.post("/bots/:id/developer/previews/revoke",async c=>{
  const o=own(c);if(!o)return deny(c);const hash=sessionHash(c,o.user.id);if(!hash)return deny(c);
  const body=await c.req.json().catch(()=>null);if(!body||Object.keys(body).join(",")!=="ticket"||typeof body.ticket!=="string")return deny(c);
  return c.json({revoked:grants.revoke(body.ticket,o.user.id,o.bot.id,hash)},200,{"cache-control":"private, no-store"});
 });
}
/** On the isolated pages hostname only. No app cookie, no redirect, no runtime proxy or file route. */
export function registerDeveloperStaticPreviewSite(site:Hono<any>){
 const gone=(c:Context)=>c.text("Preview is unavailable.",404,{"cache-control":"no-store","referrer-policy":"no-referrer","content-security-policy":"sandbox; default-src 'none'; frame-ancestors 'none'"});
 site.get("/p/dev-preview",gone);
 site.post("/p/dev-preview",async c=>{
  const origin=pagesOrigin();
  const appOrigin=new URL(config.publicUrl).origin;
  if(!origin||!onPagesHost(c)||c.req.header("origin")!==appOrigin||c.req.method!=="POST")return gone(c);
  const dest=c.req.header("sec-fetch-dest");if(dest&&dest!=="iframe")return gone(c);
  if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(c.req.header("content-type")||""))return gone(c);
  const declared=Number(c.req.header("content-length")||0);if(declared>256)return gone(c);
  const reader=c.req.raw.body?.getReader();if(!reader)return gone(c);
  let raw="",bytes=0;try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>256){await reader.cancel();return gone(c);}raw+=new TextDecoder().decode(part.value);}}catch{return gone(c);}finally{reader.releaseLock();}
  const args=new URLSearchParams(raw);if([...args.keys()].join(",")!=="ticket")return gone(c);
  const scope=grants.take(args.get("ticket")||"",origin);if(!scope)return gone(c);
  const html=resolveHtml(scope);if(html===null)return gone(c);
  return c.body(html,200,staticPreviewHeaders(appOrigin));
 });
}
