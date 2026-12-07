import { randomUUID } from "node:crypto";
import type { ToolContext, ToolOutput } from "./agent/tools.js";
import { pageFiles } from "./pagefiles.js";
import { enqueueRushProject, waitStudioTask } from "./studiorushtasks.js";
import { studioDesktopReady } from "./studioexec.js";
import { config } from "./config.js";
import { pages } from "./store.js";
import type { StudioStory } from "./videostudio.js";

/**
 * video_studio_from_rush, run as a background job of the studio queue (studiotasks.ts), like the editor's « new project
 * from a rush »: reading a rush with Whisper can take minutes, survives a server restart, shows in the studio, and
 * the owner can stop it there. The tool waits for the job (and reports its result like before); when the turn stops
 * or the rush is long, the job goes on and the project appears in the bot's files once it is ready.
 */
export async function rushToolRun(c: ToolContext, a: Record<string, unknown>, maxMs?: number): Promise<ToolOutput> {
  if (!studioDesktopReady()) return { isError: true, content: "Ce montage nécessite un bureau Linux pour le bot." };
  const file = typeof a.file === "string" ? a.file.replace(/^(?:~|\/root)\/files\//, "") : "";
  if (!/^uploads\/[^/\\\x00-\x1f]{1,180}\.(mp4|mov|webm)$/i.test(file))
    return { isError: true, content: "Choisis un rush MP4, MOV ou WebM dans les fichiers envoyés à ce bot." };
  const key = randomUUID(), name = "artifact-video-" + key;
  let job;
  try { job = enqueueRushProject(c.bot, c.user, key, { ...a, file }); }
  catch (error) { return { isError: true, content: (error as Error).message }; }
  const done = await waitStudioTask(c.bot, job.id, c.signal, maxMs);
  if (!done || done.state === "cancelled") return { isError: true, content: "L’analyse du rush a été arrêtée. Rien n’a été créé." };
  if (done.state === "failed") return { isError: true, content: done.error || "L’analyse du rush n’a pas abouti. Réessaie." };
  if (done.state !== "ready")
    return { summary: "analyse en cours", content: `The rush is still being read in the background (job ${job.id}). The private project ${name} will appear in the bot's files when it is ready; the owner can follow or stop it in the studio. Tell them, and do not start it again.` };
  const raw = pageFiles.get(c.bot.id, "artifacts/" + name + ".html", "studio.json");
  const story = raw ? JSON.parse(raw) as StudioStory : null;
  if (!story) return { isError: true, content: "Le montage n’a pas pu être enregistré. Réessaie." };
  const review = story.roughCut
    ? ` ${story.roughCut.cuts.length} coupe(s) à vérifier et ${story.roughCut.highlights.length} passage(s) à revoir dans le Studio.`
    : "";
  return { summary: story.title, content: `Montage privé ${name}. ${story.captions?.length ?? 0} sous-titre(s) détecté(s).${review} Published at ${pages.forPath(c.bot.id, "artifacts/" + name + ".html", config.publicUrl)?.url ?? name} — private: only the owner, signed in, can open it.` };
}
