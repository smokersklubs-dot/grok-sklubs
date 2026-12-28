import { readFileSync } from "node:fs";
import type { Hono } from "hono";
import { attachmentAt, storeBytes, workspaceOf } from "./computer.js";
import { studioDesktopReady, studioExec } from "./studioexec.js";
import { bots } from "./store.js";
import { studioCleanLevels, type StudioCleanLevel } from "./studioclips.js";
import { enqueueStudioTask, registerStudioTaskRunner, StudioTaskError } from "./studiotasks.js";
import { registerStudioTaskRoutes } from "./studiotaskroutes.js";
import { refusalText } from "./apierrors.js";

/**
 * Voice cleaning of a sound clip (studio, F6): the bot's Linux desktop runs the encoder's own noise filters once
 * (templates/moneyprinter/clean.py) and the cleaned copy is stored in the bot's audio/ folder. The original is never
 * changed; the clip then points to the copy and remembers the original, so the preview and the export play the same
 * file, and switching cleaning off goes back to the original. It runs as a background job (studiotasks.ts): the
 * editor shows its progress, can be left and reopened, and can cancel it.
 */
const template = () => readFileSync(new URL("../templates/moneyprinter/clean.py", import.meta.url), "utf8");
const source = /^(?:uploads\/[^/\\\x00-\x1f]{1,180}\.(?:mp3|wav|m4a|aac|ogg|flac|opus|mp4|mov|webm)|audio\/[^/\\\x00-\x1f]{1,180}\.(?:mp3|wav|m4a|aac|ogg|flac|opus))$/i;
const MAX_CLEAN_BYTES = 96_000_000;

registerStudioTaskRunner("clean", async (input: { path: string; level: StudioCleanLevel }, ctx) => {
  if (!attachmentAt(ctx.bot.id, input.path)) throw new StudioTaskError("Ce son n’est plus dans les fichiers du bot.", "removed");
  ctx.stage("cleaning");
  const done = await studioExec(ctx.bot.id, ctx.bot.userId, workspaceOf(ctx.bot.id), ["python3", "-I", "-B", "-c", template()], 900, {
    input: JSON.stringify({ bot: ctx.bot.id, path: input.path, level: input.level }), binary: true, maxBytes: MAX_CLEAN_BYTES, signal: ctx.signal,
  });
  ctx.signal.throwIfAborted();
  if (done.code !== 0 || done.raw.length < 64 || done.raw.toString("ascii", 4, 8) !== "ftyp")
    throw new StudioTaskError("Le son n’a pas pu être nettoyé. Vérifie qu’il contient bien une piste audio, puis réessaie.");
  if (!ctx.stillOwned()) throw new StudioTaskError("Nettoyage annulé.");
  const base = input.path.split("/").pop()!.replace(/\.[^.]+$/, "").slice(0, 80);
  return { path: storeBytes(ctx.bot.id, "audio", `${base}-voix-${input.level}.m4a`, done.raw).path, level: input.level, of: input.path };
});

export function registerStudioClean(api: Hono<any>) {
  registerStudioTaskRoutes(api);
  api.post("/bots/:id/video-studio/clean", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.notFound();
    const body = await c.req.json().catch(() => null);
    const level = body?.level as StudioCleanLevel;
    if (!body || typeof body.path !== "string" || !source.test(body.path) || !studioCleanLevels.includes(level))
      return c.json({ error: refusalText(c, "Choose an edit sound and a cleanup level.") }, 400);
    const file = attachmentAt(bot.id, body.path);
    if (!file) return c.notFound();
    if (!studioDesktopReady()) return c.json({ error: refusalText(c, "Voice cleanup needs the bot's Linux desktop."), code: "desktop" }, 400);
    try {
      // About 1 s per 2 MB of sound plus the desktop's start: only an estimate for the progress bar.
      const job = enqueueStudioTask(bot, user, "clean", body.path, { path: body.path, level }, 15 + file.size / 2_000_000,
        "Un nettoyage est déjà en cours. Attends qu’il se termine ou annule-le.");
      return c.json({ job }, 202);
    } catch (error) {
      return c.json({ error: (error as Error).message, code: "busy" }, 409);
    }
  });
}
