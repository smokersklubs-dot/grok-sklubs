import type { Hono } from "hono";
import { config } from "./config.js";
import { bots, pages, type BotRecord } from "./store.js";
import { pageVersions } from "./pagefiles.js";
import { isLocale } from "./clientshared/locales.js";
import { clipLength } from "./studioclips.js";
import type { StudioStory } from "./videostudio.js";
import { STUDIO_DRAFT } from "./videostudio.js";
import { modelAvailable, resolveModel } from "./llm/index.js";
import { freeModelFamily } from "./free-model-relay.js";
import { record } from "./usage.js";
import { recordCut } from "./agent/cutcalls.js";
import { translateCaptionCues } from "./studiocaptiontranslate.js";
import { NVIDIA_FREE_MODELS } from "./nvidia-build-config.js";

// Only an explicitly connected, documented trial endpoint; no automatic router, Qwen, model group or paid fallback.
function freeModel(bot: BotRecord, ref: string) {
  try {
    if (!ref || ref !== bot.model || freeModelFamily(ref, bot.userId) !== "nvidia" || !modelAvailable(ref, bot.userId)) return null;
    const r = resolveModel(ref, bot.userId);
    return `${r.provider.id}:${r.model}` === ref && NVIDIA_FREE_MODELS.includes(r.model) && !r.provider.awaitsAgreement?.(r.model) ? r : null;
  } catch { return null; }
}
const active = new Set<string>();
export function registerStudioCaptionTranslation(api: Hono<any>, readStory: (bot: string, path: string) => StudioStory | null) {
  // An autosave normally replaces the preceding draft. Keep the exact original on explicit Apply before editing.
  api.post("/bots/:id/video-studio/preserve-caption-source", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.notFound();
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b.key !== "string" || !/^[a-f0-9-]{36}$/.test(b.key) || !Number.isSafeInteger(b.version)) return c.json({ code:"invalid" },400);
    const path = "artifacts/artifact-video-" + b.key + ".html", page = pages.forPath(bot.id,path,config.publicUrl);
    if (!page || page.userId !== user.id || page.visibility !== "private") return c.notFound();
    const head = pageVersions.list(bot.id,path)[0];
    if (head?.id !== b.version) return c.json({ code:"stale" },409);
    if (!readStory(bot.id,path)?.captions?.length) return c.json({ code:"invalid" },400);
    if (head.note === STUDIO_DRAFT && head.author === "owner") pageVersions.label(bot.id,path,head.id,"Original subtitles", "owner");
    return c.json({ version:head.id });
  });
  api.post("/bots/:id/video-studio/translate-captions", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.notFound();
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b.key !== "string" || !/^[a-f0-9-]{36}$/.test(b.key) || !Number.isSafeInteger(b.version) || b.consent !== true ||
        typeof b.model !== "string" || !isLocale(b.source) || !isLocale(b.target) || b.source === b.target)
      return c.json({ code: "invalid", error: "Invalid subtitle translation request." }, 400);
    const path = "artifacts/artifact-video-" + b.key + ".html";
    const page = pages.forPath(bot.id, path, config.publicUrl);
    if (!page || page.userId !== user.id || page.visibility !== "private") return c.notFound();
    const current = () => {
      const p = pages.forPath(bot.id, path, config.publicUrl);
      return !!p && p.userId === user.id && p.visibility === "private" && pageVersions.list(bot.id, path)[0]?.id === b.version;
    };
    if (!current()) return c.json({ code: "stale", error: "The project has changed." }, 409);
    const story = readStory(bot.id, path);
    if (!story?.captions?.length) return c.json({ code: "invalid", error: "No saved captions to translate." }, 400);
    const resolved = freeModel(bot, b.model);
    if (!resolved) return c.json({ code: "provider", error: "Select a connected NVIDIA trial model for this companion first." }, 409);
    if (active.has(user.id)) return c.json({ code: "busy", error: "A subtitle translation is already in progress." }, 409);
    active.add(user.id);
    try {
      const total = Math.max(story.scenes.reduce((n,s) => n+s.seconds,0), ...(story.clips ?? []).map(clip=>clip.start+clipLength(clip)));
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(90000)]);
      const result = await translateCaptionCues(story.captions, total, b.source, b.target, async (system,prompt) => {
        const r = await resolved.provider.runTurn({ model: resolved.model, userId:user.id, system, messages:[{role:"user",content:[{type:"text",text:prompt}]}], tools:[], effort:"low", maxTokens:8000, singleAttempt:true, signal, onCut: cut=>recordCut(user.id,bot.id,cut) });
        record(user.id,bot.id,r.model,r.usage);
        if (r.model !== resolved.model || r.usage.freeTrial !== true || (r.usage.costUsd ?? 0) > 0) return null;
        return r;
      },signal);
      if (!current()) return c.json({ code:"stale", error:"The project has changed." },409);
      if (!result) return c.json({ code:"unavailable", error:"Subtitle translation unavailable; your original has not changed." },503);
      return c.json({ captions:result, source: b.source, target:b.target, version:b.version, model:b.model });
    } finally { active.delete(user.id); }
  });
}
