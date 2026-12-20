import { byLocale } from "../lang/index.js";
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
  if (result.stopReason === "end" && format.accepts(text)) {
    if (!result.content.some(b => b.type === "text" && b.text)) result.content.push({ type: "text", text });
    return false;
  }
  if (mayRetry && !turn.signal.aborted && result.stopReason === "end" && !result.sources?.length &&
      turn.modelRef.startsWith(QWEN_PRIVATE_ID + ":") && !turn.toolsRun) {
    drafts.set(turn, { accepts: format.accepts, instruction: "The previous draft did not match the requested format. " +
      format.instruction + " Check the line count and uniqueness silently before answering. Reply only with the corrected list." });
    return true;
  }
  const message = byLocale(turn.user.locale, {
    fr: "Je n’ai pas réussi à produire la liste au format demandé.",
    en: "I couldn’t produce the list in the requested format.",
    es: "No he podido preparar la lista en el formato solicitado.",
    de: "Ich konnte die Liste nicht im gewünschten Format erstellen.",
    it: "Non sono riuscito a preparare l’elenco nel formato richiesto.",
    pt: "Não consegui gerar a lista no formato solicitado.",
    zh: "我未能按要求的格式生成列表。", ja: "指定された形式でリストを作成できませんでした。",
    ar: "لم أتمكن من إعداد القائمة بالتنسيق المطلوب.", hi: "मैं अनुरोधित प्रारूप में सूची नहीं बना पाया।",
  });
  result.content = [{ type: "text", text: message }];
  result.stopReason = "end";
  return false;
}
