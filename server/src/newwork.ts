/**
 * CopilotKit l. 94 — one « Nouvelle routine » screen that picks by itself between a routine, a goal and a check-in from
 * four plain questions (our own code; the idea from CopilotKit / OpenBot's four-part screen, behaviour only):
 *
 *   what   — what the bot should do, in the owner's words;
 *   start  — "time" (at set times), "event" (when something happens: an email, a page that changes…), "now" (now);
 *   does   — "act" (it does the work) or "warn" (it only looks and tells me);
 *   until  — "always" (every time) or "done" (until the result is reached).
 *
 * The choice: only warns → check-in (agent/nudges.ts, the main bot's proactive check-ins, `checkins_set`);
 * until a result is reached → goal (goal mode: rounds until the objective is met, agent/goals.ts);
 * otherwise (at set times or on an event, every time) → routine (`routine_create`, its own thread, 15-minute floor).
 * Missing answers are guessed from the words of `what` (« chaque », « tous les », « every », « jusqu'à », « préviens-moi »…).
 *
 * Creating sends ONE message to the bot, written by the server from the answers, in its main chat: the bot sets the
 * routine or the check-in up with its own tools (every approval and the routine floor apply as usual), and a goal starts
 * in goal mode. Nothing is created behind the owner's back: the message is in the chat.
 *
 *   POST /bots/:id/new-work/preview { what, start?, does?, until? } → { kind, reason }
 *   POST /bots/:id/new-work         same → { kind }
 */
import type { Context, Hono } from "hono";
import { submitUserMessage } from "./agent/loop.js";
import { routineLanguage } from "./agent/routineframe.js";
import { tr } from "./i18n.js";
import { body, fail } from "./routeinput.js";
import { audit, bots, clip, rows, type BotRecord, type UserRecord } from "./store.js";

export type WorkKind = "routine" | "goal" | "checkin";
export interface WorkAnswers { what: string; start?: "time" | "event" | "now"; does?: "act" | "warn"; until?: "always" | "done"; kind?: WorkKind }

const RECURRING = /\b(chaque|tous les|toutes les|every|each|daily|weekly|hourly|le matin|chaque matin|quotidien|hebdo|mensuel|monthly|à \d{1,2}h|at \d{1,2}(:\d\d)?\s?(am|pm)?)\b/i;
const EVENT = /\b(quand|lorsque|dès que|when|whenever|as soon as|si un|if a|nouvel e-?mail|new e-?mail|change|changes)\b/i;
const WARN = /\b(préviens|previens|avertis|alerte|signale|rappelle-moi|dis-moi si|tell me if|let me know|warn me|remind me|alert me|notify me)\b/i;
const UNTIL = /\b(jusqu'à ce que|jusqu’à ce que|jusqu'à|until|tant que|objectif|goal|atteindre|reach|finish|termine|trouve-moi|find me)\b/i;

/** The kind of work four answers describe, and why (an English key, translated when shown). */
export function classifyWork(a: WorkAnswers): { kind: WorkKind; reason: string } {
  const what = String(a.what ?? "");
  const does = a.does ?? (WARN.test(what) ? "warn" : "act");
  const until = a.until ?? (UNTIL.test(what) && !RECURRING.test(what) ? "done" : "always");
  const start = a.start ?? (RECURRING.test(what) ? "time" : EVENT.test(what) ? "event" : until === "done" ? "now" : "time");
  if (does === "warn" && start !== "event") return { kind: "checkin", reason: "It only looks and tells you: a check-in." };
  if (until === "done") return { kind: "goal", reason: "It works until the result is reached: a goal." };
  if (start === "now") return { kind: "goal", reason: "It starts now and ends when it is done: a goal." };
  return { kind: "routine", reason: start === "event" ? "It runs each time something happens: a routine." : "It runs again at set times: a routine." };
}

const clean = (b: Record<string, unknown>): WorkAnswers => ({
  what: clip(String(b.what ?? "").replace(/\s+/g, " ").trim(), 2000),
  start: b.start === "time" || b.start === "event" || b.start === "now" ? b.start : undefined,
  does: b.does === "act" || b.does === "warn" ? b.does : undefined,
  until: b.until === "always" || b.until === "done" ? b.until : undefined,
  kind: b.kind === "routine" || b.kind === "goal" || b.kind === "checkin" ? b.kind : undefined,
});

/** The message the bot receives for each kind (English: it is an instruction for the model). */
export function workMessage(kind: WorkKind, a: WorkAnswers, language?: string): string {
  // Prod audit P2: the bot answers in the user's language and names the routine in words, never by its id.
  const reply = language ? ` Answer me in ${language}; give it a short readable name in ${language} and never show me its id.` : "";
  const when = a.start === "event" ? " It should run each time the thing it watches happens." : a.start === "time" ? " It should run at set times." : "";
  if (kind === "routine") return `[New routine, from the « Nouvelle routine » screen] Set up a routine for this with routine_create (ask me only what you need, such as the time or the time zone, if it is not in my words): ${a.what}${when}${a.does === "warn" ? " It only tells me what it found; it changes nothing." : ""}${reply}`;
  if (kind === "checkin") return `[New check-in, from the « Nouvelle routine » screen] Set this up as a check-in that only looks and tells me, never acts (checkins_set if it fits, else a routine that only reports): ${a.what}${reply ? `\n${reply.trim()}` : ""}`;
  return a.what;
}

type Env = { Variables: { user: UserRecord } };
export function registerNewWorkRoutes(api: Hono<Env>) {
  const ownAgent = (c: Context<Env>): BotRecord => { const b = bots.owned(c.get("user").id, c.req.param("id") ?? ""); return b && b.kind === "agent" ? b : fail(404, tr(c.get("user").locale, "That bot does not exist.")); };
  api.post("/bots/:id/new-work/preview", async (c) => {
    ownAgent(c);
    const a = clean(await body(c));
    const k = classifyWork(a);
    return c.json({ kind: k.kind, reason: tr(c.get("user").locale, k.reason) });
  });
  api.post("/bots/:id/new-work", async (c) => {
    const bot = ownAgent(c);
    const user = c.get("user");
    const a = clean(await body(c));
    if (a.what.length < 3) fail(400, tr(user.locale, "Say in a few words what the bot should do."));
    // The owner may override the choice on the screen (kind); otherwise the server's choice.
    const kind: WorkKind = a.kind ?? classifyWork(a).kind;
    rows.append(bot, { kind: "message", role: "user", text: a.what }); // audit 13: the user's own words in the chat; the full instruction goes to the model only
    const text = workMessage(kind, a, routineLanguage(bot, user.locale));
    audit(user.id, "routine", `${bot.name}: new ${kind} from the « Nouvelle routine » screen`, bot.id);
    submitUserMessage(bot, text, false, [], undefined, 0, undefined, kind === "goal" ? a.what : undefined);
    return c.json({ kind });
  });
}
