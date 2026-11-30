// Preloaded into the server under test only (node --import), never in production. Measures the event loop's delay
// with perf_hooks.monitorEventLoopDelay (https://nodejs.org/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions)
// and appends one JSON line per second to LOAD_PROBE_FILE. It changes nothing in the server's behaviour.
import { appendFileSync } from "node:fs";
import { monitorEventLoopDelay } from "node:perf_hooks";

const file = process.env.LOAD_PROBE_FILE;
if (file) {
  const h = monitorEventLoopDelay({ resolution: 10 });
  h.enable();
  const ms = (ns) => Math.round(ns / 1e4) / 100;
  setInterval(() => {
    const m = process.memoryUsage();
    try {
      appendFileSync(file, JSON.stringify({ t: Date.now(), lagP50: ms(h.percentile(50)), lagP99: ms(h.percentile(99)), lagMax: ms(h.max), heapMb: Math.round(m.heapUsed / 1048576), extMb: Math.round(m.external / 1048576), handles: process.getActiveResourcesInfo().length }) + "\n");
    } catch { /* the test folder was removed: nothing to do */ }
    h.reset();
  }, 1000).unref();
}
