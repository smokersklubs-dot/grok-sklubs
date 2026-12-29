/**
 * F12 — read the pacing of a reference video (studiopacing.ts), as a background job « pacing » (studiotasks.ts).
 *
 *  - POST /bots/:id/studio-pacing {media} (owner only): `media` is a video of the bot's library (uploads/…). A web
 *    link is refused: the owner uploads the file first (only a video they are allowed to use). The job measures the
 *    first 3 minutes on the bot's Linux desktop (templates/moneyprinter/pacing.py) and its result is the pace:
 *    numbers only. Nothing is saved in a project here; the editor applies it as an ordinary change.
 */
import { closeSync, readFileSync } from "node:fs";
import type { Hono } from "hono";
import { bots } from "./store.js";
import { openLibraryFile, workspaceOf } from "./computer.js";
import { studioDesktopReady, studioExec } from "./studioexec.js";
import { enqueueStudioTask, registerStudioTaskRunner, StudioTaskError } from "./studiotasks.js";
import { paceFrom, type PacingReport } from "./studiopacing.js";
import { refusalText } from "./apierrors.js";

const python = "/opt/sklubot/audio-tools/bin/python";
const script = readFileSync(new URL("../templates/moneyprinter/pacing.py", import.meta.url), "utf8");
const video = /^uploads\/([^/\\\x00-\x1f]{1,180}\.(?:mp4|mov|webm))$/i;
const MAX_SECONDS = 180;

registerStudioTaskRunner("pacing", async (input: { media: string }, ctx) => {
  const match = video.exec(input.media);
  if (!match) throw new StudioTaskError("Choisis une vidéo de la bibliothèque du bot.");
  if (!studioDesktopReady()) throw new StudioTaskError("La lecture du rythme a besoin du bureau Linux du bot.", "desktop");
  ctx.stage("reading");
  const result = await studioExec(ctx.bot.id, ctx.user.id, workspaceOf(ctx.bot.id), [python, "-I", "-B", "-c", script], 200, {
    input: JSON.stringify({ bot: ctx.bot.id, filename: match[1], length: MAX_SECONDS }), signal: ctx.signal, maxBytes: 65_536,
  });
  if (ctx.signal.aborted) throw new StudioTaskError("Lecture annulée.");
  if (result.code !== 0) throw new StudioTaskError(/numpy|audio-tools/.test(result.stderr)
    ? "Le moteur d’analyse est indisponible sur ce bureau Linux." : "Le studio n’a pas pu lire les images de cette vidéo.");
  let report: PacingReport;
  try { report = JSON.parse(result.stdout) as PacingReport; } catch { throw new StudioTaskError("Le studio n’a pas pu lire les images de cette vidéo."); }
  const pace = paceFrom(report);
  if (!pace) throw new StudioTaskError("Cette vidéo est trop courte pour en lire le rythme (2 secondes au moins).");
  return { pace };
});

export function registerStudioPacing(api: Hono<any>) {
  api.post("/bots/:id/studio-pacing", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.json({ error: refusalText(c, "Bot not found.") }, 404);
    const b = await c.req.json().catch(() => null);
    const media = typeof b?.media === "string" ? b.media : "";
    if (/^https?:\/\//i.test(media))
      return c.json({ error: refusalText(c, "First download the video into the bot's library (only a video you have the right to use), then choose it here.") }, 400);
    if (!video.test(media)) return c.json({ error: refusalText(c, "Choose a video from the bot's library.") }, 400);
    try { closeSync(openLibraryFile(bot.id, media).fd); } catch { return c.json({ error: refusalText(c, "That video is not in the bot's library.") }, 404); }
    if (!studioDesktopReady()) return c.json({ error: refusalText(c, "Reading the rhythm needs the bot's Linux desktop."), code: "desktop" }, 409);
    try {
      return c.json({ job: enqueueStudioTask(bot, user, "pacing", media, { media }, 40,
        "Une lecture de rythme est déjà en cours : attends qu’elle finisse.") }, 202);
    } catch (error) {
      return c.json({ error: (error as Error).message, code: "busy" }, 409);
    }
  });
}
