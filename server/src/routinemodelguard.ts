/**
 * nod row 53 — the scheduler stops sending recurring work to a model that is failing (our own code).
 *
 * Before a scheduled (cron) routine runs, the bot's model is looked at with what the server already knows — no extra
 * model call on the way:
 *  - the last health check of that model for this account (modelhealth.ts, fresh for 2 minutes when it failed): a key to
 *    reconnect, no credit left, or a model that does not answer;
 *  - the provider's circuit breaker (agent/failures.ts): open after the same provider failed for several bots.
 * When it is failing, the run is recorded as skipped (no model call, nothing spent) and the chat gets ONE notice per bot
 * every NOTICE_EVERY_MS saying which model and how to fix it. When nothing is known and the routine's last run failed, a
 * check is started in the background, so the next due time knows. A run started by hand always runs (the owner's click),
 * and the subscription tools (Claude Code, Codex) are left to their own limits (agent/sublimit.ts).
 *
 * The demo model (llm/demo.ts) cannot do a routine's work: it only answers « this bot uses the demonstration model… ».
 * A routine that is not started by hand is skipped quietly while the bot is answered by it (chosen, or fallen back to
 * when its own model is gone): no model turn, nothing posted in the chat, only the skipped run in the routine's history
 * and one server log line per bot every NOTICE_EVERY_MS. A routine without AI (automations.ts) still runs.
 */
import { breakerOpen } from "./agent/failures.js";
import { automationOf } from "./automations.js";
import { resolveModel } from "./llm/index.js";
import { modelChain } from "./agent/reliability.js";
import { botModelRef, cachedHealth, checkModel } from "./modelhealth.js";
import { tr } from "./i18n.js";
import { runs, type RoutineRecord } from "./routines.js";
import { rows, users, type BotRecord } from "./store.js";

export const NOTICE_EVERY_MS = 6 * 3600_000;
const SICK = new Set(["reconnect", "no_credit", "down"]);
const lastNotice = new Map<string, number>();
const lastDemoLog = new Map<string, number>();

/** True when the bot's turns would be answered by the demo model: chosen, or the fallback when its own model is gone. */
export function onDemoModel(bot: BotRecord): boolean {
  try { return resolveModel(botModelRef(bot), bot.userId).provider.id === "demo"; } catch { return false; }
}

/** scheduler.ts fireRoutine: true when this run is skipped, without a word in the chat, because the demo model would answer it. */
export function skipForDemoModel(r: RoutineRecord, bot: BotRecord, byHand: boolean): boolean {
  if (byHand || automationOf(r.id).mode !== "ai" || !onDemoModel(bot)) return false;
  runs.skipped(r.id, "The demo model cannot run routines: skipped. Choose a model in Settings → Models.");
  const t = Date.now();
  if ((lastDemoLog.get(bot.id) ?? 0) <= t - NOTICE_EVERY_MS) {
    lastDemoLog.set(bot.id, t);
    console.warn(`[routines] bot ${bot.id}: on the demo model, its routines are skipped until a real model is chosen`);
  }
  return true;
}

function ownFailure(bot: BotRecord, ref: string): { label: string; reason: string } | null {
  const h = cachedHealth(bot.userId, ref);
  if (h && SICK.has(h.status)) return { label: h.label, reason: h.reason ?? "" };
  const provider = ref.includes(":") ? ref.split(":")[0] : "";
  if (provider && breakerOpen(provider)) return { label: ref, reason: tr(users.localeOf(bot.userId), "This model's provider keeps failing for several bots right now.") };
  return null;
}

/**
 * What is wrong with the bot's model, or null when nothing is known to be wrong. A run still goes ahead while one of its
 * backups (the free relay or the account's backup models, agent/reliability.ts modelChain) is not known to be failing:
 * the turn moves on to it by itself.
 */
export function failingModel(bot: BotRecord): { label: string; reason: string } | null {
  const ref = botModelRef(bot);
  if (/^(claude-code|codex):/.test(ref)) return null;
  const sick = ownFailure(bot, ref);
  if (!sick) return null;
  const backups = modelChain({ model: ref, fallbackModels: bot.fallbackModels, userId: bot.userId }).slice(1);
  return backups.some((next) => !ownFailure(bot, next)) ? null : sick;
}

/** scheduler.ts fireRoutine: true when this due run is skipped because its model is failing. */
export function skipForFailingModel(r: RoutineRecord, bot: BotRecord, byHand: boolean): boolean {
  if (byHand || r.trigger !== "cron" || automationOf(r.id).mode !== "ai") return false;
  const sick = failingModel(bot);
  if (!sick) {
    const user = users.byId(bot.userId);
    if (r.failures > 0 && user && !cachedHealth(bot.userId, botModelRef(bot))) void checkModel(user, botModelRef(bot)).catch(() => undefined);
    return false;
  }
  runs.skipped(r.id, `The model ${sick.label} is failing: skipped. ${sick.reason}`);
  const t = Date.now();
  if ((lastNotice.get(bot.id) ?? 0) <= t - NOTICE_EVERY_MS) {
    lastNotice.set(bot.id, t);
    rows.append(bot, { kind: "notice", tone: "warn", text: tr(users.localeOf(bot.userId), "My scheduled routines are skipped for now: the model {model} is failing ({reason}). Fix it in Settings → Models, or give me another model; they start again on their own once it answers.", { model: sick.label, reason: sick.reason }), action: { kind: "settings", section: "models" } });
  }
  return true;
}
/** For tests. */
export const resetModelGuard = () => { lastNotice.clear(); lastDemoLog.clear(); };
