import type { Effort } from "../llm/types.js";

/**
 * OPENCLAW sweep A43 « Régler l'effort de réflexion pour un seul message » (our own code): words at the start of a person's
 * message — « réfléchis bien », « prends ton temps », "think hard" → the strongest reasoning level for that message only;
 * « réponds vite », « vite : », "quick answer" → the lightest. Read by agent/workmodel.ts before the conversation's own
 * level. Anywhere else in the sentence the words are ordinary words (« je réfléchis à mon budget » changes nothing).
 * Routines and background work keep the bot's level. Also in English, Spanish, German, Italian and Portuguese.
 */
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, "'");
const HARD = /^(?:(?:@\S+|stp|s'il te plait|please)[\s,:]+)?(?:reflechis bien|reflechis-y bien|reflechis bien a|prends ton temps|think hard|think carefully|take your time|piensa bien|denk gut nach|pensaci bene|pense bem)(?=$|[\s,.:!?;-])/;
const FAST = /^(?:(?:@\S+|stp|please)[\s,:]+)?(?:reponds vite|reponds rapidement|vite\s*:|quick answer|answer fast|answer quickly|be quick|responde rapido|antworte schnell|rispondi veloce|responda rapido)(?=$|[\s,.:!?;-])/;

export function messageEffort(text: string): Effort | null {
  const t = fold(String(text ?? "").trim()).slice(0, 80);
  if (HARD.test(t)) return "high";
  if (FAST.test(t)) return "low";
  return null;
}
