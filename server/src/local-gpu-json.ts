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

/** An answer was generated but violates the strict JSON contract, not a worker outage. */
export class GpuInvalidJsonError extends Error {
  constructor() {
    super("Invalid complete JSON object; no remote fallback was used.");
    this.name = "GpuInvalidJsonError";
  }
}

export function requireLabJson(raw: string): string {
  const text = normalizeLabJson(raw);
  if (text === null) throw new GpuInvalidJsonError();
  return text;
}

export function classifyLabJsonFailure(error: unknown): { code: "invalid_model_json"; status: 422 } | null {
  return error instanceof GpuInvalidJsonError ? { code: "invalid_model_json", status: 422 } : null;
}
