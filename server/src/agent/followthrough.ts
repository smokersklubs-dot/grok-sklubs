import { alreadyRead, remainingPages } from "./navigation.js";
import type { Turn } from "./loop.js";
import type { EngineStep } from "./engine.js";
import { bots, rows } from "../store.js";
import { overBudget } from "../usage.js";
import { blockingCap, caps, turnAttended } from "../usagecaps.js";
import { pauses } from "../pauses.js";
import { activeScope, overCheckpoint } from "./spend.js";
import { gracefulStopping } from "./restartguard.js";
import { planModeOn } from "./planmode.js";
import { endsOnPromise } from "./promises.js";

// A final message can be an interim announcement. Never infer permission from
// the announcement. Continue only the same session, within the original timer.
const reads = new Set(["Read", "Glob", "Grep", "WebSearch", "WebFetch", "web_search", "skill_read", "guide_read", "memory_search", "page_read"]);
export function waitingOrBlocked(reply: string): boolean {
  return /[?？]|(?<![\p{L}\d])(?:si|if|unless|approval|permission|autorisation|accord|blocked|denied|refus[ée]e?|bloqu[ée]e?|besoin|need|attends|waiting|tomorrow|demain|stop|arrêt[ée]e?)(?![\p{L}\d])/iu.test(reply);
}

export function unfinishedReply(text: string, worked: boolean): boolean {
  const reply = text.trim();
  return reply.length > 0 && reply.length <= 420 && !waitingOrBlocked(reply) &&
    endsOnPromise(reply, { workedThisTurn: worked });
}

export function canFollowThrough(turn: Turn, steps: EngineStep[]): boolean {
  const { bot, user } = turn;
  if (turn.signal.aborted || turn.waitsUser || turn.loopStop || turn.goalId || turn.missingReport ||
      turn.engineCaller || turn.ask || bot.parentId || gracefulStopping() ||
      !(turn.origin === "user" || turn.origin === "routine" || turn.scheduledWork)) return false;
  const current = bots.byId(bot.id);
  if (!current || current.generation !== turn.generation || current.model !== bot.model || pauses.of(current) ||
      planModeOn(bot.id, turn.thread) !== null || overBudget(user.id) ||
      (caps.any(user.id) && blockingCap(current, turnAttended(bot.id)))) return false;
  const scope = activeScope(bot.id);
  if (scope && overCheckpoint(bot, scope)) return false;
  // Never run an approval, command, write, uncertain result or external connector twice.
  return steps.every(step => {
    if (!step.done || step.waited || turn.remote.has(step.name)) return false;
    const body = rows.get(bot.id, turn.generation, step.seq)?.body;
    if (body?.kind !== "step" || body.status !== "done") return false;
    if (step.name !== "browser_open") return reads.has(step.name);
    // Only a successful native browser visit followed by an actual read of
    // this requested page can precede work on a different, still missing URL.
    return step.claimed && step.declared?.status === "done" && remainingPages(turn).length > 0 &&
      alreadyRead(turn, body.args?.url);
  });
}

export const finishWorkPrompt = "Continue the same request in this session. You stopped before the result. Check existing work first. Complete the remaining authorized steps now using available tools, including your browser for missing public facts. Never repeat an action, assume consent, or bypass a pending decision. If blocked, explain what you tried and the exact missing decision. Return the verified result and what remains, in the user's language.";
