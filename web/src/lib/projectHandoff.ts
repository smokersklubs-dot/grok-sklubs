import { matchesHandoffRevision, projectHandoffCard, type ProjectHandoff } from "../../../server/src/clientshared/projecthandoff.ts";
import type { Post } from "../components/social/socialApi";

export type HandoffResolution = { kind: "unavailable" | "changed" | "obsolete" } | { kind: "ready"; project: ProjectHandoff; post: Post };
export async function resolveSocialHandoff(project: ProjectHandoff, currentOwner: () => string | undefined, read: (id: string, owner: string) => Promise<{ post: Post }>): Promise<HandoffResolution> {
  const valid = projectHandoffCard(project);
  if (!valid || valid.project.studio !== "social" || valid.project.version.kind !== "revision") return { kind: "unavailable" };
  const ref = valid.project;
  if (currentOwner() !== ref.ownerId) return { kind: "obsolete" };
  try {
    const { post } = await read(ref.projectId, ref.ownerId);
    if (currentOwner() !== ref.ownerId) return { kind: "obsolete" };
    if (!post || post.id !== ref.projectId) return { kind: "unavailable" };
    return matchesHandoffRevision(ref, currentOwner(), post) ? { kind: "ready", project: ref, post } : { kind: "changed" };
  } catch { return { kind: currentOwner() !== ref.ownerId ? "obsolete" : "unavailable" }; }
}

/** An in-memory pointer passing into the existing editor. Not a second document store. */
export function createSocialHandoffInbox() {
  let pending: Extract<HandoffResolution, {kind:"ready"}> | null = null;
  return {
    put(result: Extract<HandoffResolution, {kind:"ready"}>, owner: string | undefined) {
      if (result.project.studio !== "social" || !matchesHandoffRevision(result.project, owner, result.post)) return false;
      pending = result; return true;
    },
    peek(owner: string | undefined) { if (pending && pending.project.ownerId !== owner) pending = null; return pending; },
    consume(result: Extract<HandoffResolution, {kind:"ready"}>, owner: string | undefined) {
      if (pending !== result || !matchesHandoffRevision(result.project, owner, result.post)) return null;
      pending = null; return result.post;
    },
    clear() { pending = null; },
  };
}

/** Existing page version endpoint, never a request to create/restore a project. */
export interface VideoProjectPointer { token?:string;name:string;title:string;botId:string;artifact?:boolean;versions:{id:number}[];files:string[] }
export function matchesVideoProject(project:ProjectHandoff,owner:string|undefined,saved:VideoProjectPointer):boolean{
 return project.studio==="video"&&!!saved&&saved.artifact===true&&typeof saved.token==="string"&&
  typeof saved.name==="string"&&/^artifact-video-[a-f0-9-]{36}$/.test(saved.name)&&typeof saved.botId==="string"&&typeof saved.title==="string"&&
  Array.isArray(saved.files)&&saved.files.includes("studio.json")&&Array.isArray(saved.versions)&&Number.isSafeInteger(saved.versions[0]?.id)&&
  matchesHandoffRevision(project,owner,{id:saved.token,revision:saved.versions[0]!.id});
}
export async function resolveVideoHandoff(project:ProjectHandoff,currentOwner:()=>string|undefined,read:(id:string,owner:string)=>Promise<VideoProjectPointer>){
 const valid=projectHandoffCard(project);
 if(!valid||valid.project.studio!=="video"||valid.project.version.kind!=="revision")return {kind:"unavailable"} as const;
 const ref=valid.project;
 if(currentOwner()!==ref.ownerId)return {kind:"obsolete"} as const;
 try{
  const saved=await read(ref.projectId,ref.ownerId);
  if(currentOwner()!==ref.ownerId)return {kind:"obsolete"} as const;
  if(!saved||saved.token!==ref.projectId||saved.artifact!==true||!Array.isArray(saved.files)||!saved.files.includes("studio.json"))return {kind:"unavailable"} as const;
  return matchesVideoProject(ref,currentOwner(),saved)?{kind:"ready",project:ref,saved} as const:{kind:"changed"} as const;
 }catch{return {kind:currentOwner()!==ref.ownerId?"obsolete":"unavailable"} as const;}
}
