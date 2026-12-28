import { tr } from "../i18n.js";
import { clip, now, rows, users, type BotRecord } from "../store.js";

/**
 * Learning failures (sweep MEM0 « Écarts n° 7 »). After LEARN_FAIL_NOTICE failed passes in a row for one bot (a model
 * error, a missing key…) — or as soon as the model's answers were unreadable LEARN_UNREADABLE_LIMIT times in a row
 * (memory.ts) — one line goes to the server log, at most once per bot per NOTICE_EVERY_MS. Nothing is shown in the chat
 * since 22/12/2026: it does not block the owner's work (AGENTS.md rule 0, docs/intelligence/FIN03-CARTES-NON-DEMANDEES.md);
 * a missing or refused model shows anyway as a failure card on the next reply. A pass that works resets the count.
 */
export const LEARN_FAIL_NOTICE = 3;
export const NOTICE_EVERY_MS = 24 * 3600_000;

const fails = new Map<string, number>();
const noticed = new Map<string, number>();

/**
 * What failed, in a few words for the owner, in their language (audit 16: never the provider's raw English error, such as
 * "No model provider is configured. Add ANTHROPIC_API_KEY…"). The raw error only goes to the server console.
 */
function why(err: unknown, locale: string): string {
  if (err === "unreadable") return tr(locale, "unreadable answers from the AI");
  const m = String((err as Error)?.message ?? err ?? "").replace(/\s+/g, " ").trim();
  if (/no model provider|_API_KEY|no (ai )?model (is )?(configured|connected)/i.test(m)) return tr(locale, "no AI model is connected: connect one in Settings → Models");
  if (/\b(401|403)\b|unauthori[sz]ed|invalid[^.]{0,20}key|authentication/i.test(m)) return tr(locale, "the AI model refused its key: check it in Settings → Models");
  if (/\b429\b|rate.?limit|quota|usage limit|credit|billing/i.test(m)) return tr(locale, "the AI model's limit or credit was reached");
  if (/timed? ?out|ECONN|ENOTFOUND|network|fetch failed|\b50[234]\b|overloaded|unavailable/i.test(m)) return tr(locale, "the AI model could not be reached");
  if (m) console.error("[learn]", clip(m.replace(/(sk|key|token)[-_][A-Za-z0-9_-]{8,}/gi, "…"), 300));
  return tr(locale, "an error from the AI model");
}

/** A failed pass. Returns true when the notice was posted. */
export function learnFailed(bot: Pick<BotRecord, "id" | "userId" | "kind" | "generation">, err: unknown, at = now()): boolean {
  const n = err === "unreadable" ? LEARN_FAIL_NOTICE : (fails.get(bot.id) ?? 0) + 1;
  fails.set(bot.id, n);
  if (n < LEARN_FAIL_NOTICE || bot.kind !== "agent") return false;
  if ((noticed.get(bot.id) ?? 0) > at - NOTICE_EVERY_MS) return false;
  noticed.set(bot.id, at);
  console.warn(`[learn ${bot.id}] ${n} failed learning passes in a row: ${why(err, "en")}`); // the log only, never the chat
  return true;
}

/** A pass that worked: the count starts again. */
export function learnWorked(botId: string) { fails.delete(botId); }
/** Tests. */
export function resetLearnFails() { fails.clear(); noticed.clear(); }
