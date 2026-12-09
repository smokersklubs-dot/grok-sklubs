import { q } from "../db.js";
import type { RuleScope } from "../rules.js";
import type { BotRecord } from "../store.js";
import type { Trigger } from "./turn-request.js";
import { bgTasks } from "./bgtasks.js";
import { scopeKey } from "./spend.js";

/** Resolve the same native turn billing and rule scopes independently of the turn loop. */
export function ruleScopeOf(spendKey: string | undefined): RuleScope {
  if (!spendKey?.startsWith("routine:")) return {};
  const r = q.get<{ id: string; trigger: string }>("SELECT r.id, r.trigger FROM routine_runs x JOIN routines r ON r.id = x.routine_id WHERE x.id = ?", spendKey.slice(8));
  return r ? { routineId: r.id, trigger: r.trigger } : {};
}

/** The spend scope a turn bills to: the piece of work it continues, a background task, a routine run, else its chat. */
export function spendKeyOf(bot: BotRecord, trigger: Exclude<Trigger, { kind: "resume" }>, thread: number): string {
  if (trigger.kind === "system" && trigger.spendScope) return trigger.spendScope;
  const task = bot.parentId ? bgTasks.byHelper(bot.id) : null;
  if (task) return scopeKey.task(task.id);
  if (trigger.kind === "routine" && trigger.runId) return scopeKey.routine(trigger.runId);
  return scopeKey.chat(thread);
}

