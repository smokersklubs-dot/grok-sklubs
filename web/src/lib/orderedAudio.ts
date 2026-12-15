/** Serializes decoding, not playback: each decoded chunk can be scheduled while the next one is decoded. */
export interface OrderedAudioQueue<T> {
  enqueue(item: T): boolean;
  /** Drops waiting work. The caller must invalidate playback tickets for an already running decode. */
  clear(): void;
  readonly pending: number;
}

export function createOrderedAudioQueue<T>(
  run: (item: T) => Promise<void>,
  options: { limit?: number; onError?: (error: unknown, item: T) => void } = {},
): OrderedAudioQueue<T> {
  const limit = options.limit ?? 16;
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Invalid audio queue limit");
  let epoch = 0;
  let running = false;
  let waiting: T[] = [];

  function pump(generation: number): void {
    if (generation !== epoch || running || !waiting.length) return;
    const item = waiting.shift()!;
    running = true;
    void Promise.resolve().then(() => {
      if (generation === epoch) return run(item);
    }).catch((error: unknown) => {
      if (generation === epoch) options.onError?.(error, item);
    }).finally(() => {
      if (generation !== epoch) return;
      running = false;
      pump(generation);
    });
  }

  return {
    enqueue(item) {
      if (waiting.length + Number(running) >= limit) return false;
      waiting.push(item);
      pump(epoch);
      return true;
    },
    clear() { epoch++; waiting = []; running = false; },
    get pending() { return waiting.length + Number(running); },
  };
}
