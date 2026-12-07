import { config } from "./config.js";
import { pageFiles, pageVersions } from "./pagefiles.js";
import { pages, type BotRecord, type UserRecord } from "./store.js";
import { analyzeStudioRush, storyFromRush } from "./studiorush.js";
import { roughSource } from "./studioroughcut.js";
import type { RoughStrength } from "./studioretakes.js";
import { enqueueStudioTask, ownedStudioTask, registerStudioTaskRunner, studioTaskStatus, StudioTaskError, type StudioTaskStatus } from "./studiotasks.js";
import { saveProject, storyFor } from "./videostudio.js";

/**
 * The two long jobs on a talking rush, as background jobs (studiotasks.ts):
 * - « rush »: a new project from an uploaded rush — decode, Whisper word timings (up to 5 minutes of speech), the
 *   proposed cuts — then the private project is saved. The result is the project to open.
 * - « rough »: find the cuts again on a saved project, with another strength. The result is the proposal.
 * A job is tied to the version it read: a newer version makes its result stale (a card asks to start again).
 */
const busy = "Une analyse de rush est déjà en cours. Attends qu’elle se termine ou annule-la.";

export function enqueueRushProject(bot: BotRecord, user: UserRecord, key: string, rush: Record<string, unknown>) {
  const seconds = typeof rush.duration_seconds === "number" ? rush.duration_seconds : 30;
  return enqueueStudioTask(bot, user, "rush", key, { key, rush }, 20 + seconds * 0.8, busy);
}

export function enqueueRoughCut(bot: BotRecord, user: UserRecord, key: string, version: number, seconds: number,
  strength: RoughStrength | undefined, redo: { start: number; end: number }[]) {
  return enqueueStudioTask(bot, user, "rough", key, { key, version, ...(strength ? { strength } : {}), redo }, 10 + seconds * 0.25, busy);
}

/**
 * Waits for a studio job the bot started (its own tool call) to finish, checking every `every` ms, at most `maxMs`.
 * The job keeps running in the queue when the wait ends first (the turn stopped, or the rush is long): it is never
 * cancelled from here, its result is saved as usual and the owner finds it in the studio.
 */
export async function waitStudioTask(bot: BotRecord, id: string, signal: AbortSignal, maxMs = 15 * 60_000, every = 1000): Promise<StudioTaskStatus | null> {
  const until = Date.now() + maxMs;
  for (;;) {
    const row = ownedStudioTask(bot, id);
    if (!row) return null;
    const status = studioTaskStatus(row);
    if (status.state !== "queued" && status.state !== "working") return status;
    if (signal.aborted || Date.now() >= until) return status;
    await new Promise<void>(resolve => {
      const timer = setTimeout(done, every);
      function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
      signal.addEventListener("abort", done, { once: true });
    });
  }
}

const projectResult = (bot: BotRecord, path: string) => {
  const page = pages.forPath(bot.id, path, config.publicUrl);
  return page && { token: page.token, title: page.title, botId: bot.id, version: pageVersions.list(bot.id, path)[0]?.id };
};

registerStudioTaskRunner("rush", async (input: { key: string; rush: Record<string, unknown> }, ctx) => {
  const path = "artifacts/artifact-video-" + input.key + ".html";
  const existing = projectResult(ctx.bot, path);
  if (existing) return existing;
  let story;
  try {
    story = storyFor(ctx.bot.id, await storyFromRush(ctx.bot, input.rush, ctx.signal, ctx.stage));
  } catch (error) {
    if (ctx.signal.aborted) throw new StudioTaskError("Analyse annulée.");
    throw new StudioTaskError((error as Error).message);
  }
  if (!story) throw new StudioTaskError("Vérifie les médias et les repères. Le montage accepte 60 plans, 48 clips et 5 minutes.");
  if (!ctx.stillOwned()) throw new StudioTaskError("Analyse annulée.");
  // Asked twice (two tabs): the first finished job made the project, the second one opens it.
  const already = projectResult(ctx.bot, path);
  if (already) return already;
  const published = saveProject("artifact-video-" + input.key, story, { bot: ctx.bot, user: ctx.user });
  if (published.isError) throw new StudioTaskError(published.content);
  return projectResult(ctx.bot, path);
});

registerStudioTaskRunner("rough", async (input: { key: string; version: number; strength?: RoughStrength; redo: { start: number; end: number }[] }, ctx) => {
  const path = "artifacts/artifact-video-" + input.key + ".html";
  const head = pageVersions.list(ctx.bot.id, path)[0];
  if (!head) throw new StudioTaskError("Ce montage n’existe plus.", "removed");
  if (head.id !== input.version) throw new StudioTaskError("Une autre version a été enregistrée. Relance la recherche des coupes.", "stale");
  const file = pageFiles.get(ctx.bot.id, path, "studio.json");
  const story = file && storyFor(ctx.bot.id, JSON.parse(file));
  if (!story || !roughSource(story)) throw new StudioTaskError("Le dérushage nécessite un seul rush continu.");
  try {
    return await analyzeStudioRush(ctx.bot, story, ctx.signal, input.strength, input.redo, ctx.stage);
  } catch (error) {
    if (ctx.signal.aborted) throw new StudioTaskError("Analyse annulée.");
    throw new StudioTaskError((error as Error).message);
  }
});
