import type { Row } from "../types";

/** The character's expressions, shared by the renderer and the activity adapter. */
export const CHARACTER_STATES = ["idle", "thinking", "working", "waiting", "speaking", "happy", "sleeping", "listening", "euphoric"] as const;
export type CharacterState = (typeof CHARACTER_STATES)[number];

/** A request for the user's attention stays visible even during a celebration. */
export function resolveCharacterState(base: CharacterState, happy: boolean, euphoric: boolean): CharacterState {
  if (base === "waiting") return "waiting";
  if (euphoric) return "euphoric";
  if (happy && (base === "idle" || base === "sleeping" || base === "listening")) return "happy";
  return base;
}


/** Only the terminal result in the relevant conversation lane counts. A status update,
 * partial message or failed tool call is never proof of a successful reply. */
export function turnOutcome(rows: readonly Row[], lane = 0, after = -1): "error" | "reply" | null {
  for (let i = rows.length - 1; i >= 0 && rows[i].seq > after; i--) {
    const row = rows[i];
    if ((row.thread ?? 0) !== lane) continue;
    const b = row.body;
    if (b.kind === "notice" && b.tone === "error") return "error";
    if (b.kind === "notice" && b.tone === "warn") return null;
    if (b.kind === "step" || b.kind === "card") return null;
    if (b.kind === "message") {
      return b.role === "assistant" && !b.deleted && !b.streaming && (b.text.trim() || b.attachments?.length || b.page)
        ? "reply" : null;
    }
  }
  return null;
}

/** A persisted mission can be active even between model turns. This is presentation only:
 * never turn a stale mission snapshot into an actual speaking or success event. */
export type CharacterMissionState = "working" | "waiting" | "error" | "paused" | "idle";
export function characterMissionState(base: CharacterState, mission?: CharacterMissionState): CharacterState {
  if (base === "waiting" || mission === "waiting" || mission === "error") return "waiting";
  if (base === "speaking" || base === "listening") return base;
  if (mission === "paused") return "sleeping";
  if (base === "working" || base === "thinking" || base === "euphoric" || base === "happy") return base;
  return mission === "working" ? "working" : base;
}
