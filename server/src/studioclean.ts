import { readFileSync } from "node:fs";
import type { Hono } from "hono";
import { attachmentAt, computerKind, storeBytes, workspaceOf } from "./computer.js";
import { linuxExec } from "./linux.js";
import { bots } from "./store.js";
import { studioCleanLevels, type StudioCleanLevel } from "./studioclips.js";

/**
 * Voice cleaning of a sound clip (studio, F6): the bot's Linux desktop runs the encoder's own noise filters once
 * (templates/moneyprinter/clean.py) and the cleaned copy is stored in the bot's audio/ folder. The original is never
 * changed; the clip then points to the copy and remembers the original, so the preview and the export play the same
 * file, and switching cleaning off goes back to the original.
 */
const template = () => readFileSync(new URL("../templates/moneyprinter/clean.py", import.meta.url), "utf8");
const source = /^(?:uploads\/[^/\\\x00-\x1f]{1,180}\.(?:mp3|wav|m4a|aac|ogg|flac|opus|mp4|mov|webm)|audio\/[^/\\\x00-\x1f]{1,180}\.(?:mp3|wav|m4a|aac|ogg|flac|opus))$/i;
const MAX_CLEAN_BYTES = 96_000_000;

export function registerStudioClean(api: Hono<any>) {
  const running = new Set<string>();
  api.post("/bots/:id/video-studio/clean", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.notFound();
    const body = await c.req.json().catch(() => null);
    const level = body?.level as StudioCleanLevel;
    if (!body || typeof body.path !== "string" || !source.test(body.path) || !studioCleanLevels.includes(level))
      return c.json({ error: "Choisis un son du montage et un niveau de nettoyage." }, 400);
    if (!attachmentAt(bot.id, body.path)) return c.notFound();
    if (computerKind() !== "linux") return c.json({ error: "Le nettoyage de la voix a besoin du bureau Linux du bot." }, 400);
    if (running.has(user.id)) return c.json({ error: "Un nettoyage est déjà en cours. Attends qu’il se termine." }, 409);
    running.add(user.id);
    try {
      const done = await linuxExec(bot.id, bot.userId, workspaceOf(bot.id), ["python3", "-I", "-B", "-c", template()], 900, {
        input: JSON.stringify({ bot: bot.id, path: body.path, level }), binary: true, maxBytes: MAX_CLEAN_BYTES, signal: c.req.raw.signal,
      });
      if (done.code !== 0 || done.raw.length < 64 || done.raw.toString("ascii", 4, 8) !== "ftyp")
        return c.json({ error: "Le son n’a pas pu être nettoyé. Vérifie qu’il contient bien une piste audio, puis réessaie." }, 400);
      const base = body.path.split("/").pop()!.replace(/\.[^.]+$/, "").slice(0, 80);
      const saved = storeBytes(bot.id, "audio", `${base}-voix-${level}.m4a`, done.raw);
      return c.json({ path: saved.path });
    } finally {
      running.delete(user.id);
    }
  });
}
