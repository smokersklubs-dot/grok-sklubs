import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

/** Store only a digest, scoped to the exact live session (never to a global bot or device). */
const digests = new WeakMap<object, string>();
export const screenDigest = (data: string) => createHash("sha256").update(data).digest("hex");
export const lastObservation = (session: object) => digests.get(session);
export const noteObservation = (session: object, data: string) => digests.set(session, screenDigest(data));

export const FAST_OBSERVATION_MS = 120;
export const SETTLED_OBSERVATION_MS = 600;

type Options<T> = {
  current: () => boolean;
  signal?: AbortSignal;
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
  if (!alive() || !await pause(o.fast ? FAST_OBSERVATION_MS : SETTLED_OBSERVATION_MS)) return null;
  let value = await o.read();
  if (!alive()) return null;
  if (!o.fast || !o.usable(value)) return { value, early: false };
  if (o.changed(value)) return { value, early: now() - started < SETTLED_OBSERVATION_MS };
  if (!await pause(SETTLED_OBSERVATION_MS - (now() - started))) return null;
  value = await o.read();
  return alive() ? { value, early: false } : null;
}
