import type { Context, Hono } from "hono";
import { q } from "./db.js";
import { emit } from "./bus.js";
import { tr } from "./i18n.js";
import { fold, tokenize } from "./agent/recall.js";
import { routineOptions } from "./routineoptions.js";
import { routines, runs, type RoutineRecord } from "./routines.js";
import { bots, now, users, type UserRecord } from "./store.js";

/**
 * Routine conditions over time (sweep NOODLE / OPENCLAW / DS-BOT « conditions dans le temps »; ideas from Noodle and
 * noah-agent, our own code). A routine's plain-language condition (routineoptions.ts) that is about TIME is checked on
 * the server's own records, without any model call:
 *
 *   « si dupont@client.fr n'a pas répondu depuis 3 jours » / "if Acme has not replied in 3 days"      → kind "no_reply"
 *       met when the last message received FROM them (the bots' own mailbox, inbound_mail; any chat message whose
 *       origin is them: an email, a channel) is older than N days, or there is none.
 *   « aucune nouvelle commande depuis lundi » / "no new invoice since 2026-11-20" / « … depuis 2 jours » /
 *   « … depuis la dernière fois »                                                                          → "nothing_new"
 *       met when nothing received since then (mail subject or text, a chat message from outside) holds the words.
 *
 * A condition that is not of these shapes is left to the model check (agent/routinecondition.ts), as before. Hooks: a
 * scheduled run (scheduler.ts dueRoutine) and a run woken by a new item (routinecondition.ts conditionGate) are skipped
 * with the reason when the condition is not met — recorded in the run log, no turn, no cost.
 *
 *   GET /routines/:id/state-check → { check, met, why } : what the server understood, and how it stands right now.
 */
export type StateCheck =
  | { kind: "no_reply"; who: string; days: number }
  | { kind: "nothing_new"; what: string; since: { days?: number; day?: string; weekday?: number; lastRun?: true } };

const DAY = 86400_000;
const WEEKDAYS: Record<string, number> = { dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6, sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
/** Words that only say "a message", not what it is about. */
const GENERIC = new Set(["message", "mail", "email", "e-mail", "courriel", "nouvelle", "nouveau", "new", "reponse", "reply", "answer"].map((w) => tokenize(w)[0] ?? w));

type Since = Extract<StateCheck, { kind: "nothing_new" }>["since"];
function sinceOf(raw: string): Since | null {
  const t = raw.trim().replace(/[.!?]+$/, "");
  let m = /^(\d{1,3})\s*(?:jours?|days?|j)\b/.exec(t);
  if (m) return { days: Math.max(1, Number(m[1])) };
  m = /^(\d{1,2})\s*(?:semaines?|weeks?)\b/.exec(t);
  if (m) return { days: 7 * Math.max(1, Number(m[1])) };
  if (/^(?:hier|yesterday)\b/.test(t)) return { days: 1 };
  if (/^(?:une semaine|a week|one week)\b/.test(t)) return { days: 7 };
  m = /^(\d{4}-\d{2}-\d{2})\b/.exec(t);
  if (m) return { day: m[1] };
  m = /^(?:le |last |)\s*(dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(t);
  if (m) return { weekday: WEEKDAYS[m[1]] };
  if (/^(?:la derniere fois|le dernier passage|the last run|last time|the last time)\b/.test(t)) return { lastRun: true };
  return null;
}

/** What a condition means as a check over time, or null (then it is not one: the model check stays). */
export function parseStateCondition(text: string): StateCheck | null {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.length > 500) return null;
  const f = fold(raw).replace(/[’ʼ]/g, "'");
  let m = /^(?:(?:seulement |only )?(?:si|if|when|quand|lorsque)\s+)?(.+?)\s+(?:n'a pas|n'ont pas|ne m'a pas|has not|hasn't|have not|haven't|did not|didn't)\s+(?:encore\s+)?(?:repondu|ecrit|replied|answered|written|write|reply)\b.*?\b(?:depuis|in|for|within)\s+(\d{1,3})\s*(?:jours?|days?|j)\b/.exec(f);
  if (m) {
    const email = EMAIL.exec(raw)?.[0];
    const who = email ?? m[1].replace(/^(?:le |la |les |l'|mon |ma |the |my |our |notre )/, "").replace(/^(?:client|cliente|customer|contact)\s+/, "").trim();
    return who.length >= 2 ? { kind: "no_reply", who: email ? who.toLowerCase() : who, days: Math.max(1, Number(m[2])) } : null;
  }
  m = /^(?:(?:seulement |only )?(?:si|if|when|quand|lorsque)\s+)?(?:il n'y a\s+)?(?:aucune?|pas de|pas d'|rien de|no|nothing)\s+(?:nouvel(?:le)?s?|nouveaux?|new)\s+(.+?)\s+(?:depuis|since|in the last|for)\s+(.+)$/.exec(f);
  if (m) {
    const since = sinceOf(m[2]);
    const what = m[1].trim();
    return since && what ? { kind: "nothing_new", what, since } : null;
  }
  return null;
}


/** A condition that advances with time, even when inputs stay unchanged. */
export function hasTimedStateCondition(routineId: string): boolean {
  try { return parseStateCondition(routineOptions(routineId).condition) !== null; }
  catch { return true; } // a read failure must never allow an input-only skip
}
/** The time a "since" means, at `at` (ms). */
export function sinceMs(s: Since, r: Pick<RoutineRecord, "lastRunAt" | "createdAt">, at = now()): number {
  if (s.days) return at - s.days * DAY;
  if (s.day) return Date.parse(`${s.day}T00:00:00Z`);
  if (s.lastRun) return r.lastRunAt ?? r.createdAt;
  if (s.weekday !== undefined) {
    const d = new Date(at); d.setUTCHours(0, 0, 0, 0);
    let back = (d.getUTCDay() - s.weekday + 7) % 7; if (back === 0) back = 7;
    return d.getTime() - back * DAY;
  }
  return at;
}

interface Received { at: number; from: string; text: string }
/** What the account received since `since`: mail of its bots' own mailboxes and chat messages from outside (an email, a channel). */
function receivedSince(userId: string, since: number): Received[] {
  const mail = q.all<{ received_at: number; from_addr: string; subject: string; text: string }>(
    "SELECT m.received_at, m.from_addr, m.subject, m.text FROM inbound_mail m JOIN bots b ON b.id = m.bot_id WHERE b.user_id = ? AND m.received_at >= ? AND m.status != 'spam' ORDER BY m.received_at DESC LIMIT 2000", userId, since)
    .map((r) => ({ at: r.received_at, from: r.from_addr, text: `${r.subject}\n${r.text.slice(0, 4000)}` }));
  const chat = q.all<{ created_at: number; body: string }>(
    `SELECT r.created_at, r.body FROM rows r JOIN bots b ON b.id = r.bot_id WHERE b.user_id = ? AND r.created_at >= ? AND r.kind = 'message'
       AND json_extract(r.body, '$.role') = 'user' AND json_extract(r.body, '$.origin.kind') IN ('email', 'member', 'webhook', 'api') ORDER BY r.created_at DESC LIMIT 2000`, userId, since)
    .map((r) => { const b = JSON.parse(r.body); return { at: r.created_at, from: `${b.origin?.name ?? ""} ${b.origin?.id ?? ""}`, text: String(b.text ?? "").slice(0, 4000) }; });
  return [...mail, ...chat].sort((a, b) => b.at - a.at);
}

const fromMatches = (from: string, who: string) => fold(from).includes(fold(who));
const holds = (text: string, words: string[]) => { const t = new Set(tokenize(text)); return words.every((w) => t.has(w)); };
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** Whether the check holds now, with a short reason in the owner's language. */
export function evaluateState(check: StateCheck, r: Pick<RoutineRecord, "lastRunAt" | "createdAt">, userId: string, at = now()): { met: boolean; why: string } {
  const loc = users.localeOf(userId);
  if (check.kind === "no_reply") {
    const last = receivedSince(userId, 0).find((x) => fromMatches(x.from, check.who));
    if (!last) return { met: true, why: tr(loc, "nothing received from {who}", { who: check.who }) };
    const days = Math.floor((at - last.at) / DAY);
    return days >= check.days
      ? { met: true, why: tr(loc, "last message from {who} on {day} ({n} days ago)", { who: check.who, day: dayOf(last.at), n: days }) }
      : { met: false, why: tr(loc, "{who} wrote on {day}", { who: check.who, day: dayOf(last.at) }) };
  }
  const since = sinceMs(check.since, r, at);
  const words = tokenize(check.what).filter((w) => !GENERIC.has(w));
  const found = receivedSince(userId, since).filter((x) => !words.length || holds(x.text, words));
  return found.length
    ? { met: false, why: tr(loc, "{n} new since {day}", { n: found.length, day: dayOf(since) }) }
    : { met: true, why: tr(loc, "nothing new since {day}", { day: dayOf(since) }) };
}

/** The state verdict for a routine, or null when its condition is not a check over time. */
export function stateVerdict(r: RoutineRecord, at = now()): { met: boolean; why: string } | null {
  const check = parseStateCondition(routineOptions(r.id).condition);
  const bot = check ? bots.byId(r.botId) : null;
  return check && bot ? evaluateState(check, r, bot.userId, at) : null;
}

/** True when the run may happen (no condition over time, or it is met); false: recorded as skipped with the reason. */
export function stateGate(r: RoutineRecord, at = now()): boolean {
  let v: { met: boolean; why: string } | null = null;
  try { v = stateVerdict(r, at); } catch (err) { console.error("[routine state]", (err as Error).message); return true; } // cannot tell: the run happens
  if (!v || v.met) return true;
  const bot = bots.byId(r.botId);
  runs.skipped(r.id, tr(bot ? users.localeOf(bot.userId) : undefined, "Condition not met: {why}", { why: v.why }));
  if (bot) emit(bot.userId, { type: "routines", botId: bot.id });
  return false;
}

export function registerRoutineStateRoutes(api: Hono<any>) {
  api.get("/routines/:id/state-check", (c: Context) => {
    const u = c.get("user") as UserRecord;
    const r = routines.owned(u.id, c.req.param("id") ?? "");
    if (!r) return c.json({ error: tr(u.locale, "That routine does not exist.") }, 404);
    const check = parseStateCondition(routineOptions(r.id).condition);
    const v = check ? evaluateState(check, r, u.id) : null;
    return c.json({ check, met: v?.met ?? null, why: v?.why ?? null });
  });
}
