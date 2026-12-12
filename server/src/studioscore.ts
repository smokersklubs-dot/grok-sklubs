import { pairedScore } from "./scoreworker.js";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { ToolContext } from "./agent/tools.js";
import { labelAiAudio } from "./aiaudio.js";
import { storeBytes } from "./computer.js";
import { clipLength } from "./studioclips.js";
import type { StudioStory } from "./videostudio.js";

export const composeSchema = {
  type: "string",
  minLength: 3,
  maxLength: 700,
  description:
    "Only when the owner asks for new music for this video. Describe the instrumental style, instruments, progression and ending. No private information or lyrics. Local ACE-Step, no paid fallback. Omit for direct sound or an existing track.",
};

export function scoreProblem(brief: unknown, seconds: number, c: ToolContext) {
  if (c.bot.userId !== c.user.id || (c.origin && c.origin !== "user") || c.depth !== 0)
    return "Only the owner can request a score for a video.";
  if (typeof brief !== "string" || brief.trim().length < 3 || brief.length > 700)
    return "Give a musical direction in 3–700 characters.";
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300.001)
    return "Local scoring is limited to five minutes per video. Supply a track for longer edits.";
}

let busy = false;
export async function videoScore(brief: string, seconds: number, c: ToolContext) {
  const error = scoreProblem(brief, seconds, c);
  if (error) return { error };
  const port = Number(process.env.STUDIO_ACESTEP_PORT);
  if (busy) return { error: "Local scoring is already in progress. Try again after the current video." };
  busy = true;
  try {
    const signal = AbortSignal.any([c.signal, AbortSignal.timeout(180000)]);
    const remote = pairedScore(c.user.id, brief.trim(), seconds, signal);
    if (remote) {
      const wav = scoreWav(await remote, seconds);
      if (!wav) return { error: "Generated soundtrack invalid, silent or too short. No video saved." };
      signal.throwIfAborted();
      return { path: storeBytes(c.bot.id, "audio", "score-" + randomUUID() + ".wav", labelAiAudio(wav).bytes).path };
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return {
        error:
          "Local ACE-Step unavailable. Configure STUDIO_ACESTEP_PORT on the server or attach a soundtrack. No paid fallback.",
      };
    const host = "http://127.0.0.1:" + port;
    const request = async (path: string, body?: object) => {
      const key = process.env.STUDIO_ACESTEP_KEY;
      const response = await fetch(host + path, {
        signal,
        redirect: "error",
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: "Bearer " + key } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok || !response.body) throw Error();
      const limit = body ? 1024 * 1024 : Math.ceil(Math.max(12, seconds + 3) * 384000) + 65536;
      const reader = response.body.getReader(),
        chunks: Buffer[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
          await reader.cancel();
          throw Error();
        }
        chunks.push(Buffer.from(value));
      }
      return Buffer.concat(chunks);
    };
    const post = async (path: string, body: object) => JSON.parse((await request(path, body)).toString()).data;
    const { task_id } = await post("/release_task", {
      prompt: "Instrumental film score, no vocals. " + brief.trim(),
      lyrics: "[Instrumental]",
      audio_duration: Math.max(10, Math.ceil(seconds + 0.25)),
      audio_format: "wav",
      batch_size: 1,
      thinking: false,
      use_cot_caption: false,
      use_cot_language: false,
      use_cot_metas: false,
    });
    if (typeof task_id !== "string" || !task_id) throw Error();
    for (;;) {
      const [job] = await post("/query_result", { task_id_list: [task_id] });
      if (!job || job.task_id !== task_id) throw Error();
      if (job.status === 0) {
        await wait(1500, undefined, { signal });
        continue;
      }
      if (job.status !== 1) throw Error();
      const [item] = typeof job.result === "string" ? JSON.parse(job.result) : job.result;
      if (typeof item?.file !== "string" || !item.file.startsWith("/v1/audio?path=")) throw Error();
      const wav = scoreWav(await request(item.file), seconds);
      if (!wav) return { error: "Generated soundtrack invalid, silent or too short. No video saved." };
      signal.throwIfAborted();
      const track = storeBytes(c.bot.id, "audio", "score-" + randomUUID() + ".wav", labelAiAudio(wav).bytes);
      return { path: track.path };
    }
  } catch {
    return {
      error: "Local music generation failed or stopped. No project changed. Check ACE-Step or provide a track.",
    };
  } finally {
    busy = false;
  }
}

// The same ACE-Step wav option returns PCM16 or float32 depending on the audio backend.
// Keep channels and sample rate, fit the timeline and avoid a click at the cut.
function scoreWav(b: Buffer, seconds: number): Buffer | null {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WAVE") return null;
  let hz = 0, channels = 0, step = 0;
  for (let p = 12; p + 8 <= b.length;) {
    const id = b.toString("latin1", p, p + 4), size = b.readUInt32LE(p + 4);
    p += 8;
    if (p + size > b.length) return null;
    if (id === "fmt ") {
      if (size < 16 || step) return null;
      const format = b.readUInt16LE(p), bits = b.readUInt16LE(p + 14);
      step = format === 3 && bits === 32 ? 4 : format === 1 && bits === 16 ? 2 : 0;
      channels = b.readUInt16LE(p + 2);
      hz = b.readUInt32LE(p + 4);
      if (!step || ![1, 2].includes(channels) || hz < 16000 || hz > 48000 || b.readUInt16LE(p+12) !== channels*step) return null;
    } else if (id === "data") {
      const frames = Math.round(seconds * hz), samples = frames * channels;
      if (!step || size < samples * step) return null;
      const out = Buffer.alloc(44 + samples * 2);
      out.write("RIFF");
      out.writeUInt32LE(out.length - 8, 4);
      out.write("WAVEfmt ", 8);
      out.writeUInt32LE(16, 16);
      out.writeUInt16LE(1, 20);
      out.writeUInt16LE(channels, 22);
      out.writeUInt32LE(hz, 24);
      out.writeUInt32LE(hz * channels * 2, 28);
      out.writeUInt16LE(channels * 2, 32);
      out.writeUInt16LE(16, 34);
      out.write("data", 36);
      out.writeUInt32LE(samples * 2, 40);
      let active = 0;
      const fade = Math.min(Math.round(hz * .65), Math.round(frames / 5));
      for (let i = 0; i < samples; i++) {
        const pos = p + i * step;
        const v = step === 4 ? b.readFloatLE(pos) * 32768 : b.readInt16LE(pos);
        if (!Number.isFinite(v)) return null;
        const gain = Math.min(1, (frames - 1 - Math.floor(i / channels)) / fade);
        const pcm = Math.max(-32768, Math.min(32767, Math.round(v * gain)));
        if (Math.abs(pcm) > 64) active++;
        out.writeInt16LE(pcm, 44 + i * 2);
      }
      return active > 100 ? out : null;
    }
    p += size + (size % 2);
  }
  return null;
}

export async function scoreStory(story: StudioStory, brief: string, c: ToolContext) {
  if (story.clips?.some((x) => x.id === "score") || story.plan?.music === false)
    return "Use either a score clip or new video music. Enable music on the plan first.";
  const duration = Math.max(
    story.scenes.reduce((n, s) => n + s.seconds, 0),
    ...(story.clips ?? []).map((x) => x.start + clipLength(x)),
  );
  const result = await videoScore(brief, duration, c);
  if (!result.path) return result.error;
  story.audio = result.path;
  story.offset = 0;
  story.muted = false;
  story.ducking = { db: story.ducking?.db ?? 12, tracks: [...new Set([...(story.ducking?.tracks ?? []), "music"])] };
}
