/**
 * Structured server logs (28/12/2026): one JSON line per event — `{"ts":…,"level":"error","event":"api_error",
 * "requestId":"…",…}` — instead of free-form console text nobody can grep or correlate. Every API request
 * carries a request id (routes.ts middleware, echoed in the `x-request-id` response header and in 500
 * answers), kept in AsyncLocalStorage so a log line written deep in a request finds it without plumbing.
 *
 * Safety: field names that look like secrets are redacted, long strings are truncated, and errors keep
 * only their name, message and first stack frames. A log line must never become a place secrets leak to.
 * Existing console.* call sites keep working; new code and the request path use this.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Context, Hono, Next } from "hono";
import { cleanClientError } from "./clientshared/clienterror.js";
import { randomUUID } from "node:crypto";

const context = new AsyncLocalStorage<{ requestId: string }>();

/** Runs `fn` with this request id attached to every structured log line it writes. */
export const withRequestId = <T>(requestId: string, fn: () => T): T => context.run({ requestId }, fn);
export const currentRequestId = (): string | undefined => context.getStore()?.requestId;

/** A caller-supplied request id is kept only when it is short and plain (it lands in logs and headers). */
export const cleanRequestId = (raw: string | undefined | null): string =>
  raw && /^[A-Za-z0-9_-]{8,64}$/.test(raw) ? raw : randomUUID();

const SECRET_KEY = /password|passwd|secret|token|api[_-]?key|authorization|cookie|credential|private/i;
const MAX_STRING = 1000;

export function redactValue(key: string, value: unknown, depth = 0): unknown {
  if (SECRET_KEY.test(key)) return "[redacted]";
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (value instanceof Error)
    return { name: value.name, message: redactValue("message", value.message, depth + 1),
      stack: value.stack?.split("\n").slice(0, 6).join("\n") };
  if (Array.isArray(value)) return depth > 2 ? "[…]" : value.slice(0, 20).map((v) => redactValue(key, v, depth + 1));
  if (value && typeof value === "object") {
    if (depth > 2) return "[…]";
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 30)
      .map(([k, v]) => [k, redactValue(k, v, depth + 1)]));
  }
  return value;
}

/** The JSON line itself, separated from writing it so tests can read it. */
export function logLine(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}): string {
  const requestId = currentRequestId();
  return JSON.stringify({
    ts: new Date().toISOString(), level, event,
    ...(requestId ? { requestId } : {}),
    ...(redactValue("", fields) as Record<string, unknown>),
  });
}

export const logInfo = (event: string, fields?: Record<string, unknown>) => console.log(logLine("info", event, fields));
export const logWarn = (event: string, fields?: Record<string, unknown>) => console.warn(logLine("warn", event, fields));
export const logError = (event: string, fields?: Record<string, unknown>) => console.error(logLine("error", event, fields));

/**
 * The API's first middleware (routes.ts): every answer carries x-request-id, every structured log line
 * written while handling the request carries the same id, and a failed or slow request leaves one line.
 */
export async function requestIdMiddleware(c: Context, next: Next): Promise<void> {
  const requestId = cleanRequestId(c.req.header("x-request-id"));
  const started = Date.now();
  await withRequestId(requestId, next);
  c.header("x-request-id", requestId);
  const ms = Date.now() - started;
  if (c.res.status >= 400 || ms > 2000)
    logWarn("http_request", { method: c.req.method, path: c.req.path, status: c.res.status, ms });
}

/**
 * Display errors from the web app (clientshared/clienterror.ts): cleaned again here, logged as one
 * structured line, never stored. Open without a session (the sign-in screen can break too), throttled
 * per address, same-origin only — the caller supplies those three guards from routes.ts.
 */
export function registerClientErrors(api: Hono<any>, deps: {
  ownPage: (c: Context) => void;
  throttle: (key: string, limit?: number) => void;
  clientIp: (c: Context) => string;
  body: (c: Context) => Promise<unknown>;
}): void {
  api.post("/client-errors", async (c: Context) => {
    deps.ownPage(c);
    deps.throttle(`client-errors:${deps.clientIp(c)}`, 20);
    const report = cleanClientError(await deps.body(c).catch(() => null));
    if (report) logWarn("client_error", { ...report });
    return c.body(null, 204);
  });
}
