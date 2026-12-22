/**
 * Night shift (Réglages → Points quotidiens, profil Agent → Limites): when enabled, the HEAVY routines
 * of the chosen bots (every bot when botIds is empty) do not start outside the [start, end) night window
 * in the account's timezone: a due run is set for the opening (routinepacing.ts deferForNight) and its history says so;
 * what starts a routine from outside (a call, an e-mail…) waits for it too. A manual "run now" always bypasses it, and
 * the window may span midnight (start > end). start === end means no restriction (always open).
 */
import { isValidTimezone, nextRun } from "./cron.js";
import type { NightShiftState } from "./store.js";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isHHMM = (s: unknown): s is string => typeof s === "string" && HHMM.test(s);

const minutesOf = (s: string): number => {
  const [h, m] = s.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** The local HH:MM of `at` in the account's timezone (UTC when the name is unknown). */
export function localMinutes(at: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(at);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return h * 60 + m;
  } catch {
    return at.getUTCHours() * 60 + at.getUTCMinutes();
  }
}

/** Whether `at` falls inside the [start, end) window (overnight when start > end; start === end is always open). */
export function nightWindowOpenAt(state: Pick<NightShiftState, "start" | "end">, at: Date, timezone: string): boolean {
  if (!isHHMM(state.start) || !isHHMM(state.end)) return true;
  const start = minutesOf(state.start);
  const end = minutesOf(state.end);
  if (start === end) return true;
  const now = localMinutes(at, timezone);
  return start < end ? now >= start && now < end : now >= start || now < end;
}

/** Whether a heavy routine of this bot is held for the night window right now. */
export function nightHolds(state: NightShiftState, botId: string, at: Date, timezone: string): boolean {
  if (!state.enabled || !state.heavy) return false;
  if (state.botIds.length > 0 && !state.botIds.includes(botId)) return false;
  return !nightWindowOpenAt(state, at, timezone);
}

/** When the window next opens after `at` (the account's timezone; UTC when the name is unknown, as above). */
export function nightOpensAt(state: Pick<NightShiftState, "start">, at: number, timezone: string): number {
  const [h, m] = state.start.split(":").map(Number);
  return nextRun(`${m} ${h} * * *`, isValidTimezone(timezone) ? timezone : "UTC", at) ?? at + 3600_000;
}
