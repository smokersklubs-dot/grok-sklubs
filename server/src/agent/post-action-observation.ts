import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

/** Store only a digest, scoped to the exact live session (never to a global bot or device). */
const digests = new WeakMap<object, string>();
export const screenDigest = (data: string) => createHash("sha256").update(data).digest("hex");
export const lastObservation = (session: object) => digests.get(session);
export const noteObservation = (session: object, data: string) => digests.set(session, screenDigest(data));

export const FAST_OBSERVATION_MS = 120;
export const SETTLED_OBSERVATION_MS = 600;

// Repeated unchanged previews double the read volume without reducing latency.
// Retry a preview after four settled observations, or sooner after an idle gap.
const MISS_LIMIT = 3, SETTLED_READS = 4, IDLE_RESET_MS = 15_000;
const cadence = new WeakMap<object, { misses: number; remaining: number; at: number }>();
function beginObservation(session: object, at: number) {
  const prior = cadence.get(session);
  // Copy on admission. A late completion can only update its own superseded state.
  const state = prior && at >= prior.at && at - prior.at < IDLE_RESET_MS
    ? { ...prior, at } : { misses: 0, remaining: 0, at };
  cadence.set(session, state);
  return state;
}

type Options<T> = {
  current: () => boolean;
  signal?: AbortSignal;
  session?: object;
  fast: boolean;
  read: () => Promise<T>;
  /** True only for a valid new picture different from the last picture seen by this session. */
  changed: (value: T) => boolean;
  usable: (value: T) => boolean;
  now?: () => number;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

/**
 * Native action → observation loop. No input, retry of an input, session acquisition, or provider call.
 * The early picture is explicitly provisional; unchanged frames fall back to the original settle delay.
 * At most two reads; an unsuccessful read never causes a retry. Abort and session loss discard late results.
 */
export async function observeAfterAction<T>(o: Options<T>): Promise<{ value: T; early: boolean } | null> {
  const now = o.now ?? (() => performance.now());
  const wait = o.wait ?? (async (ms, signal) => { await delay(ms, undefined, { signal }); });
  const alive = () => !o.signal?.aborted && o.current();
  const started = now();
  const pause = async (ms: number) => {
    try { await wait(Math.max(0, ms), o.signal); }
    catch (err) { if (!o.signal?.aborted) throw err; }
    return alive();
  };
  if (!alive()) return null;
  const state = o.fast && o.session ? beginObservation(o.session, started) : undefined;
  const probe = o.fast && !state?.remaining;
  if (!await pause(probe ? FAST_OBSERVATION_MS : SETTLED_OBSERVATION_MS)) return null;
  let value = await o.read();
  if (!alive()) return null;
  if (!probe) {
    if (state && o.usable(value)) state.remaining--;
    return { value, early: false };
  }
  const usable = o.usable(value);
  if (!usable || o.changed(value)) {
    if (state) state.misses = 0;
    return { value, early: usable && now() - started < SETTLED_OBSERVATION_MS };
  }
  if (!await pause(SETTLED_OBSERVATION_MS - (now() - started))) return null;
  value = await o.read();
  if (!alive()) return null;
  if (state) {
    state.misses = o.usable(value) ? Math.min(MISS_LIMIT, state.misses + 1) : 0;
    if (state.misses === MISS_LIMIT) state.remaining = SETTLED_READS;
  }
  return { value, early: false };
}
