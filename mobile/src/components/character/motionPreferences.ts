import { useSyncExternalStore } from "react";
import { AccessibilityInfo, AppState } from "react-native";

// One pair of native listeners for all mounted characters. Remain still until the system preference is known.
const listeners = new Set<() => void>();
let allowed = false;
let stop: (() => void) | undefined;
let generation = 0;

export function subscribeMotion(listener: () => void): () => void {
  listeners.add(listener);
  if (!stop) {
    const current = ++generation;
    let reduced = true;
    let active = AppState.currentState === "active";
    let preferenceEvents = 0;
    const update = () => {
      const next = active && !reduced;
      if (next === allowed) return;
      allowed = next;
      for (const notify of listeners) notify();
    };
    update();
    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      preferenceEvents++;
      reduced = value;
      update();
    });
    const app = AppState.addEventListener("change", (value) => { active = value === "active"; update(); });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      // An event received after the query started is newer than its asynchronously returned value.
      if (generation !== current || preferenceEvents) return;
      reduced = value;
      update();
    }).catch(() => { /* Keep still if the preference cannot be read. */ });
    stop = () => { generation++; motion.remove(); app.remove(); };
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) { stop?.(); stop = undefined; allowed = false; }
  };
}
export function motionAllowed(): boolean { return allowed; }
export function useMotionAllowed(): boolean { return useSyncExternalStore(subscribeMotion, motionAllowed, () => false); }
