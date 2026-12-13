/**
 * Missions and Créations — the live `work` events (server: server/src/workcore.ts emitWork, docs/experience/MISSIONS-CREATIONS.md §6).
 * events.ts hands every `{ type: "work" }` event here first. Each carries the object's revision after the change: a view
 * that already shows that revision (or a newer one) has nothing to reload. Erasable TypeScript only (plain Node tests).
 */
import type { WorkServerEvent } from "../../../server/src/missiontypes";

type Listener = (ev: WorkServerEvent) => void;
const listeners = new Set<Listener>();
/** The newest revision announced per object ("mission:<id>", "creation:<id>"). */
const revisions = new Map<string, number>();
const keyOf = (object: WorkServerEvent["object"], id: string) => `${object}:${id}`;

/** Called with each work event (after the revision is noted). Returns the function that stops listening. */
export function onWorkEvent(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The newest revision the server announced for this object since the page loaded (0: none yet). */
export const announcedRev = (object: WorkServerEvent["object"], id: string): number => revisions.get(keyOf(object, id)) ?? 0;

/** True when a view showing revision `shown` of this object should reload it. */
export const isStale = (object: WorkServerEvent["object"], id: string, shown: number): boolean => announcedRev(object, id) > shown;

/** True when the event was a work event (it was handled here). An older revision arriving late is ignored. */
export function handleWorkEvent(ev: { type?: unknown }): boolean {
  if (ev.type !== "work") return false;
  const w = ev as WorkServerEvent;
  if ((w.object !== "mission" && w.object !== "creation") || typeof w.id !== "string" || typeof w.rev !== "number") return true;
  const key = keyOf(w.object, w.id);
  if ((revisions.get(key) ?? 0) >= w.rev && w.change !== "created") return true;
  revisions.set(key, Math.max(revisions.get(key) ?? 0, w.rev));
  for (const fn of listeners) { try { fn(w); } catch { /* a listener never breaks the stream */ } }
  return true;
}

/** Forget what was announced (sign-out, tests). */
export function resetWorkEvents(): void { revisions.clear(); }
