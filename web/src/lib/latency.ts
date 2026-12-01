import { useEffect, useState } from "react";

/**
 * The delay between this device and the server, shown while the user drives the bot's screen (TouchScreen.tsx): the bot's
 * computer runs next to the server, so this is most of the wait between a tap and its effect. Measured with the public
 * health check (GET /api/health, "fast and public", server/src/routes.ts) every 10 s while `active` and the tab is
 * visible; the median of the last three answers, in ms, or null before the first.
 */
export function medianOf(samples: number[]): number | null {
  if (!samples.length) return null;
  const s = [...samples].sort((a, b) => a - b);
  return Math.round(s[Math.floor(s.length / 2)]);
}

export function useLatency(active: boolean, everyMs = 10_000): number | null {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    if (!active) { setMs(null); return; }
    let dead = false;
    const samples: number[] = [];
    const ping = async () => {
      if (dead || document.visibilityState !== "visible") return;
      const t0 = performance.now();
      try {
        const r = await fetch("/api/health", { cache: "no-store", credentials: "same-origin" });
        await r.body?.cancel();
        if (dead) return;
        samples.push(performance.now() - t0);
        if (samples.length > 3) samples.shift();
        setMs(medianOf(samples));
      } catch { /* offline: the stream says so itself */ }
    };
    void ping();
    const timer = window.setInterval(() => void ping(), everyMs);
    return () => { dead = true; window.clearInterval(timer); };
  }, [active, everyMs]);
  return ms;
}
