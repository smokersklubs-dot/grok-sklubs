/**
 * Phone audio for Twilio Media Streams (https://www.twilio.com/docs/voice/media-streams/websocket-messages): the line
 * carries 8 kHz, 8-bit G.711 μ-law, base64-encoded, in both directions. The voice loop (voice/session.ts) listens at
 * 16 kHz 16-bit PCM and the bot's voice comes out as a WAV at whatever rate its speech service uses: these helpers convert
 * between the two. G.711 μ-law per ITU-T G.711 (the classic segment encoder, bias 0x84, clip 32635).
 */

const BIAS = 0x84;
const CLIP = 32635;

/** One 16-bit sample to a μ-law byte. */
export function linearToMulaw(sample: number): number {
  let s = Math.max(-32768, Math.min(32767, Math.round(sample)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; mask >>= 1) exponent--;
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

/** One μ-law byte to a 16-bit sample. */
export function mulawToLinear(byte: number): number {
  const u = ~byte & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  const sample = (((mantissa << 3) + BIAS) << exponent) - BIAS;
  return sign ? -sample : sample;
}

export function mulawDecode(bytes: Buffer): Int16Array {
  const out = new Int16Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = mulawToLinear(bytes[i]);
  return out;
}
export function mulawEncode(pcm: Int16Array): Buffer {
  const out = Buffer.alloc(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = linearToMulaw(pcm[i]);
  return out;
}

/** Linear resampling (enough for speech on a phone line, whose band stops at 3.4 kHz). */
export function resample(pcm: Int16Array, from: number, to: number): Int16Array {
  if (from === to || !pcm.length) return pcm;
  const n = Math.max(1, Math.round((pcm.length * to) / from));
  const out = new Int16Array(n);
  const step = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * step;
    const j = Math.floor(x);
    const a = pcm[Math.min(j, pcm.length - 1)], b = pcm[Math.min(j + 1, pcm.length - 1)];
    out[i] = Math.round(a + (b - a) * (x - j));
  }
  return out;
}

/** The PCM of a 16-bit WAV (first channel when stereo) and its rate, or null when it is not one. */
export function parseWav(wav: Buffer): { rate: number; pcm: Int16Array } | null {
  if (wav.length < 44 || wav.toString("latin1", 0, 4) !== "RIFF" || wav.toString("latin1", 8, 12) !== "WAVE") return null;
  let off = 12, rate = 0, channels = 1, bits = 16, data: Buffer | null = null;
  while (off + 8 <= wav.length) {
    const id = wav.toString("latin1", off, off + 4);
    const size = wav.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === "fmt ") { channels = wav.readUInt16LE(body + 2); rate = wav.readUInt32LE(body + 4); bits = wav.readUInt16LE(body + 14); }
    else if (id === "data") { data = wav.subarray(body, Math.min(wav.length, body + size)); break; }
    off = body + size + (size % 2);
  }
  if (!data || !rate || bits !== 16 || channels < 1) return null;
  const frames = Math.floor(data.length / (2 * channels));
  const pcm = new Int16Array(frames);
  for (let i = 0; i < frames; i++) pcm[i] = data.readInt16LE(i * 2 * channels);
  return { rate, pcm };
}

/** 20 ms of phone audio. */
export const FRAME_BYTES = 160;

/** A WAV from the bot's voice, as the base64 μ-law payloads of 20 ms each that Twilio plays in order. */
export function wavToPhoneFrames(wav: Buffer): string[] {
  const w = parseWav(wav);
  if (!w) return [];
  const bytes = mulawEncode(resample(w.pcm, w.rate, 8000));
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += FRAME_BYTES) out.push(bytes.subarray(i, i + FRAME_BYTES).toString("base64"));
  return out;
}

/** A base64 μ-law payload from the line, as 16 kHz PCM for the voice loop. */
export const phonePayloadToPcm16k = (payload: string) => resample(mulawDecode(Buffer.from(payload, "base64")), 8000, 16000);
