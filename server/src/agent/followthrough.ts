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
export function unfinishedReply(text: string, worked: boolean): boolean {
  const reply = text.trim();
  return reply.length > 0 && reply.length <= 420 && !/[?？]/.test(reply) &&
    !/\b(?:si|if|unless|approval|autorisation|accord|blocked|bloqu[ée]|besoin|need|attends|waiting|tomorrow|demain)\b/iu.test(reply) &&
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
    if (!step.done || !reads.has(step.name) || turn.remote.has(step.name)) return false;
    const body = rows.get(bot.id, turn.generation, step.seq)?.body;
    return body?.kind === "step" && body.status === "done";
  });
}

export const finishWorkPrompt = "Continue the same request in this session. You stopped before the result. Check existing work first. Complete the remaining authorized steps now using available tools, including your browser for missing public facts. Never repeat an action, assume consent, or bypass a pending decision. If blocked, explain what you tried and the exact missing decision. Return the verified result and what remains, in the user's language.";
