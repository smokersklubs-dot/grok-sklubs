/** Small fetch helper for the JSON API under /api. */
import { getLocale, t } from "./i18n";
import { errorText } from "./lib/errtext";
import { MAX_UPLOAD_BYTES } from "../../server/src/uploadlimits";
import { sendFileParts } from "../../mobile/shared/uploadParts";
import type { Attachment } from "./types";

/** A file picked for the next message, sent by its attachment path after upload. */
export interface Upload {
  id: string;
  name: string;
  size: number;
  mime: string;
  percent?: number;
  status: "uploading" | "ready" | "error";
  preview: string | null;
  attachment: Attachment | null;
  error: string | null;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number, readonly code?: string, readonly details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn;
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    // The screen's language rides along: the server answers refusals in it
    // (server/src/apierrors.ts), even before sign-in and even when the
    // browser itself is in another language.
    const headers = { ...(init.headers as Record<string, string> | undefined), "X-Sklubot-Locale": getLocale() };
    res = await fetch("/api" + path, { credentials: "same-origin", ...init, headers });
  } catch {
    // A deadline (AbortSignal.timeout) is a lost connection for the user, not the browser's English DOMException.
    if (init.signal?.aborted && (init.signal.reason as { name?: unknown } | undefined)?.name !== "TimeoutError") throw init.signal.reason;
    throw new ApiError(t("api.unreachable"), 0);
  }
  if (res.status === 204) return undefined as T;
  let text: string;
  try {
    text = await res.text();
  } catch (e) {
    // The deadline can also fall while the body is still arriving: the same lost connection.
    if ((init.signal?.reason as { name?: unknown } | undefined)?.name === "TimeoutError") throw new ApiError(t("api.unreachable"), 0);
    throw e;
  }
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const serverMessage =
      data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : null;
    // A wrong password on the account routes also answers 401; that is not a lost session.
    if (res.status === 401 && !init.signal?.aborted && !path.startsWith("/auth/") && !path.startsWith("/account") && path !== "/me") unauthorizedHandler?.();
    const code = data && typeof data === "object" && "code" in data && typeof data.code === "string" ? data.code : undefined;
    throw new ApiError(serverMessage ?? t("api.failed", { status: res.status }), res.status, code, data);
  }
  return data as T;
}

/** The browser's IANA time zone ("" when the browser does not say). */
export function browserZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; }
}

export function api<T = unknown>(method: string, path: string, body?: unknown, signal?: AbortSignal, expectedAccount?: string): Promise<T> {
  return request<T>(path, {
    method,
    signal,
    // L92: the browser's time zone rides along, so "tomorrow" means tomorrow where the user is (agent/turnstamp.ts).
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json", "X-Time-Zone": browserZone() } : {}),
      ...(expectedAccount ? { "X-Sklubot-Account": expectedAccount } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

/** A JSON request that may outlive the page (fetch keepalive, for a save while leaving it): keep the body under 64 KB. */
export function apiKeepalive<T = unknown>(method: string, path: string, body: unknown): Promise<T> {
  return request<T>(path, { method, keepalive: true, headers: { "Content-Type": "application/json", "X-Time-Zone": browserZone() }, body: JSON.stringify(body) });
}

/** POST one file as multipart form data (field `file`). The browser sets the multipart boundary itself. */
export async function apiUpload<T = unknown>(path: string, file: File, progress?: (percent: number) => void, signal?: AbortSignal): Promise<T> {
  if (/^\/bots\/[^/]+\/uploads$/.test(path)) {
    if (file.size > MAX_UPLOAD_BYTES) return Promise.reject(new ApiError(t("composer.tooBig", { name: file.name }), 413));
    if (file.size > 25_000_000) {
      const session = await api<{ id: string; partBytes: number }>("POST", path + "/start", { name: file.name, size: file.size });
      return sendFileParts<T, Blob>(file.size, session, {
        read: (start, end) => file.slice(start, end),
        send: (id, offset, chunk) => request(path + "/" + enc(id) + "?offset=" + offset, { method: "POST", signal, headers: { "Content-Type": "application/octet-stream" }, body: chunk }),
        cancel: id => api("DELETE", path + "/" + enc(id)),
        progress,
      });
    }
  }
  const form = new FormData();
  form.append("file", file, file.name);
  return request<T>(path, { method: "POST", body: form, signal });
}

/** POST raw bytes (an audio recording) with their own content type. */
export function apiBlob<T = unknown>(path: string, blob: Blob): Promise<T> {
  return request<T>(path, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
}

/** Deadline of a request that must not hang on a dead connection (sending a message, loading a chat). */
export const SEND_TIMEOUT_MS = 30_000;

/** What an error says on screen: the server's sentence as it is, raw plumbing translated (lib/errtext.ts). */
export const errText = (e: unknown): string => errorText(e, (key, vars) => t(key as never, vars));

export const enc = encodeURIComponent;
