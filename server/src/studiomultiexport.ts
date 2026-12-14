import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { storeBytes } from "./computer.js";
import { q } from "./db.js";
import { bots, type BotRecord } from "./store.js";
import { framingFor, platformSpecs, studioPlatforms, type StudioPlatform } from "./studioplatforms.js";
import { drainStudioExports, exportableStory } from "./studiomp4.js";
import { cancelExport, enqueueExport, exportStatus, ownedExportRow, setExportCover, versionExports } from "./studioqueue.js";
import type { StudioStory } from "./videostudio.js";

/**
 * « Toutes les plateformes »: one click renders the saved version once per chosen platform (TikTok, Reels, Shorts,
 * YouTube, Square), each as its own MP4 in the export queue (one after the other on the bot's desktop), delivered to
 * the bot's library as « <titre> - <plateforme>.mp4 » and in the conversation.
 *
 * A platform in another picture format than the project is reframed on the centre (or on each shot's focus point):
 * the picture fills the new frame, as when the format is changed in the editor (rush clips switch to « cover »), so
 * the edges are cut, never padded with bars. The editor preselects only the platforms of the project's own format
 * and says, for each other one, what will be cut (« strong » between vertical and wide).
 *
 * Each finished export can keep a cover image: a JPEG drawn by the editor at the export's size, stored next to the
 * MP4 (« <nom du MP4> - couverture.jpg ») and linked to that export.
 */
const COVER_BYTES = 8_000_000;

/** The project as a platform's export: its preset, its picture format, rush clips filling the frame. */
export function platformVariant(story: StudioStory, platform: StudioPlatform): StudioStory {
  const aspect = platformSpecs[platform].aspect;
  if (story.aspect === aspect) return { ...story, platform };
  return {
    ...story, platform, aspect,
    clips: story.clips?.map(clip => clip.kind === "visual" && /^(?:rush-video|rough-visual-\d+)$/.test(clip.id) ? { ...clip, fit: "cover" } : clip),
  };
}

export function registerStudioMultiExport(api: Hono<any>, threadParent: (bot: BotRecord, thread: unknown) => number) {
  const botOf = (c: any) => {
    const bot = bots.owned(c.get("user").id, c.req.param("id") ?? "");
    return bot && bot.kind === "agent" && !bot.hidden ? bot : null;
  };
  api.post("/bots/:id/studio-mp4-batch", async c => {
    const user = c.get("user"), bot = botOf(c);
    if (!bot) return c.notFound();
    const body = await c.req.json().catch(() => null);
    const platforms = Array.isArray(body?.platforms) ? body.platforms as unknown[] : [];
    if (!body || typeof body.name !== "string" || typeof body.version !== "number" || !platforms.length ||
      platforms.length > studioPlatforms.length || new Set(platforms).size !== platforms.length ||
      !platforms.every(p => studioPlatforms.includes(p as StudioPlatform)))
      return c.json({ error: "Choisis au moins une plateforme." }, 400);
    const thread = threadParent(bot, body.thread);
    const language: string = ["en", "fr"].includes(body.language) ? body.language : user.locale;
    try {
      const { id, story } = exportableStory(bot, user, body.name, body.version);
      const waiting = q.get<{ n: number }>("SELECT count(*) n FROM studio_exports WHERE bot=? AND state IN ('working','queued')", bot.id)!.n;
      if (waiting + platforms.length > 8)
        return c.json({ error: "Huit rendus au plus peuvent attendre sur ce bureau. Attends la fin des rendus en cours, ou choisis moins de plateformes.", code: "busy" }, 409);
      const batch = randomUUID();
      const jobs = (platforms as StudioPlatform[]).map((platform, index) =>
        enqueueExport(bot, body.name, id, thread, body.narration === true, language, user.locale, platformVariant(story, platform),
          { variant: platform, batch, queued: index }));
      drainStudioExports();
      return c.json({ batch, jobs, framing: Object.fromEntries((platforms as StudioPlatform[]).map(p => [p, framingFor(story.aspect, p)])) }, 202);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Projet invalide." }, 400);
    }
  });
  api.get("/bots/:id/studio-mp4-batch", c => {
    const bot = botOf(c);
    if (!bot) return c.notFound();
    const version = Number(c.req.query("version"));
    if (!Number.isSafeInteger(version)) return c.json({ error: "Version introuvable." }, 400);
    const thread = threadParent(bot, Number(c.req.query("thread") || 0));
    return c.json({ jobs: versionExports(bot, c.req.query("name") ?? "", version, thread) }, 200, { "cache-control": "no-store" });
  });
  api.post("/bots/:id/studio-mp4/:job/cancel", c => {
    const bot = botOf(c), job = bot && ownedExportRow(bot, c.req.param("job") ?? "");
    return job ? c.json(cancelExport(job), 200, { "cache-control": "no-store" }) : c.notFound();
  });
  api.post("/bots/:id/studio-mp4/:job/cover", async c => {
    const bot = botOf(c), job = bot && ownedExportRow(bot, c.req.param("job") ?? "");
    if (!job) return c.notFound();
    if (exportStatus(job).state !== "ready" || !job.file) return c.json({ error: "Attends que la vidéo soit prête pour ranger sa couverture." }, 409);
    if (Number(c.req.header("content-length")) > COVER_BYTES) return c.json({ error: "Cette image est trop lourde (8 Mo au plus)." }, 413);
    const bytes = Buffer.from(await c.req.arrayBuffer());
    if (bytes.length < 64 || bytes.length > COVER_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
      return c.json({ error: "L’image de couverture doit être un JPEG." }, 400);
    const video = (JSON.parse(job.file) as { name: string }).name.replace(/\.mp4$/i, "");
    const cover = storeBytes(bot.id, "exports", video + " - couverture.jpg", bytes);
    return c.json(setExportCover(job, cover), 200, { "cache-control": "no-store" });
  });
}
