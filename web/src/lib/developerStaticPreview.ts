import { isSeparatePagesOrigin } from "./pagesOrigin.ts";
export interface StaticPreviewProject {kind:"creation"|"page";projectId:string;version:string;title:string}
export interface StaticPreviewGrant {mode:"static-snapshot";ticket:string;expiresAt:number;url:string}
const ID=/^[A-Za-z0-9_-]{1,80}$/;
export function listedStaticProjects(data:unknown):StaticPreviewProject[]{
 const list=(data as {projects?:unknown}|null)?.projects;if(!Array.isArray(list))return [];
 return list.filter((p):p is StaticPreviewProject=>!!p&&typeof p==="object"&&["creation","page"].includes(p.kind)&&
 typeof p.projectId==="string"&&ID.test(p.projectId)&&typeof p.version==="string"&&ID.test(p.version)&&typeof p.title==="string").slice(0,50);
}
/** Only the server-configured separate pages origin, a fixed POST path and non-expired grant. */
export function verifiedStaticPreviewGrant(data:unknown,ownOrigin:string,at:number=Date.now()):StaticPreviewGrant|null{
 const d=data as StaticPreviewGrant|null;
 if(!d||d.mode!=="static-snapshot"||typeof d.ticket!=="string"||!(/^[A-Za-z0-9_-]{43}$/).test(d.ticket)||
    !Number.isSafeInteger(d.expiresAt)||d.expiresAt<=at||d.expiresAt>at+65_000||typeof d.url!=="string")return null;
 try{
  const u=new URL(d.url);
  return isSeparatePagesOrigin(u.origin,ownOrigin)&&u.pathname==="/p/dev-preview"&&!u.username&&!u.password&&!u.search&&!u.hash?{...d,url:u.href}:null;
 }catch{return null;}
}
