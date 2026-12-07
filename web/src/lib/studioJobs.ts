import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, enc } from "../api";

/**
 * The studio's background jobs seen from the editor (server/src/studiotasks.ts): voice cleaning, reading a rush,
 * finding cuts. A job keeps running on the server when the page is left; coming back finds it again by its kind and
 * key (the clip's file, the project), follows its progress, and gets its result once.
 */
export type StudioJobKind = "clean" | "rush" | "rough" | "stock" | "pacing";
export interface StudioJob<R = unknown> {
  id: string;
  kind: StudioJobKind;
  key: string;
  state: "queued" | "working" | "ready" | "failed" | "cancelled";
  stage: string;
  /** Jobs before this one in the server's queue. */
  ahead: number;
  input: Record<string, unknown>;
  /** Rough length of the work, and how long it has run (seconds). */
  estimate: number;
  elapsed: number;
  result?: R;
  error?: string;
  code?: string;
}

export const jobActive = (job: { state: string } | null | undefined) => job?.state === "queued" || job?.state === "working";
const base = (bot: string) => "/bots/" + enc(bot) + "/studio-tasks";

/**
 * Follows the latest job of `kind` for `key` (null: none to look for, undefined: any key of this bot). `onReady` gets a result seen arriving while
 * the editor was open; return true to forget the job on the server (its result is applied). A job found already
 * finished when coming back is left in `job`, for the panel to offer it (apply, retry or close).
 */
export function useStudioJob<R>(bot: string, kind: StudioJobKind, key: string | null | undefined, onReady?: (job: StudioJob<R>) => boolean | void) {
  const [job, setJob] = useState<StudioJob<R> | null>(null);
  const [error, setError] = useState("");
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => {
    setJob(null);
    if (key === null || !bot) return;
    const abort = new AbortController();
    api<{ tasks: StudioJob<R>[] }>("GET", base(bot) + "?" + new URLSearchParams({ kind, ...(key === undefined ? {} : { key }) }), undefined, abort.signal)
      .then(r => { if (!abort.signal.aborted) setJob(current => current ?? r?.tasks?.[0] ?? null); })
      .catch(() => { /* nothing to resume */ });
    return () => abort.abort();
  }, [bot, kind, key]);
  const active = jobActive(job);
  useEffect(() => {
    if (!job || !active) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const next = await api<StudioJob<R>>("GET", base(bot) + "/" + enc(job.id));
        if (!live) return;
        setError("");
        if (next.state === "ready" && ready.current?.(next)) {
          setJob(null);
          void api("DELETE", base(bot) + "/" + enc(job.id)).catch(() => {});
          return;
        }
        setJob(next);
        if (jobActive(next)) timer = setTimeout(refresh, 2000);
      } catch (e) {
        if (!live) return;
        if (e instanceof ApiError && e.status === 404) { setJob(null); return; }
        timer = setTimeout(refresh, 5000);
      }
    };
    timer = setTimeout(refresh, 1200);
    return () => { live = false; clearTimeout(timer); };
  }, [bot, job?.id, active]);
  /** Asks the server; a 202 answer is a job to follow, any other answer is the immediate result. */
  const start = useCallback(async <T,>(path: string, body: unknown): Promise<T | undefined> => {
    setError("");
    const r = await api<{ job?: StudioJob<R> } & T>("POST", path, body);
    if (r && typeof r === "object" && "job" in r && r.job) { setJob(r.job); return undefined; }
    return r as T;
  }, []);
  const cancel = useCallback(async () => {
    if (!job) return;
    try { setJob(await api<StudioJob<R>>("POST", base(bot) + "/" + enc(job.id) + "/cancel")); }
    catch (e) { setError(e instanceof Error ? e.message : ""); }
  }, [bot, job]);
  const forget = useCallback(() => {
    if (job) void api("DELETE", base(bot) + "/" + enc(job.id)).catch(() => {});
    setJob(null);
  }, [bot, job]);
  return { job, error, setError, start, cancel, forget };
}

/** Elapsed seconds that keep counting between two answers of the server, for a smooth progress bar. */
export function useTicking(active: boolean, elapsed: number) {
  const [now, setNow] = useState(() => Date.now());
  const since = useRef({ at: Date.now(), elapsed });
  useEffect(() => { since.current = { at: Date.now(), elapsed }; setNow(Date.now()); }, [elapsed]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return active ? since.current.elapsed + Math.max(0, now - since.current.at) / 1000 : elapsed;
}
