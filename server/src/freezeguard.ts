import { Worker } from "node:worker_threads";

/**
 * A server that has frozen (its event loop no longer turns) answers nobody, and Docker does not start it again: it only
 * starts again what has stopped, whatever the health check says. A small thread of this process watches the loop; when
 * it has not turned once during FREEZE_RESTART_SEC, the thread stops the process and Docker relaunches it. The Compose
 * files set the delay (180 s); without it, or with 0, nothing watches.
 *
 * Never stopped: a server that is only busy (a single turn of the loop in all that time is enough, and the time is
 * counted in the thread's own ticks: a machine asleep or short of processor slows both alike), one that starts, migrates
 * its data or waits in safe mode (index.ts starts the guard once the server listens), one that stops cleanly (the loop
 * still turns). A backup is put back with the server stopped (deploy/restore.sh).
 */
const WATCH = `
const { workerData: { turns, limitSec } } = require("node:worker_threads");
const { writeSync } = require("node:fs");
const tick = Math.min(5, limitSec / 4);
let seen = -1, still = 0;
setInterval(() => {
  const n = Atomics.load(turns, 0);
  if (n !== seen) { seen = n; still = 0; return; }
  still += tick;
  if (still < limitSec) return;
  // Straight to the log: console.error goes through the frozen loop.
  try { writeSync(2, "\\n[freeze guard] The server has not answered for " + Math.round(still) + " s: stopping it, so that it starts again. Serveur gelé : il s'arrête pour être relancé.\\n"); } catch { /* the log is gone */ }
  process.kill(process.pid, "SIGKILL");
}, tick * 1000);`;

export function startFreezeGuard(asked = Number(process.env.FREEZE_RESTART_SEC)) {
  if (!(asked > 0)) { console.log("[freeze guard] off: FREEZE_RESTART_SEC is not set (180 is the usual delay)."); return; }
  // Under 5 s it is no delay but a switch (« 1 » for « on »), and would stop a server that is only busy: the usual one.
  const limitSec = asked < 5 ? 180 : asked;
  // The first process of a container cannot be stopped from inside it (pid_namespaces(7)): « init: true » in Compose.
  if (process.pid === 1) { console.warn("[freeze guard] off: this server is the container's first process. Add « init: true » to its service (docker run --init)."); return; }
  const turns = new Int32Array(new SharedArrayBuffer(4));
  setInterval(() => { Atomics.add(turns, 0, 1); }, 1000).unref();
  const w = new Worker(WATCH, { eval: true, execArgv: [], workerData: { turns, limitSec } });
  w.on("error", (err: Error) => console.error("[freeze guard] no longer watching:", err.message));
  w.unref();
}
