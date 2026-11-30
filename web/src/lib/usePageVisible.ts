import { useSyncExternalStore } from "react";

/**
 * Whether the page is in front (document.visibilityState "visible"). One shared listener for every character: in the
 * background (another tab, a minimised window, a phone's browser in the background) their timers stop altogether.
 */
const subscribers = new Set<() => void>();
const changed = () => { for (const notify of subscribers) notify(); };

export function pageVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

export function subscribePageVisible(notify: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  if (!subscribers.size) document.addEventListener("visibilitychange", changed);
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
    if (!subscribers.size) document.removeEventListener("visibilitychange", changed);
  };
}

const serverSnapshot = () => true;
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribePageVisible, pageVisible, serverSnapshot);
}
