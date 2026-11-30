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
