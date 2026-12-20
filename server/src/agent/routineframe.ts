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
import { missionConfig } from "../routine-missions.js";
import { conversationLanguageOf } from "./nodguidance.js";
import { noteOwnReason } from "./stopreason.js";
import { languageName } from "../clientshared/locales.js";
import { stripLeakedReasoning } from "../llm/thinktags.js";
import type { BotRecord } from "../store.js";

export const ROUTINE_FRAME = [
  "Nobody is watching this run: never stop to ask a question. If you need the user, write the question in your report and finish everything else you can.",
  "If the instruction has several steps and you actually attempted them, end with one short line per attempted step: \"Done:\", \"Blocked:\" (and why) or \"Skipped:\" (and why) — in the user's language, client words only: no internal reasoning, no tool names, no system jargon.",
  "Write the report for the client: only what was done, what changed, and what they must decide. If nothing changed and nothing needs them, call stay_quiet and write nothing at all — no restating the last known state, no \"I will check again\" line. Mention what you could not confirm only when it changes what they must do now, in one short line.",
  "If there is nothing new and nothing for the user, call stay_quiet: nothing is posted. A report that only says nothing changed since the last check counts as nothing new: do not write it, call stay_quiet.",
  "If the routine cannot be carried out, call routine_fail with the reason: the run then counts as failed, not done.",
  // R1: a tool listed only by name (tool_search's catalog) is loaded first, never looked for as a file on the computer.
  "A tool listed only by name must be loaded with tool_search first; never search the computer's files for a tool.",
  "If the routine's purpose is now fulfilled for good (what it was waiting or asking for has happened, as in \"follow up until they answer\") so that running it again would be useless, call routine_goal_reached with what was achieved: the routine is paused and the user can turn it back on.",
  "If running it again can never work or would do harm (its source is gone for good, the same cause would fail every time), call routine_pause with the reason: it stops until the user turns it back on.",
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
const QUIET_SENTENCE = /^(?:(?:aucun changement(?: sur les autres commandes| d'état(?: depuis la dernière vérification)?)?|pas de changement|aucune modification|rien de neuf|rien de nouveau|rien [àa] signaler|état inchangé)(?: pour l'instant| aujourd'hui)?|(?:nothing new|nothing to report|no news|no changes?)(?: today| for now| since the last check)?|unverändert|keine änderung(?: seit der letzten prüfung)?|sin cambios(?: desde la última comprobación)?|nessun cambiamento(?: dall'ultimo controllo)?|sem (?:alterações|mudanças)(?: desde a última verificação)?|其他订单没有变化|(?:自上次检查以来)?没有变化|无变化)$/u;
const QUIET_TAIL = /^(?:rien d'autres? à faire(?: pour l'instant)?|nothing else to do|没有其他事项)$/u;
const normalizeQuietText = (s: string) => s.trim().toLowerCase().replace(/’/gu, "'").replace(/\s+/gu, " ").replace(/[.!…。！]+$/u, "");
export function saysNothingNew(text: string): boolean {
  const cleaned = stripLeakedReasoning(text);
  if (!cleaned) return Boolean(text.trim());
  if (QUIET_SENTENCE.test(normalizeQuietText(cleaned))) return true;
  const parts = cleaned.split(/[.。\n]/u).map(normalizeQuietText).filter(Boolean);
  return parts.length === 2 && QUIET_SENTENCE.test(parts[0]) && QUIET_TAIL.test(parts[1]);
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

/** L191: the mark that says a routine was paused because its goal was reached (the web shows it as done, not as an error). */
export const GOAL_REACHED_MARK = "✓ ";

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
}, {
  // L191 — « relance l'usine jusqu'à sa réponse »: a routine that stops by itself once its goal is reached. (Idea from
  // Hermes Agent; our own code.) It is paused, not deleted: the owner sees why and can turn it back on.
  spec: {
    name: "routine_goal_reached",
    description: "Only during a routine run: the routine's purpose is fulfilled for good (the answer it was chasing came, the thing it waited for happened), so further runs would be useless. Pauses the routine after this run, with what was achieved; the user can turn it back on. Never use it just because this run found nothing new.",
    inputSchema: { type: "object", properties: { achieved: { type: "string", description: "What was achieved, in one short sentence in the user's language" } }, required: ["achieved"] },
  },
  activity: "planning", label: "Routine goal reached", group: "routines",
  run: async (a, c) => {
    const routineId = c.origin === "routine" ? (c.turn as { ruleScope?: { routineId?: string } } | undefined)?.ruleScope?.routineId : undefined;
    if (!routineId) return { content: "routine_goal_reached is only for a routine run.", isError: true };
    const achieved = String(a.achieved ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    if (!achieved) return { content: "Say what was achieved.", isError: true };
    const [{ routines }, { unschedule }, { emit }, { audit }, { tr }] = await Promise.all([import("../routines.js"), import("../scheduler.js"), import("../bus.js"), import("../store.js"), import("../i18n.js")]);
    const r = routines.byId(routineId);
    if (!r || r.botId !== c.bot.id) return { content: "That routine is gone.", isError: true };
    if(missionConfig(r.id)?.mode==="continuous")return {content:"This is a permanent mission. A successful cycle does not finish it. Save the outcome and continue at the next scheduled cycle; the owner can stop it.",isError:true};
    if (r.trigger === "once") return { content: "This routine runs only once anyway: no need to stop it.", isError: true };
    routines.pauseFor(r.id, GOAL_REACHED_MARK + tr(c.user.locale, "Goal reached — paused: {what}", { what: achieved }));
    unschedule(r.id);
    audit(c.user.id, "routine", `${c.bot.name}: routine "${r.name}" paused, goal reached — ${achieved}`, c.bot.id);
    emit(c.user.id, { type: "routines", botId: c.bot.id });
    return { content: "Done: the routine is paused and will not run again until the user turns it back on. Say in your report, in one line, that its goal is reached and it stopped.", summary: achieved.slice(0, 80) };
  },
}, {
  // OBT-143: a run may pause its own routine when running it again is pointless or harmful (not « goal reached »:
  // routine_goal_reached above); the routine's line then says which run did it and why.
  spec: {
    name: "routine_pause",
    description: "Only during a routine run: pause this very routine, with the reason, when running it again can never work or would do harm (its source is gone for good, the same cause would fail every time). When its purpose is fulfilled, use routine_goal_reached instead. It no longer starts until the user turns it back on. This run still ends normally: finish with your report.",
    inputSchema: { type: "object", properties: { reason: { type: "string", description: "Why the routine should stop running, in one sentence" } }, required: ["reason"] },
  },
  activity: "planning", label: "Routine paused", group: "routines",
  run: async (a, c) => {
    const routineId = c.origin === "routine" ? (c.turn as { ruleScope?: { routineId?: string } } | undefined)?.ruleScope?.routineId : undefined;
    if (!routineId) return { content: "routine_pause is only for a routine run, and only pauses the routine that is running. To pause another routine, the user does it in the bot's settings.", isError: true };
    const reason = String(a.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!reason) return { content: "Give the reason.", isError: true };
    const [{ routines }, { unschedule }, { emit }, { audit }, { tr }] = await Promise.all([import("../routines.js"), import("../scheduler.js"), import("../bus.js"), import("../store.js"), import("../i18n.js")]);
    const r = routines.byId(routineId);
    if (!r || r.botId !== c.bot.id) return { content: "That routine is gone.", isError: true };
    const date = `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
    routines.pauseFor(r.id, tr(c.user.locale, "Paused by its own run of {date}: {reason}", { date, reason }));
    unschedule(r.id);
    audit(c.user.id, "routine", `${r.name}: paused by its own run (${reason})`, c.bot.id);
    emit(c.user.id, { type: "routines", botId: c.bot.id });
    return { content: `Done: the routine "${r.name}" is paused and will not start again until the user turns it back on. Say so in your report, with the reason.`, summary: reason.slice(0, 80) };
  },
}];
