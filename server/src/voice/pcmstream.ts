import { wavOf } from "./vad.ts";

/** Limits apply while reading, before concatenation. About 175 seconds of 24 kHz mono PCM. */
export const MAX_SPEECH_BYTES = 8 * 1024 * 1024;
export const SPEECH_CHUNK_MS = 200;
export const FIRST_SPEECH_CHUNK_MS = 50;

/**
 * Pull bytes only when the caller asks. Cancellation also cancels a pending read, including while the consumer is
 * waiting for playback credit. Returning early, an HTTP failure, and a byte limit all release the reader's lock.
 */
export async function* audioBytes(body: ReadableStream<Uint8Array> | null, signal?: AbortSignal, maxBytes = MAX_SPEECH_BYTES): AsyncGenerator<Uint8Array> {
  if (!body) throw new Error("speech: empty response body");
  const reader = body.getReader();
  let done = false;
  let cancelled = false;
  let bytes = 0;
  const cancel = () => {
    if (cancelled || done) return;
    cancelled = true;
    // Do not wait on a remote cancel acknowledgement: it must not block hang-up or a new turn.
    void reader.cancel(signal?.reason).catch(() => undefined);
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    signal?.throwIfAborted();
    for (;;) {
      const part = await reader.read();
      signal?.throwIfAborted();
      if (part.done) { done = true; break; }
      bytes += part.value.byteLength;
      if (bytes > maxBytes) throw new Error("speech: audio response exceeds byte limit");
      if (part.value.byteLength) yield part.value;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

/** File consumers keep the old one-WAV contract, with a bound and the same cancellation as streaming consumers. */
export async function collectAudio(body: ReadableStream<Uint8Array> | null, signal?: AbortSignal): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of audioBytes(body, signal)) parts.push(Buffer.from(part));
  return Buffer.concat(parts);
}

/**
 * Signed 16-bit little-endian mono PCM becomes independently decodable WAVs: 50 ms first, then 200 ms each, with a
 * shorter tail. Aggregate tiny HTTP fragments rather than creating one-sample WAVs. An HTTP fragment may end halfway
 * through a sample: retain its last byte for the next fragment, never drop or repeat samples mid-stream.
 * A dangling final byte is an invalid stream; audio already delivered is never replayed through a fallback request.
 */
export async function* pcmWavs(body: ReadableStream<Uint8Array> | null, sampleRate: number, signal?: AbortSignal): AsyncGenerator<Buffer> {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 48000) throw new Error("speech: invalid PCM sample rate");
  const maxChunk = Math.floor(sampleRate * SPEECH_CHUNK_MS / 1000) * 2;
  const pcm = new Int16Array(maxChunk / 2);
  const bytes = Buffer.from(pcm.buffer);
  let target = Math.floor(sampleRate * FIRST_SPEECH_CHUNK_MS / 1000) * 2;
  let used = 0;
  let samples = 0;
  for await (const part of audioBytes(body, signal)) {
    let at = 0;
    while (at < part.byteLength) {
      const size = Math.min(target - used, part.byteLength - at);
      bytes.set(part.subarray(at, at + size), used);
      at += size;
      used += size;
      if (used === target) {
        samples += used / 2;
        yield wavOf(pcm.subarray(0, used / 2), sampleRate);
        signal?.throwIfAborted();
        used = 0;
        target = maxChunk;
      }
    }
  }
  const even = used - used % 2;
  if (even) { samples += even / 2; yield wavOf(pcm.subarray(0, even / 2), sampleRate); signal?.throwIfAborted(); }
  if (used % 2) throw new Error("speech: incomplete 16-bit PCM sample");
  if (!samples) throw new Error("speech: empty PCM response");
}
