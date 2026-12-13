/**
 * WF02 — the server's single workflow engine and trigger service, wired to the real database and modules
 * (workflow-live.ts). Started from index.ts next to the routine scheduler; NO_SCHEDULER=1 (tests) leaves the timers off,
 * and the tests drive `workflowEngine.tick()` themselves.
 */
import { config } from "./config.js";
import { db, q } from "./db.js";
import { bots } from "./store.js";
import { onInternalEvent } from "./internalevents.js";
import { folderSnapshot } from "./routinefolderwatch.js";
import { createWorkflowDraftStore } from "./workflow-draft-store.js";
import { createWorkflowEngine } from "./workflow-engine.js";
import { createWorkflowService, type TriggerProbes } from "./workflow-service.js";
import { liveDeps } from "./workflow-live.js";

export const workflowDrafts = createWorkflowDraftStore(db);
export const workflowEngine = createWorkflowEngine({ db, deps: liveDeps });

const probes: TriggerProbes = {
  mailsSince(botId, ownerId, after) {
    if (!bots.owned(ownerId, botId)) return [];
    return q.all<{ id: string; from_addr: string; subject: string; text: string; received_at: number }>(
      "SELECT id, from_addr, subject, text, received_at FROM inbound_mail WHERE bot_id = ? AND received_at > ? AND status = 'delivered' ORDER BY received_at LIMIT 20", botId, after,
    ).map((m) => ({ id: m.id, from: m.from_addr, subject: m.subject, text: m.text, at: m.received_at }));
  },
  folder(botId, ownerId, folder) {
    if (!bots.owned(ownerId, botId)) return null;
    try { return folderSnapshot(botId, folder); } catch { return null; }
  },
};
export const workflowService = createWorkflowService({ db, engine: workflowEngine, drafts: workflowDrafts, probes });

let started = false;
export function startWorkflows() {
  if (started || config.schedulerOff) return;
  started = true;
  const freed = workflowEngine.recover();
  if (freed) console.log(`[workflows] ${freed} run(s) of a previous process resumed.`);
  const guard = (fn: () => unknown) => () => { try { void Promise.resolve(fn()).catch((e) => console.error("[workflows]", e)); } catch (e) { console.error("[workflows]", e); } };
  setInterval(guard(() => workflowEngine.tick()), 1000).unref();
  setInterval(guard(() => workflowService.tickTriggers()), 15_000).unref();
  onInternalEvent((e) => { workflowService.onEvent({ ...e, at: Date.now() }); });
}
