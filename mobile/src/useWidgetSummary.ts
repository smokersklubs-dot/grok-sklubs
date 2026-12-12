import { useEffect } from "react";
import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";
import { companionFor } from "../../server/src/companions";
import { widgetSummary } from "./widgetSummary";
import { useStore } from "./state/store";

interface WidgetNative { writeWidgetSnapshot(value: string | null): boolean }
const bridge = Platform.OS === "ios" && Constants.expoConfig?.extra?.liveActivity === true
  ? requireOptionalNativeModule<WidgetNative>("SklubotLiveActivity")
  : Platform.OS === "android" ? requireOptionalNativeModule<WidgetNative>("SklubotWidgets") : null;

/** Refreshes the local snapshot only from actual store updates, with a bounded reload rate.
 * No server token or message text reaches the App Group. Never keeps a previous account's snapshot.
 */
export function useWidgetSummary() {
  useEffect(() => {
    const native = bridge;
    if (!native) return;
    let scope: string | null = null;
    let lastAt = 0;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const cancel = () => { if (pending) clearTimeout(pending); pending = null; };
    const write = (value: string | null) => {
      try { return native.writeWidgetSnapshot(value); } catch { return false; }
    };
    const accountOf = (s: ReturnType<typeof useStore.getState>) =>
      s.boot === "ready" && s.user && s.origin ? JSON.stringify([s.origin, s.user.id]) : null;
    const publish = () => {
      cancel();
      const s = useStore.getState();
      if (!scope || scope !== accountOf(s) || !s.online || s.botsError) return;
      const now = Date.now();
      const summary = widgetSummary(s.bots, s.live, companionFor, now);
      if (write(summary ? JSON.stringify(summary) : null)) lastAt = now;
    };
    const refresh = (s: ReturnType<typeof useStore.getState>, previous?: ReturnType<typeof useStore.getState>) => {
      const next = accountOf(s);
      if (next !== scope) {
        cancel(); write(null); scope = next; lastAt = 0;
        // A newly signed-in account will publish only when its own fresh bot list arrives.
        if (previous) return;
      }
      if (!next || !s.online || s.botsError) return;
      if (previous && s.bots === previous.bots && s.live === previous.live) return;
      const wait = Math.max(0, 15_000 - (Date.now() - lastAt));
      if (!wait) publish();
      else if (!pending) pending = setTimeout(publish, wait);
    };
    // Clear stale App Group data on app startup, even when boot has not authenticated yet.
    write(null);
    refresh(useStore.getState());
    const unsubscribe = useStore.subscribe(refresh);
    return () => { cancel(); unsubscribe(); write(null); };
  }, []);
}
