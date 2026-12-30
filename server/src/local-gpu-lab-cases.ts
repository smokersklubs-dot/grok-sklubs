/** Fixed synthetic qualification cases. No arbitrary prompts or execution of model code. */
export const TEXT_CASES = ["arithmetic-v1", "json-v1", "coding-v1", "french-v1", "classification-v1", "reasoning-v1"] as const;
export type TextCase = typeof TEXT_CASES[number];
export const TEXT_CASE_DEFS: Record<TextCase, { prompt: string; expected?: string }> = {
  "arithmetic-v1": { prompt: "Calculate 31 times 12. Reply with only the integer.", expected: "372" },
  "json-v1": { prompt: "Return only valid JSON with keys status set to ok and count set to 3." },
  "coding-v1": { prompt: "Write only the Python expression that reverses string variable s using slicing; no Markdown.", expected: "s[::-1]" },
  "french-v1": { prompt: "Quelle est la capitale de la France ? Réponds uniquement par le nom de la ville.", expected: "Paris" },
  "classification-v1": { prompt: "Classify 'The recipient received the parcel' as pending, delivered or cancelled. Reply with one label only.", expected: "delivered" },
  "reasoning-v1": { prompt: "A shop has 5 boxes of 4 items and sells 7 items. How many items remain? Reply only with the integer.", expected: "13" },
};
export function isTextCase(value: string): value is TextCase {
  return TEXT_CASES.some(testCase => testCase === value);
}
export function checkTextCase(testCase: TextCase, answer: string, normalizedJson: string | null): boolean {
  if (testCase === "json-v1") {
    if (normalizedJson === null) return false;
    try {
      const parsed = JSON.parse(normalizedJson);
      return !!parsed && typeof parsed === "object" && !Array.isArray(parsed)
        && Object.keys(parsed).length === 2 && parsed.status === "ok" && parsed.count === 3;
    } catch { return false; }
  }
  return answer.trim() === TEXT_CASE_DEFS[testCase].expected;
}
