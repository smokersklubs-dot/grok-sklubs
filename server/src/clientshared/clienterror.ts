/**
 * Client display errors reported to the server (28/12/2026): the web ErrorBoundary used to lose them in
 * the browser console, so a broken screen left no trace the operator could see. The report is deliberately
 * small and clean — which part of the screen, the error message, a few stack frames — and anything that
 * looks like a secret or a personal value is stripped here, on both sides: the web cleans before sending,
 * the server cleans again before logging (routes.ts POST /client-errors). Nothing else is collected:
 * no page content, no user text, no URL query.
 */
export interface ClientErrorReport { area: string; message: string; stack?: string }

const AREA = /^[a-z0-9][a-z0-9-]{0,39}$/i;
const SECRET_SHAPE = /\b(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|Bearer\s+\S+|(?:password|token|secret|api[_-]?key)\s*[:=]\s*\S+)/gi;
const URL_QUERY = /(https?:\/\/[^\s?#]+)[?#][^\s]*/g;

const cleanText = (raw: unknown, max: number): string =>
  String(raw ?? "").replace(SECRET_SHAPE, "[redacted]").replace(URL_QUERY, "$1").slice(0, max).trim();

/** A report worth logging, or null when the input is not one. Used by the web sender and the server route. */
export function cleanClientError(input: unknown): ClientErrorReport | null {
  if (!input || typeof input !== "object") return null;
  const { area, message, stack } = input as Record<string, unknown>;
  const cleanArea = typeof area === "string" && AREA.test(area) ? area : "app";
  const cleanMessage = cleanText(message, 500);
  if (!cleanMessage) return null;
  const cleanStack = cleanText(stack, 2000);
  return { area: cleanArea, message: cleanMessage, ...(cleanStack ? { stack: cleanStack } : {}) };
}

/** The payload the web app sends for a caught display error. */
export const clientErrorPayload = (area: string, error: Error, componentStack?: string | null): ClientErrorReport | null =>
  cleanClientError({ area, message: `${error.name}: ${error.message}`, stack: componentStack ?? error.stack });
