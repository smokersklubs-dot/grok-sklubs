import { fold, stem, tokenize } from "./recall.js";

/** Verbs every note of a preference uses: they say nothing about which fact it is. */
const STOP = new Set(["like", "likes", "prefer", "prefers", "want", "wants", "use", "uses", "aime", "prefere", "veut", "utilise", "adore"].map(stem));
/** Days and months (French and English, accents folded): one word that tells two facts apart. */
const CALENDAR = new Set(("lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre " +
  "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december").split(" ").map(stem));
const wordSet = (s: string) => new Set(tokenize(s).filter((w) => !STOP.has(w)));
/**
 * The words that name WHICH fact a note is about: numbers, days and months, and proper names (a capitalised word that is
 * not a common word: "Dupont", "Lisbonne", "Acme"). Stemmed like the rest, so accents and plurals do not count.
 */
function keyWords(s: string): Set<string> {
  const out = new Set<string>();
  for (const raw of s.match(/[\p{L}\p{N}]+/gu) ?? []) {
    const [w] = tokenize(raw);
    if (!w) continue;
    if (/\d/.test(w) || CALENDAR.has(w) || /^\p{Lu}/u.test(raw)) out.add(w);
  }
  return out;
}

// BM25 ignores short words to retrieve a topic. For deduplication these can reverse
// a decision. Keep operators in order (including repeated ones) and exact figures.
const OPERATORS = /\b(?:ne|pas|jamais|plus|aucune?|non|sans|avec|sauf|ht|ttc|not|never|no|none|without|with|except|cannot|sin|con|nunca|ni|nicht|kein(?:e|en|er|es)?|ohne|mit|senza|mai|nao|sem|com)\b|\bn'|n't\b|不|没|无|禁止|勿|[<>≤≥±%€$£¥]|[+-]?\d+(?:[.,]\d+)*/gu;
// Grouped thousands are one token, including French narrow non-breaking spaces.
// Leave cents and other ungrouped decimals alone. Never join separate lines.
export const joinDigits = (s: string) => s.replace(/(\d)[ \u00a0\u202f.,](?=\d{3}\b)/g, "$1");
const NUMBER_WORDS = /\b(?:zero|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|septante|huitante|nonante|cents?|mille|millions?|milliards?|one|two|three|four|five|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|billion)\b/g;
const normalized = (s: string) => fold(s).replace(/[’ʼ]/g, "'")
  .replace(/\b(?:don|doesn|didn|isn|aren|won|can|shouldn|wouldn|couldn|mustn|wasn|weren|hasn|haven|hadn)'t\b|\bcannot\b/g, "not");
const operators = (s: string) => {
  const clean = normalized(s);
  // A swap of the objects in "with X, without Y" can keep the same bag of words.
  const signature = (clean.match(OPERATORS) ?? []).join(" ");
  const scoped = clean.match(/\b(?:avec|sans|with|without|con|sin|mit|ohne|senza|sem|com)\s+[\p{L}\p{N}]+/gu);
  return signature + "|" + (scoped ?? []).join(" ") + "|" + (clean.match(NUMBER_WORDS) ?? []).join(" ");
};
const negated = (s: string) => /\b(?:pas|jamais|non|sans|aucune?|not|never|no|none|without|cannot|sin|nunca|nicht|kein(?:e|en|er|es)?|ohne|senza|mai|nao|sem)\b|n't\b|不|没|无|禁止|勿|\b(?:ne\b|n')[^.!?]*\bplus\b/u.test(normalized(s));

// Suggest a revision only for a matching subject. Do not equate different clients,
// numbers, jurisdictions or exceptions simply because they share many words.
function subject(s: string): string {
  const clean = normalized(s)
    .replace(/\b(?:retiens|souviens[- ]toi|memorise|remember|finalement|desormais|dorenavant|from now on)\b/g, " ")
    .replace(/\b(?:ne|pas|plus|sans|avec|aucune?|no|none|not|with|without|jamais|never|sin|con|nicht|mit|ohne|senza|non|nao|sem|com|ht|ttc)\b|\bn'|n't\b|不|没|无/gu, " ");
  return tokenize(clean).join(" ");
}
export function opposite(a: string, b: string): boolean {
  const taxes = /\bht\b/i.test(a) && /\bttc\b/i.test(b) || /\bht\b/i.test(b) && /\bttc\b/i.test(a);
  if (!taxes && negated(a) === negated(b)) return false;
  const x = subject(joinDigits(a));
  return x.length > 0 && x === subject(joinDigits(b));
}

/**
 * Two notes say the same thing when most of their meaningful words coincide (accents, elisions and plurals folded, as in
 * recall.ts) — unless each of them holds a name, a number, a day or a month the other lacks: "le client Dupont paie à
 * 30 jours" and "le client Durand paie à 30 jours" are two facts, so are "rapport le lundi" and "rapport le vendredi"
 * (audit mem0, « Écarts » n° 8).
 */
export function similar(a: string, b: string): boolean {
  a = joinDigits(a); b = joinDigits(b);
  if (operators(a) !== operators(b)) return false;
  const x = wordSet(a), y = wordSet(b);
  if (!x.size || !y.size) return fold(a.trim()) === fold(b.trim());
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  const small = Math.min(x.size, y.size);
  if (!(shared / (x.size + y.size - shared) >= 0.7 || (small >= 3 && shared / small >= 0.9))) return false;
  const ka = keyWords(a), kb = keyWords(b);
  const onlyA = [...ka].some((w) => !kb.has(w) && !y.has(w)), onlyB = [...kb].some((w) => !ka.has(w) && !x.has(w));
  return !(onlyA && onlyB);
}

/** A longer summary line can restate a note without being a duplicate. Preserve
 * lines about another named client, another quantity or the opposite decision. */
export function mentions(line: string, note: string): boolean {
  line = joinDigits(line); note = joinDigits(note);
  if (operators(line) !== operators(note)) return false;
  const n = wordSet(note), l = wordSet(line);
  if (!n.size || !l.size) return similar(line, note);
  let hit = 0;
  for (const w of n) if (l.has(w)) hit++;
  return (hit / n.size >= 0.8 && [...keyWords(note)].every((w) => !n.has(w) || l.has(w))) || similar(line, note);
}
