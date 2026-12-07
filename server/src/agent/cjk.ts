/**
 * I02 — Chinese (and Japanese / Korean) text in the word-based checks.
 *
 * These scripts write words without spaces, so every check that looks for a word between two spaces (` word `) never
 * finds one in a Chinese sentence: a quote is never found, a keyword is never matched, a whole sentence is one "word".
 * Measured by server/eval (07/12/2026): Chinese passed 34.6 % of the offline scenarios. The helpers below are the three
 * fixes used by the checks, with no dependency and no model:
 *  - `hasCjk`: whether a text holds such characters;
 *  - `spaceCjk`: each such character set apart by spaces, so a phrase match on characters works like one on words;
 *  - `cjkBigrams`: the overlapping pairs of characters of a run, the usual unit for keyword search in Chinese.
 */
const CJK_CLASS = "\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uac00-\\ud7af";
export const CJK = new RegExp(`[${CJK_CLASS}]`);
const CJK_ALL = new RegExp(`[${CJK_CLASS}]`, "g");
const CJK_RUN = new RegExp(`[${CJK_CLASS}]+`, "g");

export const hasCjk = (s: string) => CJK.test(s);
export const cjkCount = (s: string) => (s.match(CJK_ALL) ?? []).length;
export const spaceCjk = (s: string) => s.replace(CJK_ALL, " $& ").replace(/\s+/g, " ").trim();

/** Pairs of characters of each run ("门禁密码" → 门禁, 禁密, 密码); a run of one character gives itself. */
export function cjkBigrams(s: string): string[] {
  const out: string[] = [];
  for (const run of s.match(CJK_RUN) ?? []) {
    const chars = [...run];
    if (chars.length === 1) out.push(run);
    for (let i = 0; i + 1 < chars.length; i++) out.push(chars[i] + chars[i + 1]);
  }
  return out;
}
