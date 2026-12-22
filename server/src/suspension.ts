import { interrupt } from "./agent/loop.js";
import { adminLog, HostedStopError, setWhenSuspended, suspended } from "./hosted.js";
import { linuxMachines, linuxScreen, setWakeGate } from "./linux.js";
import { bots } from "./store.js";
import { releaseControl } from "./takeover.js";

/**
 * What a suspension stops (hosted.ts calls this when an account becomes suspended, by the operator or by its due date,
 * and again at each pass of the scheduler while it is): the turns under way, then the account's computers — its bots',
 * its shared ones and the free one — which takes their background jobs and the live screens with them (jobs.ts and
 * vnc.ts). Nothing is deleted: the computers sleep, their home folders and libraries stay, and nothing starts them while
 * the account is suspended (the wake gate below). Public pages and links are another matter: they go only with the
 * operator's own suspension (hosted.ts operatorHeld).
 */
async function stopAccount(userId: string) {
  if (!suspended(userId)) return;
  for (const bot of bots.list(userId, true)) { interrupt(bot.id); releaseControl(bot.id); }
  for (const m of linuxMachines(userId)) {
    if (m.power !== "running") continue;
    try { await linuxScreen.sleepKey(m.key); } catch (err) {
      console.error(`[suspension] ${m.key}:`, (err as Error)?.message ?? err);
      adminLog(null, userId, "status", `the computer ${m.key} could not be turned off; tried again within 10 minutes`);
    }
  }
}
const stopping = new Map<string, Promise<void>>();
// After the change of status is written, whichever way it came (a request, the scheduler, the payment provider).
setWhenSuspended((userId) => {
  if (stopping.has(userId)) return;
  stopping.set(userId, new Promise<void>((done) => setImmediate(done)).then(() => stopAccount(userId))
    .catch((err) => console.error("[suspension]", (err as Error)?.message ?? err)).finally(() => stopping.delete(userId)));
});
setWakeGate("suspended", (userId) => (suspended(userId) ? new HostedStopError("suspended", userId) : null));
