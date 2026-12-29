import { api } from "../api";
import type { TodayReport, User } from "../types";

type Get = () => { user: User | null };
const active = new Set<AbortController>();
let latest = 0;
const cancelled = () => new DOMException("Account changed or request cancelled", "AbortError");

/** Called before sign-in exposes the new owner, so even late 401 responses are inert. */
export function invalidateTodayAccount() {
  latest++;
  for (const controller of active) controller.abort();
  active.clear();
}

/** Reports, historical dates and settings all require the same expected account at send and receive. */
export async function todayAccountRequest<T>(get: Get, owner: string | null | undefined, method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (!owner || get().user?.id !== owner || signal?.aborted) throw cancelled();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  active.add(controller);
  try {
    const result = await api<T>(method, path, body, controller.signal, owner);
    if (controller.signal.aborted || get().user?.id !== owner) throw cancelled();
    return result;
  } catch (e) {
    if (controller.signal.aborted || get().user?.id !== owner) throw cancelled();
    throw e;
  } finally {
    active.delete(controller);
    signal?.removeEventListener("abort", abort);
  }
}

/** Publish only latest valid current-day request into the shared store. */
export async function loadAccountToday(get: Get, set: (patch: { today: TodayReport }) => void, date?: string, owner = get().user?.id, signal?: AbortSignal): Promise<TodayReport> {
  if (!owner || get().user?.id !== owner || signal?.aborted) throw cancelled();
  const serial = ++latest;
  const report = await todayAccountRequest<TodayReport>(get, owner, "GET", `/today${date ? `?date=${encodeURIComponent(date)}` : ""}`, undefined, signal);
  if (latest === serial && get().user?.id === owner) set({ today: report });
  return report;
}
