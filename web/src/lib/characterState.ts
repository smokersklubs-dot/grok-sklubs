import type { Row } from "../types";

/** The character's expressions, shared by the renderer and the activity adapter. */
export const CHARACTER_STATES = ["idle", "thinking", "working", "waiting", "speaking", "happy", "sleeping", "listening", "euphoric"] as const;
export type CharacterState = (typeof CHARACTER_STATES)[number];

/** A request for the user's attention stays visible even during a celebration. */
export function resolveCharacterState(base: CharacterState, happy: boolean, euphoric: boolean): CharacterState {
  if (base === "waiting" || base === "working" || base === "thinking" || base === "speaking") return base;
  if (euphoric) return "euphoric";
  if (happy && (base === "idle" || base === "sleeping" || base === "listening")) return "happy";
  return base;
}


export { turnOutcome } from "../../../server/src/clientshared/companionTurn.ts";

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
