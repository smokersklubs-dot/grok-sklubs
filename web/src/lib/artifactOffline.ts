/**
 * ART-13 — an open creation keeps working when the connection drops (Atelier preview, app window).
 *
 * Reads: the last data the person approved for this app, kept on this device per account, answer while offline,
 * with the changes still waiting applied on top. Writes: approved as usual, then kept in an outbox and sent in order
 * when the server answers again. Nothing is overwritten on the way back: every write carries the revision it was
 * based on, so a change someone made meanwhile turns the queued one into a conflict, reported to the person.
 * Storage is this device's browser storage (Sklubot's origin), keyed by account; logging out forgets it all.
 * Pure functions with an injected storage, so the rules are testable without a browser.
 */
export type Scope = "personal" | "shared";
export interface KeyStore { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void; key(i: number): string | null; readonly length: number }
export interface Op {
  id: string; at: number; method: "POST" | "PUT" | "DELETE"; path: string; body?: unknown;
  scope: Scope; collection?: string; recordId?: string;
}
export interface FlushResult { sent: Op[]; conflicts: Op[]; refused: Op[]; offline: boolean }

const PREFIX = "sklubot.offline.v1.";
export const CACHE_MAX_BYTES = 512 * 1024;
export const OUTBOX_MAX_OPS = 200;
export const OUTBOX_MAX_BYTES = 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The version a request was made for does not matter to its copy: an update of the code keeps the data. */
export function stripVersion(path: string): string {
  const [base, query = ""] = path.split("?");
  const p = new URLSearchParams(query);
  p.delete("version");
  const rest = p.toString();
  return rest ? `${base}?${rest}` : base;
}
const cacheKey = (account: string, path: string) => `${PREFIX}c.${account}.${stripVersion(path)}`;
const outboxKey = (account: string, token: string) => `${PREFIX}o.${account}.${token}`;

function read<T>(store: KeyStore, key: string): T | undefined {
  try { const s = store.getItem(key); return s === null ? undefined : JSON.parse(s) as T; } catch { return undefined; }
}
function write(store: KeyStore, key: string, value: unknown): boolean {
  try { store.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

/** Keeps the answer to a read the person approved (records list/get, load). Too large: not kept. */
export function remember(store: KeyStore, account: string, path: string, value: unknown): void {
  const text = JSON.stringify(value);
  if (text === undefined || text.length > CACHE_MAX_BYTES) return;
  try { store.setItem(cacheKey(account, path), text); } catch { /* full or refused: simply not kept */ }
}

export function pending(store: KeyStore, account: string, token: string): Op[] {
  const list = read<Op[]>(store, outboxKey(account, token));
  return Array.isArray(list) ? list : [];
}

/** Adds an approved write to the outbox. False when the outbox is full (the person is told; nothing is lost silently). */
export function enqueue(store: KeyStore, account: string, token: string, op: Op): boolean {
  const list = [...pending(store, account, token), op];
  if (list.length > OUTBOX_MAX_OPS || JSON.stringify(list).length > OUTBOX_MAX_BYTES) return false;
  return write(store, outboxKey(account, token), list);
}

type Rec = { id: string; revision: number; value: unknown; createdAt?: number; updatedAt?: number };
const recordsBase = (path: string) => /^\/pages\/([^/?]+)\/records\/(personal|shared)\/([A-Za-z][\w-]{0,63})(?:\/([A-Za-z0-9_-]{1,64}))?(?:\?|$)/.exec(path);
const dataBase = (path: string) => /^\/pages\/([^/?]+)\/data\/(personal|shared)(?:\?|$)/.exec(path);

/** The answer to a read while offline: the last copy, with the queued changes applied. undefined: no copy here. */
export function recall(store: KeyStore, account: string, path: string): unknown {
  const cached = read<unknown>(store, cacheKey(account, path));
  const r = recordsBase(path), d = dataBase(path);
  const token = decodeURIComponent((r ?? d)?.[1] ?? "");
  const ops = token ? pending(store, account, token) : [];
  if (d) {
    const last = [...ops].reverse().find((o) => o.method === "PUT" && dataBase(o.path)?.[2] === d[2]);
    if (last) { const b = last.body as { value: unknown; revision: number }; return { revision: b.revision + 1, value: b.value }; }
    return cached;
  }
  if (!r) return cached;
  const [, , scope, collection, id] = r;
  const mine = ops.filter((o) => o.scope === scope && o.collection === collection);
  if (id) {
    let rec = cached as Rec | undefined;
    for (const o of mine.filter((o) => o.recordId === id)) rec = applied(rec, o);
    return rec;
  }
  const list = cached as { records: Rec[]; total: number; hasMore: boolean } | undefined;
  const query = new URLSearchParams(path.split("?")[1] ?? "");
  // A search, a filter or a later page cannot be recomputed here: the copy is shown as it was loaded.
  if (!list || query.has("q") || query.get("offset") && query.get("offset") !== "0" || [...query.keys()].some((k) => k.startsWith("where."))) return list;
  let records = [...list.records], total = list.total;
  for (const o of mine) {
    const at = records.findIndex((x) => x.id === o.recordId);
    const next = applied(at >= 0 ? records[at] : undefined, o);
    if (at >= 0 && next) records[at] = next;
    else if (at >= 0) { records.splice(at, 1); total--; }
    else if (next) { records = [next, ...records]; total++; }
  }
  return { ...list, records, total };
}
function applied(rec: Rec | undefined, o: Op): Rec | undefined {
  const b = o.body as { value?: unknown; revision?: number } | undefined;
  if (o.method === "DELETE") return undefined;
  if (o.method === "POST") return rec ?? { id: o.recordId!, revision: 1, value: b?.value, createdAt: o.at, updatedAt: o.at };
  return { ...(rec ?? { id: o.recordId!, createdAt: o.at }), revision: (b?.revision ?? 0) + 1, value: b?.value, updatedAt: o.at };
}

/** The answer the app gets for a queued write: what the server would answer if nothing else changes meanwhile. */
export function queuedAnswer(op: Op): unknown {
  const b = op.body as { value?: unknown; revision?: number } | undefined;
  if (op.method === "DELETE") return { ok: true, queued: true };
  if (!op.collection) return { revision: (b?.revision ?? 0) + 1, value: b?.value, queued: true };
  return { id: op.recordId, revision: op.method === "POST" ? 1 : (b?.revision ?? 0) + 1, value: b?.value, queued: true };
}

/** An id for a record created offline, so the app can refer to it before the server has seen it. */
export function localId(random: () => number = Math.random): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 20; i++) s += chars[Math.floor(random() * chars.length)];
  return ID.test(s) ? s : "offline" + Date.now();
}

/** Allocate the record id before the first POST. Its response can be lost after the server commits. */
export function createBody(recordId: string | undefined, value: unknown) {
  return { id: recordId ?? localId(), value };
}

type Send = (op: Op) => Promise<unknown>;

/** Preview and installed windows can open the same outbox. Serialize drains across tabs where supported. */
export async function flush(store: KeyStore, account: string, token: string, send: Send): Promise<FlushResult> {
  const drain = () => sendPending(store, account, token, send);
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(outboxKey(account, token), drain) : drain();
}

/** The account and app are already scoped by the queue key. A single value has no collection or record id. */
function sameTarget(a: Op, b: Op): boolean {
  return a.scope === b.scope && a.collection === b.collection && a.recordId === b.recordId;
}

async function sendPending(store: KeyStore, account: string, token: string, send: Send): Promise<FlushResult> {
  const out: FlushResult = { sent: [], conflicts: [], refused: [], offline: false };
  const key = outboxKey(account, token);
  for (;;) {
    const [op] = pending(store, account, token);
    if (!op) break;
    let failed: Op[] | undefined;
    try { await send(op); out.sent.push(op); }
    catch (e) {
      const status = (e as { status?: number })?.status;
      // Preserve FIFO on connection loss, throttling or a temporary server failure.
      if (!status || status === 408 || status === 425 || status === 429 || status >= 500) {
        out.offline = true;
        break;
      }
      failed = status === 409 ? out.conflicts : out.refused;
      failed.push(op);
    }
    const current = pending(store, account, token);
    if (current[0]?.id !== op.id) break; // signed out, or the queue changed while waiting
    // A later optimistic revision might accidentally match someone else's new server revision.
    // Remove the rejected chain in one storage update, even if a different entry later goes offline.
    const rest = current.slice(1).filter((next) => {
      if (!failed || !sameTarget(op, next)) return true;
      failed.push(next);
      return false;
    });
    try {
      if (rest.length) {
        if (!write(store, key, rest)) break; // never spin on a failed acknowledgement
      } else store.removeItem(key);
    } catch { break; }
  }
  return out;
}

/** Logging out: every copy and every queued change of every account on this device. */
export function forgetAll(store: KeyStore): void {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k?.startsWith(PREFIX)) keys.push(k); }
  for (const k of keys) store.removeItem(k);
}

/** The browser's storage, or nothing (private mode, blocked): then offline simply does not apply. */
export function deviceStore(): KeyStore | null {
  try { const s = globalThis.localStorage; s.getItem(PREFIX); return s; } catch { return null; }
}
