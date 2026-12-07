/**
 * L68 — the frame of a routine's turn: nobody is watching, never stop on a question (note it and finish the rest), a
 * routine made of several steps ends with a Done / Blocked / Skipped list, and the report says what could not be
 * confirmed. The tool routine_fail ends the run as FAILED with its reason, so a routine that did 2 of its 3 steps is not
 * "successful". (CopilotKit, agent-skills, Nightly, OMB — ideas only, our own words.)
 *
 * L54 (rest) — "nothing new" posts nothing: a run that stays quiet (stay_quiet, no words) or answers only "nothing new"
 * leaves no message in the chat (routinethread.ts turns its placeholder into a quiet event line).
 * A short status report that only says nothing changed (« Aucun changement d'état depuis la dernière vérification… Rien
 * d'autre à faire. »), in any of the 7 languages, counts as "nothing new" too: a watch every 15 minutes must not fill the
 * chat with it. The report stays in the run's thread and log.
 */
import type { BuiltinTool } from "./tools.js";
import { LaneMap } from "./lanemap.js";
import { conversationLanguageOf } from "./nodguidance.js";
import { noteOwnReason } from "./stopreason.js";
import { languageName } from "../clientshared/locales.js";
import type { BotRecord } from "../store.js";

export const ROUTINE_FRAME = [
  "Nobody is watching this run: never stop to ask a question. If you need the user, write the question in your report and finish everything else you can.",
  "If the instruction has several steps, end with one line per step: \"Done:\", \"Blocked:\" (and why) or \"Skipped:\" (and why).",
  "End with a short report and, when there is any, a line \"Not confirmed:\" with what you could not check.",
  "If there is nothing new and nothing for the user, call stay_quiet: nothing is posted. A report that only says nothing changed since the last check counts as nothing new: do not write it, call stay_quiet.",
  "If the routine cannot be carried out, call routine_fail with the reason: the run then counts as failed, not done.",
  // R1: a tool listed only by name (tool_search's catalog) is loaded first, never looked for as a file on the computer.
  "A tool listed only by name must be loaded with tool_search first; never search the computer's files for a tool.",
].join(" ");

/**
 * The opening of a routine run's first message (turn-request.ts). R3: it ends with the language of the report — the
 * conversation's language (the user's latest clear message), else the account language — so a routine does not answer
 * in English because its instruction or the frame is in English.
 */
export const routineOpening = (name: string, language?: string) =>
  `[Your routine "${name}" is running now. ${ROUTINE_FRAME} Carry it out:]${language ? ` Write your report in ${language}.` : ""}`;

/** The language a routine's report is written in (English name, for the model): the conversation's, else the account's. */
export const routineLanguage = (bot: Pick<BotRecord, "id" | "generation">, accountLocale: string): string =>
  languageName(conversationLanguageOf(bot) ?? accountLocale);

/** For triggerMessage's call sites (loop.ts): the report language of a routine trigger, nothing for any other trigger. */
export const reportLanguageFor = (kind: string, bot: Pick<BotRecord, "id" | "generation">, accountLocale: string): string | undefined =>
  (kind === "routine" ? routineLanguage(bot, accountLocale) : undefined);

/** Phrases of a report that says nothing changed (fr, en, de, es, it, pt, zh). */
const NO_CHANGE = /(aucun changement|pas de changement|aucune modification|rien de neuf|rien de nouveau|rien à signaler|rien a signaler|inchangée?s?(?!\p{L})|rien d'autres? à faire|no changes?(?!\p{L})|nothing new|nothing to report|nothing (?:else )?to do|unchanged|no news|keine (?:änderung|veränderung|neuigkeiten)|nichts neues|unverändert|sin cambios|ningún cambio|nada nuevo|nada que (?:informar|reportar)|nessun cambiamento|nessuna modifica|niente di nuovo|nulla di nuovo|invariat[oaie]|nulla da segnalare|sem (?:alterações|mudanças|novidades)|nenhuma (?:alteração|mudança)|nada de novo|nada a relatar|没有变化|无变化|暂无变化|没有新|无新)/u;
/** Words that mean the report carries something after all: an exception, a problem, a question. */
const SOMETHING = /(\?|？|(?<!\p{L})(?:sauf|cependant|toutefois|attention|urgent|erreur|échec|bloqué|except|however|warning|error|failed|blocked|außer|jedoch|fehler|excepto|sin embargo|tranne|tuttavia|errore|exceto|porém|erro)(?!\p{L})|除了|错误|失败)/iu;
const QUIET_REPORT_MAX = 700;

/** A reply that only says there is nothing new, or a short report that nothing changed: treated like stay_quiet. */
export function saysNothingNew(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[.!…\s]+$/u, "").replace(/\s+/g, " ");
  if (!t) return false;
  if (t.length <= 40 && /^(rien de neuf|rien de nouveau|rien à signaler|rien a signaler|nothing new|nothing to report|no news)( pour l'instant| aujourd'hui| today| for now)?$/.test(t)) return true;
  return t.length <= QUIET_REPORT_MAX && NO_CHANGE.test(t) && !SOMETHING.test(t);
}

/** Reasons given by routine_fail, per running lane ("bot" or "bot~thread"). */
const failures = new LaneMap<string>();

/** The reason routine_fail gave in this bot's running turn (taken once), or "". */
export function takeRoutineFailure(botId: string): string {
  const own = failures.get(botId);
  if (own) { failures.delete(botId); return own; }
  // A subscription engine calls the tool from outside the turn's own async context (its MCP request): any lane of the bot.
  const other = failures.lanesOf(botId)[0];
  if (other) { failures.delete(other[0]); return other[2]; }
  return "";
}

export const routineFrameTools: BuiltinTool[] = [{
  spec: {
    name: "routine_fail",
    description: "Only during a routine run: end it as FAILED, with the reason (what could not be done and why). Use it when the routine's work could not be carried out, even partly done, instead of reporting a success.",
    inputSchema: { type: "object", properties: { reason: { type: "string", description: "What could not be done and why, in one or two sentences" } }, required: ["reason"] },
  },
  activity: "planning", label: "Routine failed", group: "routines",
  run: async (a, c) => {
    if (c.origin !== "routine") return { content: "routine_fail is only for a routine run. Say plainly what went wrong instead.", isError: true };
    const reason = String(a.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!reason) return { content: "Give the reason.", isError: true };
    failures.set(c.bot.id, reason); noteOwnReason(reason); // shown as the bot wrote it (stopreason.ts)
    return { content: "Noted: this run will be recorded as failed with that reason. Finish with a short report of what was done and what was not.", summary: reason.slice(0, 80) };
  },
}];
