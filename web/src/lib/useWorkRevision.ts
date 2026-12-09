/**
 * Missions and Créations: a hook for the views of lot B-UI. It returns the newest revision the server announced for one
 * mission or création (0 until an event arrives); put it in an effect's dependencies to reload the object when it changes.
 */
import { useSyncExternalStore } from "react";
import { announcedRev, onWorkEvent } from "./workEvents";

export function useWorkRevision(object: "mission" | "creation", id: string | null | undefined): number {
  return useSyncExternalStore(
    (notify) => onWorkEvent((ev) => { if (ev.object === object && ev.id === id) notify(); }),
    () => (id ? announcedRev(object, id) : 0),
    () => 0,
  );
}
