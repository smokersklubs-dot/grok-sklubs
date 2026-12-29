/**
 * What an error says on screen (28/12/2026, erreurs en français).
 *
 * The server now answers refusals in the screen's language (X-Sklubot-Locale,
 * server/src/apierrors.ts), so a specific server message is shown as it is.
 * What must never reach the screen is raw plumbing: a browser DOMException in
 * English ("Failed to fetch"), an HTTP status line, a one-word code
 * ("invalid", "unavailable", "Paddle"), or a generic server failure. Those
 * become a clear sentence in the screen's language, with what to do next —
 * the way the big models phrase it. Pure and testable (web/scripts/erreurs-fr.test.mjs).
 */
export type ErrTranslate = (key: string, vars?: Record<string, string | number>) => string;

interface ErrorLike {
  message?: unknown;
  status?: unknown;
  code?: unknown;
}

/** Messages that are plumbing, not an explanation for the person reading. */
const RAW = [
  /^(failed to fetch|networkerror|load failed|the operation was aborted|aborterror|timeouterror)/i,
  /^http \d{3}\b/i,
  /^(request failed|something went wrong|internal server error|bad gateway|service unavailable|gateway timeout|not found|unauthorized|forbidden|method not allowed|payload too large|too many requests)\.?$/i,
  /^[a-z][a-z0-9_.-]*$/i, // one-word codes: invalid, unavailable, Paddle, design.err.confirm…
  /^(typeerror|referenceerror|syntaxerror|rangeerror)\b/i,
  /\b(fetch|xmlhttprequest|domexception)\b/i,
];

const isRaw = (message: string): boolean => RAW.some((re) => re.test(message.trim()));

/** The sentence for a status when there is no readable message: what happened, what to do. */
function byStatus(t: ErrTranslate, status: number): string {
  if (status === 0) return t("api.unreachable");
  if (status === 401) return t("api.errSession");
  if (status === 403) return t("api.errForbidden");
  if (status === 404) return t("api.errNotFound");
  if (status === 409) return t("api.errConflict");
  if (status === 413) return t("api.errTooLarge");
  if (status === 429) return t("api.errTooMany");
  if (status >= 500) return t("api.errServer");
  return t("api.generic");
}

export function errorText(e: unknown, t: ErrTranslate): string {
  const err = (e && typeof e === "object" ? e : {}) as ErrorLike;
  const status = typeof err.status === "number" ? err.status : null;
  const code = typeof err.code === "string" ? err.code : "";
  const message = typeof err.message === "string" ? err.message.trim() : "";
  if (status === 0) return t("api.unreachable");
  if (code === "server_error") return t("api.errServer");
  // A readable, specific message (the server's, already in the screen's
  // language, or one the app itself wrote with t()) is the best explanation.
  if (message && !isRaw(message)) return message;
  if (status !== null) return byStatus(t, status);
  return t("api.generic");
}
