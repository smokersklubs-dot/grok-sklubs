import { api, errText } from "../api";
import { useStore } from "../store";
import type { Card } from "../types";

export interface InboxEntry { botId: string; botName: string; seq: number; thread: number; createdAt: number; card: Card; kind: "approval" | "question" | "other" }
type Snapshot = { items: InboxEntry[] | null; error: string | null };
const EMPTY: Snapshot = { items: null, error: null };
let owner = useStore.getState().user?.id ?? null;
let snapshot = EMPTY;
let active: AbortController | null = null;
const listeners = new Set<() => void>();
let timer: number | null = null;
const emit = () => { for (const listener of listeners) listener(); };

/** A subscriber never sees a prior account's list, including during the render before its effect runs. */
export function inboxSnapshot(expectedOwner: string | null): Snapshot {
  return expectedOwner && expectedOwner === owner && expectedOwner === useStore.getState().user?.id ? snapshot : EMPTY;
}

export async function refreshInbox(expectedOwner: string | null): Promise<void> {
  if (!expectedOwner || owner !== expectedOwner || useStore.getState().user?.id !== expectedOwner) return;
  active?.abort();
  const request = new AbortController();
  active = request;
  const current = () => active === request && !request.signal.aborted && owner === expectedOwner && useStore.getState().user?.id === expectedOwner;
  try {
    const result = await api<{ items: InboxEntry[] }>("GET", "/inbox", undefined, request.signal, expectedOwner);
    if (current()) { snapshot = { items: result.items, error: null }; emit(); }
  } catch (e) {
    if (current()) { snapshot = { ...snapshot, error: errText(e) }; emit(); }
  } finally { if (active === request) active = null; }
}
const reload = () => void refreshInbox(owner);
useStore.subscribe((state) => {
  const next = state.user?.id ?? null;
  if (next === owner) return;
  // Synchronously invalidate both list and error and abort every in-flight response on account transition.
  active?.abort(); active = null; owner = next; snapshot = EMPTY;
  emit();
  if (listeners.size) reload();
});

export function subscribeInbox(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    reload(); timer = window.setInterval(reload, 20_000); window.addEventListener("focus", reload);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      if (timer !== null) window.clearInterval(timer);
      timer = null; window.removeEventListener("focus", reload);
      active?.abort(); active = null;
    }
  };
}
