/** Portable, asset-backed animation manifest shared by web and native. No cross-colour fallback. */
// First 12 digits of the sorted HTTP manifest digest (docs/COMPAGNONS.md).
// A restored set needs its own stable cache key even when the CDN cached a 404.
export const COMPANION_LOOP_VERSION = "0c48ad57f4a6";

export const COMPANION_MOODS = [
  "idle", "wave", "joy", "think", "sleep",
  "look_left", "look_right", "look_up", "look_down",
  "surprised", "love", "laugh", "shy", "curious", "sad", "pout", "wink", "dizzy", "yawn", "excited", "peekaboo", "giggle",
  "talk", "talk_happy",
  "peace", "rock", "finger_guns", "shaka", "dab", "swagger", "heart_hands", "ninja_seals", "ninja_poof", "ninja_zen",
] as const;
export type CompanionMood = (typeof COMPANION_MOODS)[number];

/** The 16 key loops every companion gets (owner decision, 8 December 2026): states, gaze, the main reactions. */
export const KEY_MOODS: readonly CompanionMood[] = [
  "idle", "wave", "joy", "think", "sleep", "talk", "look_left", "look_right",
  "surprised", "love", "laugh", "wink", "giggle", "dizzy", "peace", "ninja_poof",
];
/**
 * Every companion is animated: coeur-menthe keeps its full bundled set, the others play the
 * 16 key loops. Bundled loops (web/public/companions/anim) are served from disk; the rest
 * come from the private R2 vault through the server (companions-r2.ts), and the still
 * picture shows whenever a loop cannot be served (client onError fallback).
 */
// Mirrors COMPANION_IDS (server/src/companions.ts) — this shared module stays import-free for
// every runner; web/scripts/companion-catalogue-audit.test.mjs enforces the equality.
const ALL_COMPANION_IDS: readonly string[] = [
  "boule-violet", "boule-menthe", "boule-bleu-ciel", "boule-rose", "boule-cerise", "boule-orange",
  "boule-soleil", "boule-emeraude", "boule-turquoise", "boule-nuit", "boule-perle", "boule-charbon",
  "poire-violet", "poire-menthe", "poire-bleu-ciel", "poire-rose", "poire-cerise", "poire-orange",
  "poire-soleil", "poire-emeraude", "poire-turquoise", "poire-nuit", "poire-perle", "poire-charbon",
  "cube-violet", "cube-menthe", "cube-bleu-ciel", "cube-rose", "cube-peche", "cube-cerise",
  "cube-orange", "cube-soleil", "cube-emeraude", "cube-turquoise", "cube-nuit", "cube-perle",
  "cube-charbon", "nuage-violet", "nuage-menthe", "nuage-bleu-ciel", "nuage-rose", "nuage-cerise",
  "nuage-orange", "nuage-soleil", "nuage-emeraude", "nuage-turquoise", "nuage-nuit", "nuage-perle",
  "nuage-charbon", "capsule-violet", "capsule-menthe", "capsule-bleu-ciel", "capsule-rose", "capsule-jaune",
  "capsule-cerise", "capsule-orange", "capsule-soleil", "capsule-emeraude", "capsule-turquoise", "capsule-nuit",
  "capsule-perle", "capsule-charbon", "haricot-violet", "haricot-menthe", "haricot-bleu-ciel", "haricot-rose",
  "haricot-cerise", "haricot-orange", "haricot-soleil", "haricot-emeraude", "haricot-turquoise", "haricot-nuit",
  "haricot-perle", "haricot-charbon", "coeur-violet", "coeur-menthe", "coeur-bleu-ciel", "coeur-rose",
  "coeur-corail", "coeur-turquoise", "coeur-nuit", "coeur-perle", "coeur-charbon", "etoile-violet",
  "etoile-menthe", "etoile-bleu-ciel", "etoile-rose", "etoile-jaune", "etoile-turquoise", "etoile-nuit",
  "etoile-perle", "etoile-charbon", "lune-violet", "lune-menthe", "lune-bleu-ciel", "lune-rose",
  "lune-turquoise", "lune-nuit", "lune-perle", "lune-charbon", "triangle-violet", "triangle-menthe",
  "triangle-bleu-ciel", "triangle-rose", "triangle-turquoise", "triangle-nuit", "triangle-perle", "triangle-charbon",
  "trefle-violet", "trefle-menthe", "trefle-bleu-ciel", "trefle-rose", "trefle-turquoise", "trefle-nuit",
  "trefle-perle", "trefle-charbon", "galet-violet", "galet-menthe", "galet-bleu-ciel", "galet-rose",
  "galet-peche", "galet-turquoise", "galet-nuit", "galet-perle", "galet-charbon", "champignon-violet",
  "champignon-menthe", "champignon-bleu-ciel", "champignon-rose", "champignon-lilas", "champignon-cerise", "champignon-orange",
  "champignon-soleil", "champignon-emeraude", "eclair-violet", "eclair-menthe", "eclair-bleu-ciel", "eclair-rose",
  "eclair-jaune", "eclair-cerise", "eclair-orange", "eclair-soleil", "eclair-emeraude", "anneau-violet",
  "anneau-menthe", "anneau-bleu-ciel", "anneau-rose", "anneau-cerise", "anneau-orange", "anneau-soleil",
  "anneau-emeraude", "losange-violet", "losange-menthe", "losange-bleu-ciel", "losange-rose", "losange-cerise",
  "losange-orange", "losange-soleil", "losange-emeraude", "fantome-violet", "fantome-menthe", "fantome-bleu-ciel",
  "fantome-rose", "fantome-lilas", "fantome-cerise", "fantome-orange", "fantome-soleil", "fantome-emeraude",
  "flamme-violet", "flamme-menthe", "flamme-bleu-ciel", "flamme-rose", "flamme-corail", "flamme-cerise",
  "flamme-orange", "flamme-soleil", "flamme-emeraude",
];
export const ANIMATED_COMPANIONS: Readonly<Record<string, readonly CompanionMood[]>> = Object.fromEntries(
  ALL_COMPANION_IDS.map((id) => [id, id === "coeur-menthe" ? COMPANION_MOODS : KEY_MOODS]),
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
