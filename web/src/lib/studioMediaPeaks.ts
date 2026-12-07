/**
 * Pictures of the media for the timeline and the media bin: the loudness curve of a sound (waveform) and small
 * frames of a video (filmstrip). Both are computed once per file in the browser, kept in memory, and shared by every
 * clip that uses the file. Nothing is sent anywhere: the files come from the bot's own library.
 */
import { mediaUrl } from "./studioStory.ts";

/** Loudness samples per second of sound (enough for the deepest zoom of the timeline). */
export const PEAKS_PER_SECOND = 60;
const MAX_SOUND_BYTES = 40_000_000;
const peaks = new Map<string, Promise<Float32Array | null>>();
const frames = new Map<string, Promise<string | null>>();
let audioContext: AudioContext | null = null;

/** The peak level (0 to 1) of each 1/60 s of a sound file, or null when it cannot be read. */
export function soundPeaks(bot: string, path: string): Promise<Float32Array | null> {
  const id = bot + "\n" + path;
  let job = peaks.get(id);
  if (!job) {
    job = (async () => {
      try {
        const response = await fetch(mediaUrl(bot, path), { credentials: "same-origin" });
        if (!response.ok) return null;
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength > MAX_SOUND_BYTES) return null;
        const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Context) return null;
        audioContext ??= new Context();
        const sound = await audioContext.decodeAudioData(bytes);
        const step = Math.max(1, Math.floor(sound.sampleRate / PEAKS_PER_SECOND));
        const out = new Float32Array(Math.ceil(sound.length / step));
        for (let ch = 0; ch < sound.numberOfChannels; ch++) {
          const data = sound.getChannelData(ch);
          for (let i = 0; i < out.length; i++) {
            let top = 0;
            const end = Math.min(data.length, (i + 1) * step);
            for (let j = i * step; j < end; j += 4) { const v = Math.abs(data[j]); if (v > top) top = v; }
            if (top > out[i]) out[i] = top;
          }
        }
        return out;
      } catch { return null; }
    })();
    peaks.set(id, job);
  }
  return job;
}

/** Draw the waveform of `samples` between `from` and `to` seconds of the source into a canvas sized by CSS. */
export function drawWave(canvas: HTMLCanvasElement, samples: Float32Array, from: number, to: number, color: string) {
  const ratio = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(canvas.clientWidth * ratio)), h = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = color;
  const perPx = (to - from) * PEAKS_PER_SECOND / w, mid = h / 2;
  for (let x = 0; x < w; x++) {
    const a = Math.floor(from * PEAKS_PER_SECOND + x * perPx), b = Math.max(a + 1, Math.floor(from * PEAKS_PER_SECOND + (x + 1) * perPx));
    let top = 0;
    for (let i = a; i < b && i < samples.length; i++) if (samples[i] > top) top = samples[i];
    // A gentle curve so quiet speech is still visible next to loud music.
    const bar = Math.max(1, Math.sqrt(top) * (h - 2) / 2);
    ctx.fillRect(x, mid - bar, 1, bar * 2);
  }
}

// One video element per file decodes the frames, one at a time, in the order they were asked for.
const queue: (() => Promise<void>)[] = [];
let running = false;
async function pump() {
  if (running) return;
  running = true;
  while (queue.length) await queue.shift()!().catch(() => {});
  running = false;
}
const players = new Map<string, HTMLVideoElement>();
function playerOf(bot: string, path: string) {
  const id = bot + "\n" + path;
  let el = players.get(id);
  if (!el) {
    el = document.createElement("video");
    el.muted = true; el.preload = "auto"; el.crossOrigin = "anonymous"; el.playsInline = true;
    el.src = mediaUrl(bot, path);
    players.set(id, el);
  }
  return el;
}
const wait = (el: HTMLVideoElement, event: "loadeddata" | "seeked") => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { clean(); reject(Error("timeout")); }, 8000);
  const ok = () => { clean(); resolve(); }, fail = () => { clean(); reject(Error("unreadable")); };
  const clean = () => { clearTimeout(timer); el.removeEventListener(event, ok); el.removeEventListener("error", fail); };
  el.addEventListener(event, ok); el.addEventListener("error", fail);
});

/** Frames are taken every half second of the source: the timeline asks for the nearest one. */
export const FRAME_STEP = 0.5;
/** A small JPEG of the video `path` at `seconds` (rounded to FRAME_STEP), or null when the browser cannot read it. */
export function videoFrame(bot: string, path: string, seconds: number): Promise<string | null> {
  const t = Math.max(0, Math.round(seconds / FRAME_STEP) * FRAME_STEP);
  const id = bot + "\n" + path + "\n" + t;
  let job = frames.get(id);
  if (!job) {
    job = new Promise<string | null>(resolve => {
      queue.push(async () => {
        try {
          const el = playerOf(bot, path);
          if (el.readyState < 2) await wait(el, "loadeddata");
          const at = Math.min(t, Math.max(0, (el.duration || t) - 0.05));
          if (Math.abs(el.currentTime - at) > 0.01) { const done = wait(el, "seeked"); el.currentTime = at; await done; }
          const h = 72, w = Math.max(1, Math.round(h * (el.videoWidth || 16) / (el.videoHeight || 9)));
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          canvas.getContext("2d")!.drawImage(el, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", 0.7));
        } catch { resolve(null); }
      });
      void pump();
    });
    frames.set(id, job);
  }
  return job;
}
