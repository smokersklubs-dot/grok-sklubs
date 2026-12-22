import { resolveModel } from "../llm/index.js";
import { lenientJson } from "../reviewprompt.js";
import { bots, clip, redactSecrets, rows } from "../store.js";
import { record } from "../usage.js"; import { recordCut } from "./cutcalls.js";
import { capHolds } from "../usagecaps.js";
import { tr } from "../i18n.js";
import { accountModels } from "./modelmodes.js";
import { isEngineRef } from "./engine.js";
import type { BotRecord } from "../store.js";
import type { BuiltinTool } from "./tools.js";

/**
 * « Deuxième avis » (our own code): the bot asks ANOTHER model the account already has (a server provider it may use, or
 * one of its own providers: modelmodes.ts accountModels, never a model it does not have, never a subscription tool, never
 * the bot's own model) the same question, with the bot's own draft answer to compare. The other model answers and says in
 * one or two lines where it agrees or differs. It all goes into a side thread under one line of the main chat
 * (« Deuxième avis de … »), so the conversation stays clean, and back to the bot for its reply. One plain model call, no
 * tools; its cost is written to the account's usage like any call (usage.record). Vault values are masked before the
 * question leaves (store.ts redactSecrets), and a usage cap that stops the bot stops this too.
 */
const SYSTEM = "You give a second opinion. Answer the question yourself, briefly and accurately, then compare with the first answer you are shown. Reply with JSON only: {\"answer\": \"your answer\", \"agreement\": \"yes\" | \"partly\" | \"no\", \"differences\": \"one or two short sentences on what differs (empty when you agree)\"}. Write in the question's language.";

export function opinionModels(bot: Pick<BotRecord, "userId" | "model">): string[] {
  return accountModels(bot.userId).filter((ref) => ref !== bot.model && ref.slice(ref.indexOf(":") + 1) !== bot.model && !isEngineRef(ref) && !ref.startsWith("demo:"));
}

const AGREE_EN: Record<string, string> = { yes: "agrees", partly: "partly agrees", no: "disagrees" };

export const secondOpinionTools: BuiltinTool[] = [{
  spec: {
    name: "second_opinion",
    description: "Ask another AI model the user's account already has the same question, to check an important or uncertain answer. It answers in a side thread with a short comparison to your own answer; it costs one model call. Use it when the user asks for a second opinion, or before an answer that matters a lot.",
    inputSchema: { type: "object", properties: {
      question: { type: "string", description: "The question, complete (it does not see the conversation)" },
      my_answer: { type: "string", description: "Your own answer, to compare" },
      model: { type: "string", description: "Optional: which model (provider:model); by default another model of the account" },
    }, required: ["question", "my_answer"] },
  },
  activity: "thinking", label: "Asking for a second opinion",
  run: async (a, c) => {
    const loc = c.user.locale;
    const list = opinionModels(c.bot);
    if (!list.length) return { content: "No other model is set up on this account: a second opinion needs a second model (Settings → Models).", isError: true, summary: tr(loc, "no other model") };
    const ref = typeof a.model === "string" && a.model.trim() ? a.model.trim() : list[0];
    if (!list.includes(ref)) return { content: `“${clip(ref, 60)}” is not another model of this account. You can use: ${list.slice(0, 12).join(", ")}.`, isError: true };
    const held = capHolds(c.bot); if (held) return { content: "A usage cap stops this bot right now: no second opinion.", isError: true };
    const mask = (s: unknown) => redactSecrets(c.user.id, clip(String(s ?? ""), 6000));
    const { provider, model } = resolveModel(ref, c.user.id);
    const res = await provider.runTurn({ model, system: SYSTEM, tools: [], effort: "low", maxTokens: 2000, signal: AbortSignal.any([c.signal, AbortSignal.timeout(120_000)]), onCut: (cut) => recordCut(c.user.id, c.bot.id, cut),
      messages: [{ role: "user", content: [{ type: "text", text: `Question:\n${mask(a.question)}\n\nFirst answer:\n${mask(a.my_answer)}` }] }] });
    record(c.user.id, c.bot.id, res.model, res.usage);
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("").trim();
    const j = lenientJson(text) ?? {};
    const answer = clip(String(j.answer ?? text).trim(), 4000) || "—";
    const agreement = ["yes", "partly", "no"].includes(j.agreement) ? j.agreement as string : "partly";
    const differences = clip(String(j.differences ?? "").trim(), 400);
    const head = rows.append(bots.byId(c.bot.id) ?? c.bot, { kind: "message", role: "assistant", text: tr(loc, "Second opinion from {model}", { model: res.model }) }, 0);
    rows.append(c.bot, { kind: "message", role: "assistant", text: answer }, head.seq);
    rows.append(c.bot, { kind: "message", role: "assistant", text: `${tr(loc, "Comparison: {verdict}", { verdict: tr(loc, AGREE_EN[agreement]) })}${differences ? ` — ${differences}` : ""}` }, head.seq);
    return { content: `Second opinion from ${res.model} (${agreement === "yes" ? "agrees" : agreement === "partly" ? "partly agrees" : "disagrees"}; it is in a side thread of the chat):\n${answer}${differences ? `\nDifferences: ${differences}` : ""}\n(agreement: ${agreement}) Tell the user in a line or two what this changes, if anything.`, summary: tr(loc, "second opinion: {model}", { model: res.model }) };
  },
}];
