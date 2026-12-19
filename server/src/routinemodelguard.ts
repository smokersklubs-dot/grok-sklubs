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
import { backupVerdict, knownBroken, warmBackups } from "./agent/backupmodels.js";
import { tr } from "./i18n.js";
import { runs, type RoutineRecord } from "./routines.js";
import { rows, users, type BotRecord } from "./store.js";

export const NOTICE_EVERY_MS = 6 * 3600_000;
const SICK = new Set(["reconnect", "no_credit", "down"]);
const lastNotice = new Map<string, number>();
const lastDemoLog = new Map<string, number>();
/** The scheduler's re-schedule callback, set once at start (breaks the import cycle scheduler → guard → scheduler). */
export const rescheduleRef = { current: null as ((routineId: string) => void) | null };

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

/** Whether the model is known to refuse or mishandle tool calls (a local 9B without reliable tool-calling). */
export function toolCallingBad(bot: BotRecord, ref: string): { label: string; reason: string } | null {
  const v = backupVerdict(bot.userId, ref);
  if (v && !v.ok && !v.tools) return { label: ref, reason: tr(users.localeOf(bot.userId), "it refuses tool calls (checked)") };
  if (v && v.ok && !v.tools) return { label: ref, reason: tr(users.localeOf(bot.userId), "it answered but cannot take tools (checked)") };
  if (knownBroken(bot.userId, ref)) return { label: ref, reason: tr(users.localeOf(bot.userId), "it is known broken") };
  return null;
}

/** Ensure a fresh tool-calling verdict exists before a tooled routine runs: warm-check in the background when stale. */
export async function ensureToolVerdict(user: { id: string }, ref: string): Promise<void> {
  if (!backupVerdict(user.id, ref)) { warmBackups(user as never, [ref]); }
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

/** scheduler.ts fireRoutine: true when this due run is skipped because its model is failing or cannot take tools. */
export function skipForFailingModel(r: RoutineRecord, bot: BotRecord, byHand: boolean): boolean {
  if (byHand || r.trigger !== "cron" || automationOf(r.id).mode !== "ai") return false;
  const ref = botModelRef(bot);
  const user = users.byId(bot.userId);
  // A tooled routine never runs on a model without a fresh tool-calling verdict: the first due run waits for the
  // background check (next due time knows), so a local 9B without reliable tools cannot run tools silently even once.
  if (user && !backupVerdict(user.id, ref)) {
    // No fresh tool-calling verdict: skip this due slot, check in the background and let the next slot decide.
    void ensureToolVerdict(user, ref).then(() => { try { rescheduleRef.current?.(r.id); } catch { /* routine gone meanwhile */ } }).catch(() => undefined);
    runs.skipped(r.id, "The model's tool-calling is being checked: skipped this slot; the next scheduled run decides.");
    return true;
  }
  const sick = failingModel(bot) ?? toolCallingBad(bot, ref);
  if (!sick) {
    if (r.failures > 0 && user && !cachedHealth(bot.userId, ref)) void checkModel(user, ref).catch(() => undefined);
    return false;
  }
  runs.skipped(r.id, `The model ${sick.label} cannot run this tooled routine: skipped. ${sick.reason}`);
  const t = Date.now();
  if ((lastNotice.get(bot.id) ?? 0) <= t - NOTICE_EVERY_MS) {
    lastNotice.set(bot.id, t);
    rows.append(bot, { kind: "notice", tone: "warn", text: tr(users.localeOf(bot.userId), "My scheduled routines are skipped for now: the model {model} cannot take tools ({reason}). Choose another model in Settings → Models, or give me a backup that takes tools; they start again on their own once it answers.", { model: sick.label, reason: sick.reason }), action: { kind: "settings", section: "models" } });
  }
  return true;
}
/** For tests. */
export const resetModelGuard = () => { lastNotice.clear(); lastDemoLog.clear(); };
