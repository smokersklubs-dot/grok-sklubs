/**
 * WF02 — what a workflow's step logs may show. Inputs and outputs are kept for the owner's run view; anything that looks
 * like a secret (a key named token / secret / password / authorization / api key / cookie, a bearer value, a long
 * key-like string) is replaced before it is written, and long values are clipped.
 */
// "token" only as the name's end (accessToken, token) — never a count such as maxTokens.
const SECRET_KEY = /(token$|secret|password|passwd|authorization|api[_-]?key|cookie|private[_-]?key|credential)/i;
const SECRET_VALUE = /\b(Bearer\s+[A-Za-z0-9._~+/=-]{8,}|sk-[A-Za-z0-9_-]{12,}|xox[abpr]-[A-Za-z0-9-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})/g;
export const REDACTED = "[masqué]";

export function redactText(s: string): string {
  return s.replace(SECRET_VALUE, REDACTED);
}

export function redact(value: unknown, depth = 0, maxText = 20_000): unknown {
  if (depth > 10) return "[…]";
  if (typeof value === "string") { const r = redactText(value); return r.length > maxText ? r.slice(0, maxText) + "…" : r; }
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => redact(v, depth + 1, maxText));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value).slice(0, 200)) out[k] = SECRET_KEY.test(k) && v !== null && v !== "" && typeof v !== "object" ? REDACTED : redact(v, depth + 1, maxText);
    return out;
  }
  return value;
}
