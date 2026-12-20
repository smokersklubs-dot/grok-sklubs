import { QWEN_PRIVATE_ID } from "../llm/index.js";
import type { Turn } from "./loop.js";
import { prepareAnswer } from "./answerdraft.js";
import { prepareMemory } from "./memoryproof.js";
import { requestedPages, trackPages } from "./navigation.js";
import { randomUUID } from "node:crypto";
import type { Trigger } from "./turn-request.js";
import { tr } from "../i18n.js";
import type { ToolUseBlock, ToolResultBlock } from "../llm/index.js";
import { amethystDraft } from "../studiotechniques.js";
import { pageAddress } from "../researchevidence.js";
import { screen } from "../pastedsecrets.js";

// No free-form suffix: CPU dispatch is limited to the exact URLs in this command.
export function cpuPageBatch(trigger: Trigger): ToolUseBlock[] {
  const links = requestedPages(trigger);
  if (trigger.kind !== "user" || links.length < 2) return [];
  const rest = trigger.text.trim().replace(/^.*?(?=https:\/\/)/iu, "").replace(/https:\/\/[^\s,;|]+/giu, "");
  if (!/^(?:\s|[,;|.]|\bet\b|\band\b)*$/iu.test(rest)) return [];
  return links.map(url => ({ type: "tool_use", id: "page_" + randomUUID(), name: "web_fetch", input: { url } }));
}

/** Only an explicit, direct request can propose a report or a private video draft.
 * Never extract commands from the transcript or model output. The regular validator,
 * tool policy, approvals, audit log and account limits still apply. */
export function directCpuCommand(trigger: Trigger): ToolUseBlock | undefined {
  if (trigger.kind !== "user" || trigger.channel || trigger.api ||
      trigger.member || trigger.goal || trigger.skill || trigger.voice || trigger.attachments?.length) return;
  // Parse only the direct public request. Network policy and tool approvals still apply.
  const text = trigger.text.trim();
  const url = /^(ouvre|lis|résume|resume|analyse|open|read|summarize)(?: (?:cette page|ce lien|ce site|this page|this link))?\s*:?\s+(https:\/\/[^\s]{1,2048})$/iu.exec(text);
  // Recovery may re-read one public URL only before any recorded action.
  // Never replay browser interactions, searches, creation or quota continuations.
  if (trigger.continuation && (trigger.continuation !== "restart" || !url || /^(?:ouvre|open)$/i.test(url[1]))) return;
  if (url && pageAddress(url[2]) && !screen(url[2], "fr").secrets.length) {
    const open = /^(?:ouvre|open)$/i.test(url[1]);
    return { type: "tool_use", id: "page_" + randomUUID(), name: open ? "browser_open" : "web_fetch",
      input: open ? { url: url[2], new_tab: true } : { url: url[2] } };
  }
  if (trigger.continuation) return;
  const query = /^(?:(?:cherche|recherche|trouve) (?:sur (?:le web|internet)|en ligne)|search (?:the web|online)(?: for)?)\s*:?\s+(.{3,240})$/iu.exec(text)?.[1]?.trim();
  if (query && query.length >= 3 && !/[@:/\\<>{}\[\]\x00-\x1f]|\b[\w.-]+\.[a-z]{2,}\b/iu.test(query) && !screen(query, "fr").secrets.length)
    return { type: "tool_use", id: "search_" + randomUUID(), name: "search_web", input: { query, allow_paid: false } };
  const read = /^(?:lis (?:cette page|ces pages)|read (?:this page|these pages))[ \t]*:[ \t]*(.{1,4096})$/iu.exec(trigger.text.trim());
  if (read) {
    const [subject, ...urls] = read[1].split("|").map(part => part.trim());
    if (subject.length < 3 || subject.length > 350 || /[@:/\\<>{}\[\]\x00-\x1f]/u.test(subject) ||
        !urls.length || urls.length > 6 || urls.some(u => !pageAddress(u)) || screen(read[1], "fr").secrets.length) return;
    return { type: "tool_use", id: "research_" + randomUUID(), name: "deep_research_start",
      input: { subject, plan: [subject], seeds: urls, mode: "pages" } };
  }
  const video = /^(?:cr[ée]e (?:une? )?(?:vid[ée]o|clip) am[ée]thyste?|(?:create|make) (?:an? )?amethyst (?:video|short))[ \t]*:[ \t]*(.{1,2400})$/iu.exec(trigger.text.trim());
  if (video) {
    if (/[@:/\\<>{}\[\]\x00-\x1f]/u.test(video[1]) || screen(video[1], "fr").secrets.length) return;
    const input = amethystDraft(video[1]);
    return input && { type: "tool_use", id: "poster_" + randomUUID(), name: "video_studio_create", input };
  }
  const match = /^(?:recherche approfondie|deep research)[ \t]*:[ \t]*(.{3,350})$/iu.exec(trigger.text.trim());
  if (!match) return;
  const subject = match[1].trim();
  // No local paths, private URLs, credentials, substituted names or attachments.
  if (/[@:/\\<>{}\[\]\x00-\x1f]|(?:^|\s)[\w.-]+\.[a-z]{2,}\b/iu.test(subject) || screen(subject, "fr").secrets.length) return;
  const plan = subject.split("|").map(q => q.trim());
  if (plan.some(q => q.length < 3) || plan.length > 8 || new Set(plan).size !== plan.length) return;
  return { type: "tool_use", id: "research_" + randomUUID(), name: "deep_research_start", input: { subject, plan } };
}

/** A local handoff confirms only the recorded action. The video still needs
 * export and the research worker will publish its own findings separately. */
export function cpuReceipt(locale: string, command: { id: string; name: string }, results: ToolResultBlock[]) {
  if (results.length !== 1 || results[0].toolUseId !== command.id || results[0].isError) return;
  if (command.name === "video_studio_create")
    return tr(locale, "Your private montage is ready to edit in the Studio. Open it to export the MP4.");
  if (command.name === "deep_research_start")
    return tr(locale, "Research queued. Follow it in Deep research. The report will appear here.");
}

/** Keep the original application restrictions even when the model is text-only. */
export function prepareNativeCommand(turn: Turn, trigger: Trigger, eligible: boolean) {
  const { bot } = turn;
  prepareMemory(turn, trigger, eligible && !bot.parentId);
  if (eligible && !bot.parentId) prepareAnswer(turn, trigger);
  if (eligible && (!turn.tainted || trigger.continuation === "restart") && turn.origin === "user" && turn.modelRef.startsWith(QWEN_PRIVATE_ID + ":")) {
    const pages = cpuPageBatch(trigger);
    if (pages.length && turn.builtin.has("web_fetch") && !bot.disabledTools.includes("web")) {
      turn.cpuPages = pages;
      trackPages(turn, requestedPages(trigger));
    }
    const cmd = directCpuCommand(trigger);
    if (cmd && turn.builtin.has(cmd.name) && !bot.disabledTools.includes(cmd.name === "video_studio_create" ? "pages" : "web") &&
        !(cmd.name === "browser_open" && bot.disabledTools.includes("computer")))
      turn.cpuCommand = cmd;
  }
}

export function takeNativeCommand(turn: Turn, provider: string, initial: boolean) {
  const cmd = turn.cpuCommand;
  const cpu = provider === QWEN_PRIVATE_ID;
  const direct = initial && cmd && (cpu || cmd.name === "memory_save") &&
    turn.tools.some(t => t.name === cmd.name) ? cmd : undefined;
  const pages = initial && cpu && turn.tools.some(t => t.name === "web_fetch") ? turn.cpuPages : undefined;
  turn.cpuCommand = turn.cpuPages = undefined;
  return { direct, nativeCalls: pages ?? (direct ? [direct] : undefined) };
}
