import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { seal, unseal, SESSION_COOKIE } from "./auth.js";
import { q } from "./db.js";
import { fail, body } from "./routeinput.js";
import { now, newId, sha256, clip, users, type UserRecord } from "./store.js";
import type { PushDevice } from "./shared.js";
import { normalizeNativeRegistration, type NativePushRegistration, type NativePushStatus } from "./clientshared/nativePushContract.js";
import { nativeProvider, deliverNative, type NativeProvider } from "./nativepush-provider.js";

type Target = Pick<NativePushRegistration,"platform"|"appId"|"environment">;
interface DeviceRow { id:string; user_id:string; session_hash:string; platform:Target["platform"]; app_id:string;
  environment:Target["environment"]; token_hash:string; token_enc:string; label:string; enabled:number; created_at:number; refreshed_at:number; last_ok_at:number|null; failures:number }
const targetOf = (r: DeviceRow): Target => ({platform:r.platform,appId:r.app_id,environment:r.environment});
export const NATIVE_LEASE_MS = 7 * 24 * 3600_000;
const LIMIT = 20;
const ACTIVE = " FROM native_push_devices d JOIN sessions s ON s.token_hash=d.session_hash AND s.user_id=d.user_id WHERE s.expires_at>?";
const deviceView = (d:DeviceRow):PushDevice => ({id:d.id,label:d.label,enabled:!!d.enabled,createdAt:d.created_at,lastOkAt:d.last_ok_at,failures:d.failures});

function targetFrom(value:unknown):Target {
  if (!value || typeof value !== "object") return fail(400,"Invalid native push target.");
  const v=value as Partial<Target>;
  if ((v.platform!=="ios" && v.platform!=="android") ||
      typeof v.appId!=="string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,154}$/.test(v.appId) ||
      (v.environment!=="production" && v.environment!=="sandbox") ||
      (v.platform==="android" && v.environment!=="production")) return fail(400,"Invalid native push target.");
  return {platform:v.platform,appId:v.appId,environment:v.environment};
}
function sessionValid(userId:string, hash:string) {
  return !!q.get("SELECT 1 FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>?",hash,userId,now());
}
function current(userId:string,hash:string,t:Target) {
  return q.get<DeviceRow>("SELECT d.*"+ACTIVE+" AND d.user_id=? AND d.session_hash=? AND d.platform=? AND d.app_id=?",now(),userId,hash,t.platform,t.appId);
}
export function nativeStatus(userId:string,hash:string,target:Target):NativePushStatus {
  const d=current(userId,hash,target);
  return {available:!!nativeProvider(target),registered:!!d,enabled:!!d?.enabled};
}
export function registerNative(userId:string,hash:string,reg:NativePushRegistration,explicit:boolean):NativePushStatus {
  if (!nativeProvider(reg)) return fail(409,"Native push is unavailable for this build.");
  return q.tx(()=>{
    if (!sessionValid(userId,hash)) return fail(401,"Please sign in.");
    const old=current(userId,hash,reg);
    // Silent refresh may rotate a token, but may not create or re-enable a device removed from another client.
    if (!explicit && (!old || !old.enabled)) return nativeStatus(userId,hash,reg);
    const tokenHash=sha256(reg.token);
    // Expired sessions cannot hold onto a provider token indefinitely.
    q.run("DELETE FROM native_push_devices WHERE session_hash IN (SELECT token_hash FROM sessions WHERE expires_at<=?)",now());
    const claimed=q.get<DeviceRow>("SELECT * FROM native_push_devices WHERE platform=? AND app_id=? AND environment=? AND token_hash=?",reg.platform,reg.appId,reg.environment,tokenHash);
    if (claimed && claimed.id!==old?.id) {
      // Only a new explicit activation of the same account may replace a token owned by a different active session.
      if (claimed.user_id!==userId || !explicit) return fail(409,"Native push token already registered. Revoke its previous session first.");
      q.run("DELETE FROM native_push_devices WHERE id=? AND user_id=?",claimed.id,userId);
    }
    const label=reg.platform==="ios"?"iOS · SKLUBOT":"Android · SKLUBOT";
    const at=now();
    if (old) {
      q.run("UPDATE native_push_devices SET token_hash=?, token_enc=?, environment=?, refreshed_at=?, enabled=1, failures=0 WHERE id=? AND user_id=? AND session_hash=?",
        tokenHash,seal(reg.token),reg.environment,at,old.id,userId,hash);
    } else {
      const count=q.get<{n:number}>("SELECT COUNT(*) AS n"+ACTIVE+" AND d.user_id=?",at,userId)?.n??0;
      if (count>=LIMIT) return fail(409,"Too many native push devices. Remove an old device first.");
      q.run("INSERT INTO native_push_devices (id,user_id,session_hash,platform,app_id,environment,token_hash,token_enc,label,enabled,created_at,refreshed_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)",
        newId("npush"),userId,hash,reg.platform,reg.appId,reg.environment,tokenHash,seal(reg.token),label,at,at);
    }
    return nativeStatus(userId,hash,reg);
  });
}
export function disableCurrentNative(userId:string,hash:string,target:Target):NativePushStatus {
  q.run("UPDATE native_push_devices SET enabled=0 WHERE user_id=? AND session_hash=? AND platform=? AND app_id=?",userId,hash,target.platform,target.appId);
  return nativeStatus(userId,hash,target);
}
export const nativeDevices=(userId:string):PushDevice[] => q.all<DeviceRow>("SELECT d.*"+ACTIVE+" AND d.user_id=? ORDER BY d.created_at",now(),userId).map(deviceView);
export function updateNativeDevice(userId:string,id:string,patch:{enabled?:boolean;label?:string}):PushDevice|null {
  const d=q.get<DeviceRow>("SELECT d.*"+ACTIVE+" AND d.user_id=? AND d.id=?",now(),userId,id);
  if (!d) return null;
  if (typeof patch.enabled==="boolean") q.run("UPDATE native_push_devices SET enabled=? WHERE user_id=? AND id=?",patch.enabled?1:0,userId,id);
  if (typeof patch.label==="string" && patch.label.trim()) q.run("UPDATE native_push_devices SET label=? WHERE user_id=? AND id=?",clip(patch.label.trim(),60),userId,id);
  const updated=q.get<DeviceRow>("SELECT * FROM native_push_devices WHERE user_id=? AND id=?",userId,id);
  return updated?deviceView(updated):null;
}
export const removeNativeDevice=(userId:string,id:string):boolean => q.run("DELETE FROM native_push_devices WHERE user_id=? AND id=?",userId,id).changes>0;

export interface NativeDestination { row:DeviceRow; provider:NativeProvider }
export function nativeDestinations(userId:string):NativeDestination[] {
  const at=now();
  return q.all<DeviceRow>("SELECT d.*"+ACTIVE+" AND d.user_id=? AND d.enabled=1 AND d.refreshed_at>?",at,userId,at-NATIVE_LEASE_MS)
    .flatMap(row=>{const provider=nativeProvider(targetOf(row));return provider?[{row,provider}]:[];});
}
export async function sendNativeDestinations(userId:string,destinations:NativeDestination[],test:boolean):Promise<number> {
  const locale=users.localeOf(userId);
  const results=await Promise.all(destinations.map(async ({row,provider})=>{
    // Re-check the session/ownership before dispatch, and protect a rotated token against a stale provider response.
    const active=q.get<DeviceRow>("SELECT d.*"+ACTIVE+" AND d.id=? AND d.user_id=? AND d.enabled=1 AND d.refreshed_at>? AND d.token_hash=?",now(),row.id,userId,now()-NATIVE_LEASE_MS,row.token_hash);
    if (!active) return 0;
    const token=unseal(active.token_enc);
    if (!token || sha256(token)!==active.token_hash) return 0;
    const result=await deliverNative(provider,{...targetOf(active),token},locale,test);
    const where=" WHERE id=? AND user_id=? AND token_hash=?";
    if (result==="accepted") q.run("UPDATE native_push_devices SET last_ok_at=?,failures=0"+where,now(),row.id,userId,row.token_hash);
    else if (result==="invalid") q.run("DELETE FROM native_push_devices"+where,row.id,userId,row.token_hash);
    else q.run("UPDATE native_push_devices SET failures=failures+1"+where,row.id,userId,row.token_hash);
    return result==="accepted"?1:0;
  }));
  return results.reduce<number>((sum,n)=>sum+n,0);
}

export function registerNativePushRoutes<E extends {Variables:{user:UserRecord}}>(api:Hono<E>) {
  const context=(c:Context<E>)=>{
    const token=getCookie(c,SESSION_COOKIE);
    const userId=c.get("user").id;
    if (!token || !sessionValid(userId,sha256(token))) return fail(401,"Please sign in.");
    return {userId,hash:sha256(token)};
  };
  api.get("/push/native",c=>{
    const {userId,hash}=context(c);
    return c.json(nativeStatus(userId,hash,targetFrom(c.req.query())));
  });
  api.post("/push/native",async c=>{
    const {userId,hash}=context(c);
    const b=await body(c);
    const reg=normalizeNativeRegistration(b);
    if (!reg) return fail(400,"Invalid native push registration.");
    return c.json(registerNative(userId,hash,reg,b.enable===true));
  });
  api.delete("/push/native",async c=>{
    const {userId,hash}=context(c);
    return c.json(disableCurrentNative(userId,hash,targetFrom(await body(c))));
  });
}
