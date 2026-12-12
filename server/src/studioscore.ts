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
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    return {
      error:
        "Local ACE-Step unavailable. Configure STUDIO_ACESTEP_PORT on the server or attach a soundtrack. No paid fallback.",
    };
  if (busy) return { error: "Local scoring is already in progress. Try again after the current video." };
  busy = true;
  try {
    const signal = AbortSignal.any([c.signal, AbortSignal.timeout(180000)]);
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
      const limit = body ? 1024 * 1024 : 64 * 1024 * 1024;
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
      const wav = await request(item.file);
      if (!usable(wav, seconds)) return { error: "Generated soundtrack invalid, silent or too short. No video saved." };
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

// ACE-Step wav is PCM16. Check the actual data chunk, not a duration claimed by the service.
function usable(b: Buffer, seconds: number) {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WAVE") return false;
  let rate = 0;
  for (let p = 12; p + 8 <= b.length;) {
    const id = b.toString("latin1", p, p + 4),
      size = b.readUInt32LE(p + 4);
    p += 8;
    if (p + size > b.length) return false;
    if (id === "fmt ") {
      if (size < 16 || b.readUInt16LE(p) !== 1 || b.readUInt16LE(p + 14) !== 16) return false;
      const channels = b.readUInt16LE(p + 2),
        hz = b.readUInt32LE(p + 4);
      if (![1, 2].includes(channels) || hz < 16000 || hz > 48000) return false;
      rate = channels * hz * 2;
    } else if (id === "data") {
      if (!rate || size < Math.round(rate * seconds)) return false;
      let active = 0;
      for (let i = p; i + 1 < p + Math.round(rate * seconds); i += 2)
        if (Math.abs(b.readInt16LE(i)) > 64 && ++active > 100) return true;
      return false;
    }
    p += size + (size % 2);
  }
  return false;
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
