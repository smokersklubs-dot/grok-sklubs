import type { Trigger } from "./turn-request.js";
import type { RuleScope } from "../rules.js";
import type { BotRecord } from "../store.js";
import { q } from "../db.js";
import { bgTasks } from "./bgtasks.js";
import { scopeKey } from "./spend.js";

/** What started a turn, as the journal and the tools see it. */
export function originOf(trigger: Exclude<Trigger, { kind: "resume" }>): string {
  if (trigger.kind === "user") return trigger.api ? "api" : trigger.member ? "member" : "user";
  if (trigger.kind === "system" && trigger.resumeOf) return trigger.origin ?? "resume";
  // A later round of a goal an outside program set through the Bot API stays that program's work (authorize.ts).
  if (trigger.kind === "system" && trigger.origin === "api") return "api";
  return trigger.kind;
}

/** The routine behind a turn (from the routine run it bills to), for rules tied to a routine or a trigger kind. */
export function ruleScopeOf(spendKey: string | undefined): RuleScope {
  if (!spendKey?.startsWith("routine:")) return {};
  const r = q.get<{ id: string; trigger: string }>("SELECT r.id, r.trigger FROM routine_runs x JOIN routines r ON r.id = x.routine_id WHERE x.id = ?", spendKey.slice(8));
  return r ? { routineId: r.id, trigger: r.trigger } : {};
}

/** The routine run a trigger's work belongs to, as a spend scope: a run itself, or work that picks one back up. */
export const runScopeOf = (trigger: Trigger): string | undefined =>
  trigger.kind === "routine" && trigger.runId ? scopeKey.routine(trigger.runId) : trigger.kind === "system" && trigger.spendScope?.startsWith("routine:") ? trigger.spendScope : undefined;

/** The spend scope a turn bills to: the piece of work it continues, a background task, a routine run, else its chat. */
export function spendKeyOf(bot: BotRecord, trigger: Exclude<Trigger, { kind: "resume" }>, thread: number): string {
  if (trigger.kind === "system" && trigger.spendScope) return trigger.spendScope;
  const task = bot.parentId ? bgTasks.byHelper(bot.id) : null;
  if (task) return scopeKey.task(task.id);
  if (trigger.kind === "routine" && trigger.runId) return scopeKey.routine(trigger.runId);
  return scopeKey.chat(thread);
}
