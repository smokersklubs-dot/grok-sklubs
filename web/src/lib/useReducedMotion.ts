import { useSyncExternalStore } from "react";
import { reducedMotion, subscribeReducedMotion } from "./pointer";

const serverSnapshot = () => false;

/** Keep active effects and the editor's hint in step with the system preference. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, reducedMotion, serverSnapshot);
}
