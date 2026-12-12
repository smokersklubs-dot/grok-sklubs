import { randomUUID } from "node:crypto";
import type { BuiltinTool } from "./agent/tools.js";

import { composeSchema, scoreProblem, videoScore } from "./studioscore.js";
import { compileSeries, directions } from "./studioseries.js";
import { studioPlatforms } from "./studioplatforms.js";

const string = { type: "string" },
  number = { type: "number" };
const shot = {
  type: "object",
  required: ["media", "from", "to"],
  properties: {
    media: {
      ...string,
      description: "Existing uploads/ video of this bot. Verify range and sound with source metadata first.",
    },
    from: number,
    to: number,
    text: { ...string, description: "Optional title, not a transcript." },
    sound: {
      type: "string",
      enum: ["voice", "room", "silent"],
      description:
        "Voice by default. Voice and room preserve the exact range. Silent inserts can be shortened for rhythm.",
    },
    chapter: { type: "boolean", description: "Start a new editable chapter here." },
    focus: { type: "object", properties: { x: number, y: number }, required: ["x", "y"] },
    captions: {
      type: "array",
      description: "Verbatim cues relative to this select in seconds.",
      items: {
        type: "object",
        properties: { start: number, end: number, text: string },
        required: ["start", "end", "text"],
      },
    },
    sfx: {
      type: "object",
      properties: { path: string, seconds: number, volume: number },
      required: ["path", "seconds"],
    },
  },
};
const episode = {
  type: "object",
  required: ["title", "direction", "platforms", "shots"],
  properties: {
    title: string,
    direction: { type: "string", enum: Object.keys(directions) },
    platforms: { type: "array", items: { type: "string", enum: [...studioPlatforms] } },
    compose_music: composeSchema,
    finish: {
      type: "string",
      enum: ["produced", "direct"],
      description:
        "Use produced for finished music edits. Use compose_music or attach a licensed track. Use direct only for intentional location sound. Omission without music is a rough draft.",
    },
    music: {
      type: "object",
      description: "Owned audio file and measured length. Use either measured beat times or verified fixed BPM.",
      properties: {
        path: string,
        seconds: number,
        bpm: number,
        beats: { type: "array", items: number },
      },
      required: ["path", "seconds"],
    },
    shots: { type: "array", items: shot, minItems: 1, maxItems: 600 },
  },
};
export const studioSeriesTool: BuiltinTool = {
  spec: {
    name: "video_studio_series",
    description:
      "Edit timecoded uploaded footage into private vlogs, documentaries or a series. List styles with catalog. Check timings with preview. Create editable chapters and platform variants with create. No rendering, payment or posting.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["catalog", "preview", "create"] },
        episodes: { type: "array", items: episode, minItems: 1, maxItems: 20 },
      },
      required: ["action"],
    },
  },
  group: "pages",
  activity: "filming",
  label: "Studio · Série",
  audited: true,
  run: async (a, c) => {
    if (c.bot.userId !== c.user.id || (c.origin && c.origin !== "user"))
      return { isError: true, content: "Only the owner can prepare a series." };
    if (a.action === "catalog")
      return {
        content: Object.entries(directions)
          .map(([id, v]) => id + " · " + v[6] + " Silent shot target " + v[4] + "s")
          .join("\n"),
      };
    if (!["preview", "create"].includes(a.action)) return { isError: true, content: "Use catalog, preview or create." };
    let batch;
    try {
      batch = compileSeries(
        Array.isArray(a.episodes)
          ? a.episodes.map((ep: any) => {
              if (ep?.compose_music === undefined) return ep;
              if (ep.music !== undefined || ep.finish === "direct")
                throw Error("Choose one soundtrack source or direct sound.");
              // Reserve a clip for the score so chapter boundaries include it in the track limit.
              return { ...ep, music: { path: "audio/pending.wav", seconds: 86400 } };
            })
          : a.episodes,
      );
    } catch (e) {
      return { isError: true, content: e instanceof Error ? e.message : "Invalid episode." };
    }
    const { saveProject, storyFor } = await import("./videostudio.js");
    const pending = new Map<number, number>();
    for (const d of batch.drafts) {
      if (a.episodes[d.episode - 1].compose_music !== undefined)
        pending.set(d.episode, Math.max(pending.get(d.episode) ?? 0, d.start + d.duration));
    }
    for (const [id, seconds] of pending) {
      const error = scoreProblem(a.episodes[id - 1].compose_music, seconds, c);
      if (error) return { isError: true, content: error };
    }
    let checked = batch.drafts.map((d) =>
      storyFor(
        c.bot.id,
        pending.has(d.episode)
          ? { ...d.story, clips: d.story.clips?.filter((x) => x.id !== "score"), ducking: undefined }
          : d.story,
      ),
    );
    if (checked.some((s) => !s))
      return { isError: true, content: "No draft saved. Check files of this bot, captions, timing and audio paths." };
    if (
      a.action === "create" &&
      a.episodes.some(
        (ep: import("./studioseries.js").Episode) => ep.finish === "produced" && !ep.music && !("compose_music" in ep),
      )
    ) {
      return {
        isError: true,
        content:
          "Music missing. Prepare and listen to a licensed or original score with video_workflow skill_id montage-usine, skill_file composition.md, then attach it. No projects saved.",
      };
    }
    if (a.action === "create" && pending.size) {
      for (const [id, seconds] of pending) {
        const result = await videoScore(a.episodes[id - 1].compose_music, seconds, c);
        if (!result.path) return { isError: true, content: result.error ?? "Music generation failed." };
        for (const d of batch.drafts)
          if (d.episode === id)
            for (const clip of d.story.clips ?? []) if (clip.id === "score") clip.path = result.path;
      }
      checked = batch.drafts.map((d) => storyFor(c.bot.id, d.story));
      if (checked.some((s) => !s))
        return { isError: true, content: "Media changed during scoring. No projects saved." };
    }
    const lines: string[] = [];

    for (const [i, d] of batch.drafts.entries()) {
      const story = checked[i]!;
      const ep = a.episodes[d.episode - 1] as import("./studioseries.js").Episode;
      const music = pending.has(d.episode)
        ? a.action === "preview"
          ? "music planned, not generated"
          : "original AI score attached"
        : ep.music
          ? "music track attached"
          : ep.finish === "direct"
            ? "direct sound requested"
            : "ROUGH CUT - NO MUSIC";
      const treatment =
        music +
        " · " +
        (story.effects?.length ?? 0) +
        " effects · " +
        story.scenes.filter((s) => s.transition).length +
        " transitions";
      const summary =
        story.title + " · " + d.start + "s + " + d.duration + "s · " + story.scenes.length + " shots · " + treatment;
      if (a.action === "preview") {
        lines.push(summary);
        continue;
      }
      const name = "artifact-video-" + randomUUID();
      const saved = saveProject(name, story, c);
      if (saved.isError)
        return { isError: true, content: [...lines, "Stopped at " + summary, saved.content].join("\n") };
      lines.push(summary + " · " + name);
    }
    return {
      summary: lines.length + " · " + a.action,
      content: [
        a.action === "preview" ? "Timing preview only. Nothing saved." : "Private editable projects. No exports yet.",
        ...lines,
        ...batch.warnings.slice(0, 20),
        "Verify footage length, crop, speech and soundtrack by reviewing the timeline before final export.",
      ].join("\n"),
    };
  },
};
