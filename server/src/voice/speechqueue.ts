import { MAX_SPEECH_BYTES } from "./pcmstream.ts";
import { wavDurationMs } from "./vad.ts";
import type { VisemeAligner } from "./visemeAligner.js";
import { parseVisemeTrack, type VisemeTrack } from "../clientshared/companionVisemes.ts";

/** File synthesis stays callable for previews/notes; calls opt into the stream when the same provider supports it. */
export type Tts = ((text: string, signal?: AbortSignal) => Promise<Buffer>) & {
  stream?: (text: string, signal?: AbortSignal) => AsyncIterable<Buffer>;
};

export const PLAYBACK_WINDOW = { chunks: 12, ms: 2400, bytes: 256 * 1024 } as const;
export const MAX_QUEUED_SPEECH = 32;
const MAX_QUEUED_CHARS = 16_000;
const PREFETCH = 2;
const SPEECH_TIMEOUT_MS = 30_000;

interface Output {
  audio(id: number, wav: Buffer, text: string, visemes?: VisemeTrack): void;
  error(error: unknown): void;
}
interface Job { text: string; signal: AbortSignal; release?: () => void }

/** A wait which settles on cancellation even if a legacy provider forgets to reject its pending promise. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => { signal.removeEventListener("abort", abort); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
    work.then((value) => { signal.removeEventListener("abort", abort); resolve(value); }, (err) => { signal.removeEventListener("abort", abort); reject(err); });
    if (signal.aborted) abort();
  });
}

/**
 * VoiceSession's ordered output queue. File providers retain two-request prefetch; a streaming provider is pulled
 * only by the sentence at the head. Playback acknowledgements bound the bytes queued in all existing clients.
 * Every instance belongs to one call: no shared audio, keys, quota, transcript, or acknowledgements.
 */
export class SpeechQueue {
  private readonly tts: Tts;
  private readonly output: Output;
  private cut = new AbortController();
  private closed = false;
  private tail: Promise<void> = Promise.resolve();
  private jobs = new Set<Job>();
  private chars = 0;
  private nextId = 0;
  private unplayed = new Map<number, { bytes: number; ms: number }>();
  private wakes = new Set<() => void>();
  private prefetching = 0;
  private slots = new Set<() => void>();

  constructor(tts: Tts, output: Output, private align?: VisemeAligner) { this.tts = tts; this.output = output; }

  get speaking() { return this.jobs.size > 0 || this.unplayed.size > 0; }
  idle() { return this.tail; }
  played(id: number) { if (this.unplayed.delete(id)) this.wake(this.wakes); }

  interrupt() {
    this.cut.abort();
    this.cut = new AbortController();
    // A provider ignoring abort must never hold the next turn behind its old, unresolved iterator.next().
    this.tail = Promise.resolve();
    this.jobs.clear();
    this.chars = 0;
    this.unplayed.clear();
    this.wake(this.wakes);
    this.wake(this.slots);
  }
  close() { this.closed = true; this.interrupt(); }

  enqueue(text: string) {
    if (this.closed) return;
    if (this.jobs.size >= MAX_QUEUED_SPEECH || this.chars + text.length > MAX_QUEUED_CHARS) {
      this.output.error(new Error("speech: too much queued text"));
      return;
    }
    const job: Job = { text, signal: this.cut.signal };
    this.jobs.add(job);
    this.chars += text.length;
    const file = this.tts.stream ? null : this.file(job);
    file?.catch(() => undefined); // errors are reported in sentence order below
    this.tail = this.tail.then(async () => {
      const deadline = AbortSignal.timeout(SPEECH_TIMEOUT_MS);
      const signal = AbortSignal.any([job.signal, deadline]);
      try {
        if (job.signal.aborted || this.closed) return;
        if (this.tts.stream) {
          await this.stream(text, signal);
        } else {
          const wav = await abortable(file!, signal);
          await this.deliver(wav, text, signal);
        }
      } catch (error) {
        if (!job.signal.aborted && !this.closed) this.output.error(error);
      } finally {
        job.release?.();
        if (this.jobs.delete(job)) this.chars -= text.length;
      }
    });
  }

  private wake(waiters: Set<() => void>) { for (const resolve of [...waiters]) resolve(); }

  private async stream(text: string, signal: AbortSignal) {
    const iterator = this.tts.stream!(text, signal)[Symbol.asyncIterator]();
    let done = false;
    let first = true;
    try {
      for (;;) {
        signal.throwIfAborted();
        const piece = await abortable(Promise.resolve(iterator.next()), signal);
        if (piece.done) { done = true; break; }
        await this.deliver(piece.value, first ? text : "", signal);
        first = false;
      }
    } finally {
      // An async generator may defer return() until its pending next() settles. It cannot hold call teardown hostage.
      if (!done) void Promise.resolve().then(() => iterator.return?.()).catch(() => undefined);
    }
  }

  private wait(waiters: Set<() => void>, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => { waiters.delete(done); signal.removeEventListener("abort", abort); };
      const done = () => { cleanup(); resolve(); };
      const abort = () => { cleanup(); reject(signal.reason); };
      waiters.add(done);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
  }

  private async file(job: Job): Promise<Buffer> {
    while (this.prefetching >= PREFETCH) await this.wait(this.slots, job.signal);
    job.signal.throwIfAborted();
    this.prefetching++;
    let released = false;
    job.release = () => { if (!released) { released = true; this.prefetching--; this.wake(this.slots); } };
    const signal = AbortSignal.any([job.signal, AbortSignal.timeout(SPEECH_TIMEOUT_MS)]);
    try {
      const wav = await abortable(this.tts(job.text, signal), signal);
      if (wav.length > MAX_SPEECH_BYTES) throw new Error("speech: audio response exceeds byte limit");
      return wav;
    } catch (error) { job.release(); throw error; }
  }

  private async deliver(wav: Buffer, text: string, signal: AbortSignal) {
    if (!wav.length || wav.length > MAX_SPEECH_BYTES) throw new Error("speech: invalid audio size");
    const ms = wavDurationMs(wav);
    // A sub-millisecond PCM tail is valid; reject only malformed/empty audio without requiring a positive rounded duration.
    if (wav.length <= 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") throw new Error("speech: invalid WAV container");
    for (;;) {
      signal.throwIfAborted();
      if (this.closed) return;
      const pending = [...this.unplayed.values()];
      // A legacy whole sentence may exceed the window by itself. Only one such file may be outstanding.
      if (!pending.length || (pending.length < PLAYBACK_WINDOW.chunks &&
        pending.reduce((n, p) => n + p.bytes, wav.length) <= PLAYBACK_WINDOW.bytes &&
        pending.reduce((n, p) => n + p.ms, ms) <= PLAYBACK_WINDOW.ms)) break;
      await this.wait(this.wakes, signal);
    }
    // A streaming chunk is not an utterance, so never guess its missing phonetic context.
    let visemes: VisemeTrack | null = null;
    if (this.align && !this.tts.stream) {
      try { visemes = parseVisemeTrack(await this.align(wav, signal), ms); } catch { /* audio-only fallback */ }
      signal.throwIfAborted();
      if (this.closed) return;
    }
    const id = ++this.nextId;
    this.unplayed.set(id, { bytes: wav.length, ms });
    if (visemes) this.output.audio(id, wav, text, visemes);
    else this.output.audio(id, wav, text);
  }
}

