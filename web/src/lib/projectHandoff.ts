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
