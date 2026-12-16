/**
 * ART-13: "the data of this app changed" (server artifacts/live-sync.ts, through the one event stream of events.ts).
 * Only the app's token, the scope and maybe a collection: never the data. Open app frames (ArtifactFrame) listen and
 * pass a minimal notice into their app, which reloads by itself (still through the person's approval).
 */
export type ArtifactDataNotice = { token:string; scope:"personal"|"shared"; collection?:string; revision?:number };
type Listener = (n:ArtifactDataNotice) => void;
const listeners = new Set<Listener>();
const COLLECTION = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export function onArtifactData(fn:Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** True when the event was one of these (and was handed over). */
export function handleArtifactDataEvent(ev:{ type?:unknown }): boolean {
  if (ev.type !== "artifactData") return false;
  const notice = artifactNotice(ev);
  if (notice) for (const fn of listeners) { try { fn(notice); } catch { /* one frame never breaks the others */ } }
  return true;
}

/** The notice as it goes into the app frame: the scope and the collection, nothing else. */
export function artifactNotice(raw:unknown): ArtifactDataNotice | null {
  if (!raw || typeof raw !== "object") return null;
  const { token, scope, collection, revision } = raw as Record<string, unknown>;
  if (typeof token !== "string" || !token || (scope !== "personal" && scope !== "shared")) return null;
  if (collection !== undefined && (typeof collection !== "string" || !COLLECTION.test(collection))) return null;
  return { token, scope, ...(collection === undefined ? {} : { collection }),
    ...(typeof revision === "number" && Number.isSafeInteger(revision) ? { revision } : {}) };
}

/** The message posted to the app over its MessagePort (no id: it is not a reply to a call). */
export const frameChange = (n:ArtifactDataNotice) => ({ type:"change" as const, scope:n.scope, ...(n.collection ? { collection:n.collection } : {}) });
