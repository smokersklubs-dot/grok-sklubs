import { q } from "../db.js";
import { isValidTimezone, localParts, nextRun } from "../cron.js";
import type { ToolUseBlock } from "../llm/index.js";
import type { ToolOutput } from "./tools.js";

// Future personal commitments require a real scheduled job. A call placed now, a calendar
// search or a webhook registration is not a timer. Ignore quotations and examples.
const reminder = /\b(?:je (?:vais (?:te|vous) (?:le )?rappeler|(?:te|vous) (?:le )?rappellerai|(?:te|vous) ferai un rappel)|j['’]ai (?:bien )?(?:programm[ée]|planifi[ée]|mis|créé) (?:un |le |ce )?rappel|(?:le )?rappel (?:est )?(?:programm[ée]|planifi[ée])|i(?:['’]ll| will| am going to) remind you|i(?:['’]ve| have)? (?:scheduled|set) (?:a |the )?reminder|te recordaré|ti ricorderò|ich werde (?:dich|sie) erinnern|vou te lembrar)(?!\p{L})|我会提醒你|已设置提醒/iu;
export function claimsReminder(s: string): boolean {
  const words = s.replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\x60\n]*\x60|"[^"\n]*"|«[^«»\n]*»|“[^“”\n]*”/g, " ");
  return reminder.test(words.replace(/\s+/g, " "));
}

type Reminder = { id: string; bot: string; zone: string; trigger: string; run: number | null; cron: string };
const recorded = new WeakMap<object, Reminder[]>();

/** Keep ids for this reply only. The scheduler's existing tenant-bound record is authoritative. */
export function noteReminder(turn: object, call: ToolUseBlock, out: ToolOutput): void {
  if (out.isError || (call.name !== "routine_create" && call.name !== "routine_update")) return;
  const bot = (turn as { bot?: { id?: string } }).bot?.id;
  if (!bot) return;
  const a = call.input;
  let id: unknown = a.id;
  if (call.name === "routine_create") {
    if (typeof out.content !== "string") return;
    try { id = JSON.parse(out.content)?.id; } catch { return; }
  }
  if (typeof id !== "string" || !id) return;
  const job = read(bot, id);
  if (!job) return;
  if (call.name === "routine_create" && (a.kind !== job.trigger ||
      (job.trigger === "once" && Date.parse(String(a.run_at)) !== job.run) ||
      (job.trigger === "cron" && String(a.schedule).trim() !== job.cron))) return;
  if (a.timezone && a.timezone !== job.zone) return;
  const refs = recorded.get(turn) ?? [];
  refs.push(job);
  recorded.set(turn, refs);
}

function read(bot: string, id: string): Reminder | undefined {
  return q.get<Reminder>(`SELECT id, bot_id AS bot, timezone AS zone, trigger, run_at AS run, schedule AS cron
    FROM routines WHERE id = ? AND bot_id = ? AND enabled = 1 AND trigger IN ('once', 'cron') AND skip_unchanged = 0`, id, bot);
}

/** Reread rather than trusting a previous success when the job was changed, paused or removed.
 * Check explicit times and “tomorrow” using the scheduled zone, including changes in UTC offset. */
export function hasReminder(turn: object, words: string): boolean {
  const now = Date.now();
  return (recorded.get(turn) ?? []).some(ref => {
    const job = read(ref.bot, ref.id);
    if (!job || job.zone !== ref.zone || job.cron !== ref.cron || job.run !== ref.run || job.trigger !== ref.trigger || !isValidTimezone(job.zone)) return false;
    const at = job.trigger === "once" ? job.run : nextRun(job.cron, job.zone, now);
    if (!at || at <= now) return false;
    const when = localParts(at, job.zone);
    const clock = /(?:\b(?:at|à)\s+|\b)(\d{1,2})\s*(?:h\s*(\d{2})?|:(\d{2}))\s*(am|pm)?\b/i.exec(words)
      ?? /\bat\s+(\d{1,2})()()\s*(am|pm)\b/i.exec(words);
    if (clock) {
      const hour = clock[4] ? +clock[1] % 12 + (clock[4].toLowerCase() === "pm" ? 12 : 0) : +clock[1];
      if (when.hour !== hour || when.minute !== Number(clock[2] || clock[3] || 0)) return false;
    }
    if (/\b(?:demain|tomorrow)\b|明天/i.test(words)) {
      const today = localParts(now, job.zone);
      if (Date.UTC(today.year, today.month - 1, today.day + 1) !== Date.UTC(when.year, when.month - 1, when.day)) return false;
    }
    return true;
  });
}
