import {parseD04Observation,d04AllowsCandidate} from "../creative-compute-integration.js";
/** MA03.6: the central intelligence owns admission, preemption and hardware routing.
 * This module only classifies trusted turn origins and conservatively gates extra report wakeups.
 * A capability snapshot is advisory, never a resource lease or proof of simultaneous inference.
 */
export type ExecutionPriority="interactive"|"background";
export function priorityForOrigin(origin:unknown):ExecutionPriority {
 // Explicit owner/user/member/API requests stay responsive; autonomous turns yield to them.
 // Unknown or replayed origins default to background, not an interactive priority escalation.
 return origin==="user"||origin==="member"||origin==="api"?"interactive":"background";
}
type Decision={allowed:boolean;reason:"green"|"unavailable"|"guardian_unverified"|"guardian_busy"|"queue_pressure"|"quota_exhausted"};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const nonnegative=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
export function readCentralAdmission(raw:unknown,now=Date.now()):Decision {
 if(!obj(raw)||raw.engine_reachable!==true||typeof raw.model!=="string"||!raw.model||!Array.isArray(raw.priorities)||!raw.priorities.includes("background"))return {allowed:false,reason:"unavailable"};
 const g=raw.guard;
 const observation=parseD04Observation(g);
 if(!obj(g)||!observation||!observation.enabled||!nonnegative(g.load1))return {allowed:false,reason:"guardian_unverified"};
 if(observation.state!=="green")return {allowed:false,reason:"guardian_busy"};
 if(!d04AllowsCandidate(observation,now))return {allowed:false,reason:"guardian_unverified"};
 // A small local backpressure threshold, not a substitute for the central client's actual quota.
 if(!nonnegative(raw.queued)||!Number.isSafeInteger(raw.queued)||!nonnegative(raw.active)||!Number.isSafeInteger(raw.active)||raw.queued>=4)return {allowed:false,reason:"queue_pressure"};
 const p=raw.policy,u=raw.usage;
 if(!obj(p)||!obj(u)||!nonnegative(u.tokens_24h)||!(p.daily_tokens===null||nonnegative(p.daily_tokens)))return {allowed:false,reason:"guardian_unverified"};
 if(typeof p.daily_tokens==="number"&&u.tokens_24h>=p.daily_tokens)return {allowed:false,reason:"quota_exhausted"};
 return {allowed:true,reason:"green"};
}
