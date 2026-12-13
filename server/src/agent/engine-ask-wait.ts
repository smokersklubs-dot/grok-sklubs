/**
 * Stop waiting at the caller's deadline without discarding the underlying work. An executing CLI keeps its lock
 * and computer hold until the host confirms it has exited. A hold acquired after cancellation is released.
 */
export function waitWithEngineAbort<T>(work: Promise<T>, signal: AbortSignal, onLate?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let cancelled = false;
    const abort = () => { cancelled = true; signal.removeEventListener("abort", abort); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
    work.then((value) => {
      signal.removeEventListener("abort", abort);
      if (cancelled) { try { onLate?.(value); } catch { /* the cancelled caller is already settled */ } return; }
      resolve(value);
    }, (error) => { signal.removeEventListener("abort", abort); reject(error); });
    if (signal.aborted) abort();
  });
}
