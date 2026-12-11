/** Portable, asset-backed animation manifest shared by web and native. No remote or cross-colour fallback. */
export const COMPANION_MOODS = [
  "idle", "wave", "joy", "think", "sleep",
  "look_left", "look_right", "look_up", "look_down",
  "surprised", "love", "laugh", "shy", "curious", "sad", "pout", "wink", "dizzy", "yawn", "excited", "peekaboo", "giggle",
  "talk", "talk_happy",
  "peace", "rock", "finger_guns", "shaka", "dab", "swagger", "heart_hands", "ninja_seals", "ninja_poof", "ninja_zen",
] as const;
export type CompanionMood = (typeof COMPANION_MOODS)[number];

/** The companions whose loops are built (web/public/companions/anim), with the loops each has. */
/** The 16 key loops every other companion gets (owner decision, 8 December 2026): states, gaze, the main reactions. */
export const KEY_MOODS: readonly CompanionMood[] = [
  "idle", "wave", "joy", "think", "sleep", "talk", "look_left", "look_right",
  "surprised", "love", "laugh", "wink", "giggle", "dizzy", "peace", "ninja_poof",
];
// FIN03 only advertises assets actually bundled in this candidate. No R2 or remote fallback.
const COMMITTED = ["coeur-menthe", "boule-violet", "flamme-orange", "etoile-jaune"];
export const ANIMATED_COMPANIONS: Readonly<Record<string, readonly CompanionMood[]>> = Object.fromEntries(
  COMMITTED.map((id) => [id, id === "coeur-menthe" ? COMPANION_MOODS : KEY_MOODS]),
);
export const isAnimatedCompanion = (id: string) => id in ANIMATED_COMPANIONS;

/** Which loop a character state plays: euphoria laughs (and the CSS adds the rainbow), a fresh reply waves, a voice talks. */
export function companionMood(state: string): CompanionMood {
  switch (state) {
    case "euphoric": return "joy";
    case "happy": return "wave";
    case "thinking": case "working": return "think";
    case "sleeping": return "sleep";
    case "speaking": return "talk";
    default: return "idle";
  }
}


export function companionLoop(id: string, mood: CompanionMood): CompanionMood | null {
  const available = ANIMATED_COMPANIONS[id];
  return available?.includes(mood) ? mood : null;
}
