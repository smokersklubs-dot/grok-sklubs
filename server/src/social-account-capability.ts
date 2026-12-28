/** Existing Social account identity projected into ordinary Apps/Workflow without duplicating credentials.
 * Only a curated, local persisted snapshot is returned: no provider health probe or write. */
import { isNetworkId, type NetworkId } from "./social-types.js";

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
