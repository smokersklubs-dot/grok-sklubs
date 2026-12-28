import {isIP} from "node:net";
import {randomUUID} from "node:crypto";
import type {ApiConnector,ApiEndpoint} from "./shared.js";
import {structuredResult} from "./connector-structured-result.js";
/** Clean-room subset of the official WordPress REST Posts and Application Passwords docs.
 * No Activepieces code/import or Social credential. User creates a distinct read-only binding.
 */
export const WORDPRESS_READ_PRESET="wordpress-read";
export const WORDPRESS_SECRET_PREFIX="WordPress read-only ";
const endpoints:ApiEndpoint[]=[{method:"GET",path:"/posts",description:"List the first 20 published posts (read only)."},{method:"GET",path:"/posts/{id}",description:"Read one published post by numeric ID (read only)."}];
const fixtureAllowed=()=>process.env.NODE_ENV==="test"&&process.env.ALLOW_PRIVATE_FETCH==="1";
// Reject every private/local literal, alternate port, credentials, query, fragments,
// encoded/ambiguous path. guardedFetch rechecks DNS addresses at connect time.
function siteRoot(raw:unknown):URL|null{
 if(typeof raw!=="string"||raw.length>500||/[\\%\x00-\x20\x7f]/.test(raw)||/(?:^|\/)\.{1,2}(?:\/|$)/.test(raw))return null;
 try{const u=new URL(raw);const fixture=fixtureAllowed()&&u.protocol==="http:"&&u.hostname==="127.0.0.1"&&!!u.port;if(u.username||u.password||u.search||u.hash||!/^\/(?:[A-Za-z0-9._~-]+\/)*[A-Za-z0-9._~-]*$/.test(u.pathname))return null;
 if(!fixture&&(u.protocol!=="https:"||u.port||isIP(u.hostname)||!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(u.hostname)||/\.(?:localhost|local|internal|test|invalid|lan|home|onion)$/i.test(u.hostname)||process.env.ALLOW_PRIVATE_FETCH==="1"||process.env.ALLOW_PRIVATE_FETCH==="true"))return null;
 return u;}catch{return null;}
}
export function wordpressPreset(raw:unknown){const u=siteRoot(raw);if(!u||/\/wp-json(?:\/|$)/.test(u.pathname))return null;const root=u.href.replace(/\/$/,"");return {id:WORDPRESS_READ_PRESET,name:"WordPress (read only)",baseUrl:root+"/wp-json/wp/v2",secret:WORDPRESS_SECRET_PREFIX+randomUUID(),header:"Authorization",prefix:"Basic ",endpoints};}
export const isWordpressSecret=(s:unknown)=>typeof s==="string"&&s.startsWith(WORDPRESS_SECRET_PREFIX);
export function wordpressConnectorValid(c:ApiConnector){if(!isWordpressSecret(c.secret)||!c.baseUrl.endsWith("/wp-json/wp/v2"))return false;const root=c.baseUrl.slice(0,-"/wp-json/wp/v2".length),u=siteRoot(root);return !!u&&u.hostname===c.host&&c.endpoints.length===2&&endpoints.every(e=>c.endpoints.some(x=>x.method===e.method&&x.path===e.path&&x.description===e.description));}
/** WP generates 24 alphanumeric characters; whitespace in its display form is removed.
 * Never place username/password in a URL, query, chat turn or raw provider response.
 */
export function wordpressCredential(raw:string|null):string|null{if(!raw||raw.length>300)return null;const colon=raw.indexOf(":"),user=raw.slice(0,colon),password=raw.slice(colon+1).replace(/ /g,"");if(colon<1||user.length>100||/[\x00-\x20\x7f:]/.test(user)||! /^[A-Za-z0-9]{24}$/.test(password))return null;return `${user}:${password}`;}
export function wordpressReadPath(conn:ApiConnector,method:string,a:Record<string,unknown>){if(!wordpressConnectorValid(conn)||method!=="GET"||a.query!==undefined||a.body!==undefined||typeof a.path!=="string"||!/^\/posts(?:\/[1-9]\d{0,14})?$/.test(a.path))return null;const u=new URL(conn.baseUrl+a.path);u.searchParams.set("context","view");u.searchParams.set("_fields","id,status,title,excerpt,content,link,date_gmt");if(a.path==="/posts"){u.searchParams.set("status","publish");u.searchParams.set("per_page","20");}return u;}
const obj=(x:unknown):x is Record<string,any>=>!!x&&typeof x==="object"&&!Array.isArray(x);
/** Only public published post fields. Provider HTML remains inert external data;
 * no password-protected content, raw metadata/plugin fields or URLs to follow. */
export function wordpressReadResult(text:string,type:string,status:number,truncated:boolean,path:string,source:URL,scrub:(s:string)=>string){const failure={content:"WordPress read could not be verified. No result or private details were returned.",isError:true};if(status!==200||truncated||!/^application\/json(?:\s*;|$)/i.test(type)||scrub(text)!==text)return failure;
 try{const data=JSON.parse(text),list=path==="/posts",items=list?data:[data];if(!Array.isArray(items)||items.length>20)return failure;const result=[];for(const p of items){if(!obj(p)||!Number.isSafeInteger(p.id)||p.id<1||p.status!=="publish"||p.excerpt?.protected!==false||p.content?.protected!==false||typeof p.title?.rendered!=="string"||typeof p.excerpt?.rendered!=="string"||typeof p.content?.rendered!=="string"||!list&&String(p.id)!==path.split("/").at(-1))return failure;let link:string|null=null;try{const u=new URL(p.link);if(u.origin===source.origin&&!u.username&&!u.password)link=u.href.slice(0,1000);}catch{}result.push({id:p.id,status:"publish",title:p.title.rendered.slice(0,500),excerpt:p.excerpt.rendered.slice(0,3000),...(list?{}:{content:p.content.rendered.slice(0,12000)}),link,dateGmt:typeof p.date_gmt==="string"?p.date_gmt.slice(0,32):null});}
 const value=list?result:result[0],serialized=JSON.stringify(value);if(scrub(serialized)!==serialized)return failure;const structured=structuredResult("http-json",value);return structured?{content:serialized,isError:false,outside:true,structured}:failure;}catch{return failure;}
}
