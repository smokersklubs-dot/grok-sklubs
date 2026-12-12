/** Pure draft composition: selecting a suggestion is not a send operation. */
export function mergeStarterDraft(current: string, prompt: string): string {
  if (!prompt.trim() || current === prompt) return current;
  if (!current.trim()) return prompt;
  if (current.endsWith("\n\n" + prompt)) return current;
  return current + "\n\n" + prompt;
}
