/** Accept one complete JSON object, optionally wrapped in one whole Markdown JSON fence.
 * Never extract a substring, repair broken JSON or execute model output as instructions. */
export function normalizeLabJson(raw: string): string | null {
  if (typeof raw !== "string" || raw.length > 32768) return null;
  let text = raw.trim();
  const fenced = /^\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60\x60\x60$/i.exec(text);
  if (fenced) text = fenced[1].trim();
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? JSON.stringify(value) : null;
  } catch { return null; }
}
