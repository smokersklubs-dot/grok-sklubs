/** Existing Social account identity projected into ordinary Apps/Workflow without duplicating credentials.
 * Only a curated, local persisted snapshot is returned: no provider health probe or write. */
import { isNetworkId, type NetworkId } from "./social-types.js";
import type { CapabilitySource } from "./universal-capabilities.js";
import type { AppEntry, AppAgent } from "./apptypes.js";

type AccountRecord = { id: string; network: string; handle: string; displayName: string; status: string; createdAt: number };
export type SocialIdentity = { id: string; network: NetworkId; handle: string; displayName: string; status: "connected"|"needs_reauth"|"disabled"|"unavailable"; createdAt: number; remoteVerified: false };
const clean = (x:string) => typeof x==="string" ? x.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120) : "";
export const SOCIAL_ACCOUNT_STATUS = "social_account_status";
export const SOCIAL_STATUS_CAPABILITY_SCHEMA = {type:"object",properties:{},additionalProperties:false};
export const SOCIAL_STATUS_TOOL_SCHEMA = {type:"object" as const,properties:{account_id:{type:"string",minLength:1,maxLength:80}},required:["account_id"],additionalProperties:false};

/** The owner-scoped store list is passed in; revoked/unknown networks disappear rather than becoming usable bindings. */
export function socialIdentities(rows:readonly AccountRecord[], allowed:(network:NetworkId)=>boolean):SocialIdentity[]{
 return rows.flatMap<SocialIdentity>(r=>{
   if(!/^sa_[A-Za-z0-9_-]{1,60}$/.test(r.id)||!isNetworkId(r.network)||r.status==="revoked")return [];
   const status:SocialIdentity["status"]=r.status==="needs_reauth"?"needs_reauth":r.status!=="connected"?"unavailable":allowed(r.network)?"connected":"disabled";
   return [{id:r.id,network:r.network,handle:clean(r.handle),displayName:clean(r.displayName),status,createdAt:Number.isFinite(r.createdAt)?r.createdAt:0,remoteVerified:false}];
 });
}
export function socialIdentityName(a:SocialIdentity):string{
 return ("Social Studio · "+a.network+(a.handle||a.displayName?" · "+(a.handle||a.displayName):"")).slice(0,120);
}
export function socialIdentitySources(items:readonly SocialIdentity[]):CapabilitySource[]{
 return items.map(a=>({adapter:"social",connectionId:a.id,connectionName:socialIdentityName(a),connectionState:a.status,
   operation:SOCIAL_ACCOUNT_STATUS,schema:SOCIAL_STATUS_CAPABILITY_SCHEMA,effect:"read-declared"}));
}
export function socialIdentityApps(items:readonly SocialIdentity[],ownerName:string,agents:readonly AppAgent[]):AppEntry[]{
 return items.map<AppEntry>(a=>{
   const id="social-"+a.id,name=socialIdentityName(a),ready=a.status==="connected",reauth=a.status==="needs_reauth";
   return {
     id,kind:"account",name,app:"social-"+a.network,
     capability:{id:`app:${id}`,state:ready?"available":reauth?"needs_setup":"temporarily_unavailable",reason:ready?"appReady":reauth?"appSignIn":"toolError",action:null,params:{name}},
     accounts:[{label:a.displayName||a.network,identity:a.handle||null,connectedBy:ownerName,connectedAt:a.createdAt,status:ready?"ready":reauth?"needs_auth":"error"}],
     scopes:[{name:SOCIAL_ACCOUNT_STATUS,readOnly:true}],
     agents:agents.map(b=>({...b,allowed:ready&&b.allowed,detail:null})),
     log:null,
   };
 });
}
