import { QWEN_PRIVATE_ID, type TurnResult } from "../llm/index.js";
import type { Turn } from "./loop.js";
import type { Trigger } from "./turn-request.js";
import { answerFormat, type AnswerFormat } from "./answerformat.js";

const drafts = new WeakMap<Turn, AnswerFormat>();
export const pendingAnswer = (turn: Turn) => drafts.get(turn);

export function prepareAnswer(turn: Turn, trigger: Trigger) {
  if (trigger.kind !== "user" || trigger.attachments?.length || trigger.skill || trigger.workshop ||
      trigger.goal || trigger.member || trigger.voice || trigger.continuation || trigger.channel) return;
  const format = answerFormat(trigger.text);
  if (format) drafts.set(turn, format);
}

// Only the first text response of an explicit formatting request is held. A correction cannot
// replay a tool or switch providers. Actual token use was accounted for before entering this method.
export function reviewDraft(turn: Turn, result: TurnResult, streamed: string, mayRetry: boolean): boolean {
  const format = drafts.get(turn);
  if (!format) return false;
  drafts.delete(turn);
  const text = result.content.flatMap(b => b.type === "text" ? [b.text] : []).join("\n") || streamed;
  if (!text || result.content.some(b => b.type === "tool_use") || result.stopReason === "refusal") return false;
  if (mayRetry && !turn.signal.aborted && result.stopReason === "end" && !format.accepts(text) && !result.sources?.length &&
      turn.modelRef.startsWith(QWEN_PRIVATE_ID + ":") && !turn.toolsRun) {
    drafts.set(turn, { accepts: format.accepts, instruction: "The previous draft did not match the requested format. " +
      format.instruction + " Check the line count and uniqueness silently before answering. Reply only with the corrected list." });
    return true;
  }
  // Right format, or no try left: the answer is paid for, it is shown as the model wrote it and never replaced by an error.
  if (!result.content.some(b => b.type === "text" && b.text)) result.content.push({ type: "text", text });
  return false;
}
