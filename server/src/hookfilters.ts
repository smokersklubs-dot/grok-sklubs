/**
 * OBT-146 — what a webhook routine accepts: an event type and equality filters on the data it receives.
 *
 * A webhook may require one event type and up to MAX_FILTERS conditions « this field equals that value ». A call that
 * does not fit is not an error for its sender (answered 2xx, so nothing is retried): it is kept in the list of refused
 * or ignored calls with the reason, and the routine does not run.
 *
 *   - Event type: read from the headers services send it in (X-GitHub-Event, X-Gitlab-Event, X-Event-Type), then from
 *     the data's own `type`, `event` or `event_type` field. Compared without regard to case.
 *   - A filter: a path in the data (`a.b.0.c`, array places by number) and the value it must equal. Text, numbers and
 *     true/false are compared as text; a list, an object or a missing field never equals anything.
 */
import { q } from "./db.js";

q.run(`CREATE TABLE IF NOT EXISTS hook_filters (
  routine_id TEXT PRIMARY KEY REFERENCES routines(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL DEFAULT '', filters TEXT NOT NULL DEFAULT '[]')`);

export const MAX_FILTERS = 128;
export const MAX_PATH = 120;
export const MAX_VALUE = 300;
export const MAX_EVENT_TYPE = 120;

export interface HookFilter { path: string; equals: string }
export interface HookFilterSettings { eventType: string; filters: HookFilter[] }
type HeaderGet = (name: string) => string | undefined;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The event type a call announces: the service's header first, then the data's own field. "" when it gives none. */
export function eventTypeOf(header: HeaderGet, payload: unknown): string {
  for (const h of ["x-github-event", "x-gitlab-event", "x-event-type"]) { const v = header(h)?.trim(); if (v) return v; }
  if (isRecord(payload)) for (const k of ["type", "event", "event_type"]) { const v = payload[k]; if (typeof v === "string" && v.trim()) return v.trim(); }
  return "";
}

/** The value at a dotted path, as text; undefined when the path leads nowhere or to a list or an object. */
export function valueAt(payload: unknown, path: string): string | undefined {
  let cur: unknown = payload;
  for (const part of path.split(".")) {
    if (Array.isArray(cur)) { if (!/^\d+$/.test(part)) return undefined; cur = cur[Number(part)]; }
    else if (isRecord(cur)) { if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined; cur = cur[part]; }
    else return undefined;
  }
  return typeof cur === "string" ? cur : typeof cur === "number" || typeof cur === "boolean" ? String(cur) : undefined;
}

/** Checks what a person typed. Returns the cleaned settings, or the English reason it is refused. */
export function cleanFilters(input: unknown): HookFilterSettings | string {
  const b = isRecord(input) ? input : {};
  const eventType = typeof b.eventType === "string" ? b.eventType.trim() : "";
  if (eventType.length > MAX_EVENT_TYPE) return "The event type is too long (120 characters at most).";
  const raw = b.filters === undefined ? [] : b.filters;
  if (!Array.isArray(raw)) return "The filters must be a list.";
  if (raw.length > MAX_FILTERS) return "A webhook accepts 128 filters at most.";
  const filters: HookFilter[] = [];
  for (const f of raw) {
    const path = isRecord(f) && typeof f.path === "string" ? f.path.trim() : "";
    const equals = isRecord(f) && (typeof f.equals === "string" || typeof f.equals === "number" || typeof f.equals === "boolean") ? String(f.equals) : null;
    if (!path || path.length > MAX_PATH || !/^[^.\s]+(\.[^.\s]+)*$/.test(path)) return "Each filter needs a field path such as data.object.status (120 characters at most, no spaces).";
    if (equals === null || equals.length > MAX_VALUE) return "Each filter needs the value its field must equal (300 characters at most).";
    filters.push({ path, equals });
  }
  return { eventType, filters };
}

export const hookFilters = {
  get(routineId: string): HookFilterSettings {
    const r = q.get<{ event_type: string; filters: string }>("SELECT event_type, filters FROM hook_filters WHERE routine_id = ?", routineId);
    if (!r) return { eventType: "", filters: [] };
    let filters: HookFilter[] = [];
    try { const v = JSON.parse(r.filters) as unknown; if (Array.isArray(v)) filters = v.filter((f): f is HookFilter => isRecord(f) && typeof f.path === "string" && typeof f.equals === "string"); } catch { /* unreadable: no filter */ }
    return { eventType: r.event_type, filters };
  },
  set(routineId: string, s: HookFilterSettings) {
    q.run("INSERT INTO hook_filters (routine_id, event_type, filters) VALUES (?, ?, ?) ON CONFLICT(routine_id) DO UPDATE SET event_type = excluded.event_type, filters = excluded.filters",
      routineId, s.eventType, JSON.stringify(s.filters));
  },
  /** Why this call is ignored (a short English reason kept with it), or null when it fits. */
  mismatch(routineId: string, header: HeaderGet, payload: unknown): string | null {
    const s = hookFilters.get(routineId);
    if (s.eventType) {
      const got = eventTypeOf(header, payload);
      if (got.toLowerCase() !== s.eventType.toLowerCase()) return got ? `event type "${got.slice(0, 60)}", expected "${s.eventType}"` : `no event type, expected "${s.eventType}"`;
    }
    for (const f of s.filters) {
      const got = valueAt(payload, f.path);
      if (got !== f.equals) return got === undefined ? `${f.path} is missing` : `${f.path} is "${got.slice(0, 60)}"`;
    }
    return null;
  },
};
