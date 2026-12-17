import { randomUUID } from "node:crypto"; import { tr } from "./i18n.js";
import { q } from "./db.js";
import { attachmentAt } from "./computer.js";
import { bots, rows, type BotRecord } from "./store.js";
import type { Attachment } from "./shared.js";
import type { StudioStory } from "./videostudio.js";
import { platformNames, type StudioPlatform } from "./studioplatforms.js";

type State = "queued" | "working" | "failed" | "ready" | "cancelled";
interface RenderJob {
  id: string;
  bot: string;
  generation: number;
  project: string;
  version: number;
  thread: number;
  narration: number;
  language: string;
  locale: string;
  story: string;
  state: State;
  lease: string | null;
  attempts: number;
  file: string | null;
  error: string | null;
  /** '' for the project's own format, else the platform of a multi-platform export (studiomultiexport.ts). */
  variant: string;
  batch: string | null;
  started: number;
  cover: string | null;
}
type Encoder = (
  bot: BotRecord,
  story: StudioStory,
  narration: boolean,
  locale: string,
  language: string,
  stillOwned: () => boolean,
  job: { variant: string; signal: AbortSignal },
) => Promise<Attachment>;
const leaseMs = 90_000;
const active = new Map<string, AbortController>();
const get = (id: string) => q.get<RenderJob>("SELECT * FROM studio_exports WHERE id=?", id);
/** A rough length of the render for the progress bar (seconds): measured on the end-to-end test, about 4× the film. */
const estimateOf = (item: RenderJob) => {
  try {
    const story = JSON.parse(item.story) as StudioStory;
    return Math.round(30 + story.scenes.reduce((sum, scene) => sum + scene.seconds, 0) * (story.platform ? 4 : 2));
  } catch { return 60; }
};
const progressOf = (item: RenderJob) => ({
  variant: item.variant ?? "",
  batch: item.batch ?? undefined,
  estimate: estimateOf(item),
  elapsed: item.state === "working" && item.started ? Math.max(0, Date.now() - item.started) / 1000 : 0,
});
const coverOf = (item: RenderJob) => {
  const cover = item.cover ? (JSON.parse(item.cover) as Attachment) : undefined;
  return cover && attachmentAt(item.bot, cover.path) ? cover : undefined;
};
// Do not return a stale success after a desktop cleanup or a truncated copy.
// Check metadata here, never read up to a gigabyte on the event loop.
function exportStillPresent(bot: string, file?: Attachment): file is Attachment {
  if (!file || !file.size) return false;
  const current = attachmentAt(bot, file.path);
  return current?.path === file.path && current.size === file.size && current.mime === file.mime;
}
export function exportStatus(item: RenderJob) {
  const file = item.file ? (JSON.parse(item.file) as Attachment) : undefined;
  if (item.state === "ready" && !exportStillPresent(item.bot, file)) {
    return {
      id: item.id,
      narration: !!item.narration,
      language: item.language,
      state: "failed" as const,
      file: undefined,
      cover: undefined,
      error:
        tr(item.locale, "The export is missing or has changed. You can render it again."),
      ...progressOf(item),
    };
  }
  return {
    id: item.id,
    narration: !!item.narration,
    language: item.language,
    state: item.state,
    file,
    cover: item.state === "ready" ? coverOf(item) : undefined,
    error: item.error,
    ...progressOf(item),
  };
}
export function latestExport(bot: BotRecord, project: string, version: number, thread: number) {
  return q.get<RenderJob>(
    "SELECT * FROM studio_exports WHERE bot=? AND generation=? AND project=? AND version=? AND thread=? AND variant='' ORDER BY updated DESC,rowid DESC LIMIT 1",
    bot.id,
    bot.generation,
    project,
    version,
    thread,
  );
}
export function findExport(
  bot: BotRecord,
  project: string,
  version: number,
  thread: number,
  voice: boolean,
  language: string,
  variant = "",
) {
  return q.get<RenderJob>(
    `SELECT * FROM studio_exports WHERE bot=? AND generation=? AND project=? AND version=? AND thread=? AND narration=? AND language=? AND variant=?`,
    bot.id,
    bot.generation,
    project,
    version,
    thread,
    Number(voice),
    language,
    variant,
  );
}
export class StudioQueueFull extends Error {}

export function enqueueExport(...args: Parameters<typeof queueOne>) {
  return q.tx(() => queueOne(...args));
}

/** The request is all-or-nothing. Each INSERT is visible to the next count in this transaction;
 * already running or finished exports are reused before checking the eight-job limit. */
export function enqueueExportBatch(requests: Parameters<typeof queueOne>[]) {
  return q.tx(() => requests.map(request => queueOne(...request)));
}

function queueOne(
  bot: BotRecord,
  project: string,
  version: number,
  thread: number,
  voice: boolean,
  language: string,
  locale: string,
  story: StudioStory,
  more: { variant?: string; batch?: string } = {},
) {
  const variant = more.variant ?? "";
  const old = findExport(bot, project, version, thread, voice, language, variant);
  if (
    old &&
    (old.state === "queued" ||
      old.state === "working" ||
      (old.state === "ready" && old.file && exportStillPresent(bot.id, JSON.parse(old.file))))
  )
    return exportStatus(old);
  const count = q.get<{ n: number }>(
    "SELECT count(*) n FROM studio_exports WHERE bot=? AND state IN ('working','queued')",
    bot.id,
  )!.n;
  if (count >= 8)
    throw new StudioQueueFull(
      tr(locale, "Eight renders are already waiting on this desktop."),
    );
  const id = old?.id ?? randomUUID();
  if (old)
    q.run(
      "UPDATE studio_exports SET state='queued', lease=NULL, expires=0, attempts=0, file=NULL, error=NULL, cover=NULL, started=0, story=?, batch=?, updated=? WHERE id=?",
      JSON.stringify(story),
      more.batch ?? null,
      Date.now(),
      id,
    );
  else
    q.run(
      `INSERT INTO studio_exports(id,bot,generation,project,version,thread,narration,language,locale,story,updated,variant,batch) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      bot.id,
      bot.generation,
      project,
      version,
      thread,
      Number(voice),
      language,
      locale,
      JSON.stringify(story),
      Date.now(),
      variant,
      more.batch ?? null,
    );
  return exportStatus(get(id)!);
}
export function ownedExport(bot: BotRecord, id: string) {
  const job = ownedExportRow(bot, id);
  return job ? exportStatus(job) : null;
}
/** The raw row of one of this bot's exports (another account's id reads as not found). */
export function ownedExportRow(bot: BotRecord, id: string) {
  const job = get(id);
  return job?.bot === bot.id && job.generation === bot.generation ? job : null;
}
/** Every export of one version of a project (its own format and each platform), newest first. */
export function versionExports(bot: BotRecord, project: string, version: number, thread: number) {
  return q.all<RenderJob>(
    "SELECT * FROM studio_exports WHERE bot=? AND generation=? AND project=? AND version=? AND thread=? ORDER BY updated DESC, rowid DESC LIMIT 24",
    bot.id, bot.generation, project, version, thread,
  ).map(exportStatus);
}
/** Stops a queued or working export: its lease is cleared (a late file is never delivered) and the desktop command aborted. */
export function cancelExport(job: RenderJob) {
  const changed = q.run(
    "UPDATE studio_exports SET state='cancelled', lease=NULL, expires=0, updated=? WHERE id=? AND state IN ('queued','working')",
    Date.now(), job.id,
  ).changes;
  if (changed) active.get(job.id)?.abort();
  return exportStatus(get(job.id)!);
}
/** Links a cover image (already saved in the library) to a finished export. */
export function setExportCover(job: RenderJob, cover: Attachment) {
  q.run("UPDATE studio_exports SET cover=? WHERE id=? AND state='ready'", JSON.stringify(cover), job.id);
  return exportStatus(get(job.id)!);
}
export function claimExport(now = Date.now()) {
  return q.tx(() => {
    q.run("UPDATE studio_exports SET state='queued',lease=NULL WHERE state='working' AND expires<=?", now);
    const running = q.get<{ n: number }>("SELECT count(*) n FROM studio_exports WHERE state='working'")!.n;
    if (running >= 4) return;
    const next = q.get<RenderJob>(`SELECT * FROM studio_exports j WHERE state='queued'
      AND NOT EXISTS(SELECT 1 FROM studio_exports r WHERE r.bot=j.bot AND r.state='working')
      ORDER BY updated,rowid LIMIT 1`);
    if (!next) return;
    const lease = randomUUID();
    q.run(
      "UPDATE studio_exports SET state='working',attempts=attempts+1,lease=?,expires=?,started=? WHERE id=?",
      lease,
      now + leaseMs,
      now,
      next.id,
    );
    return get(next.id)!;
  });
}
function settle(job: RenderJob, file: Attachment | null, error: string | null) {
  if (get(job.id)?.lease !== job.lease) return;
  const persist = () => {
    const result = q.run(
      "UPDATE studio_exports SET state=?,file=?,error=?,updated=?,lease=NULL,expires=0 WHERE id=? AND lease=?",
      file ? "ready" : "failed",
      file ? JSON.stringify(file) : null,
      error,
      Date.now(),
      job.id,
      job.lease,
    );
    if (!result.changes) throw Error("Render lease expired");
  };
  const bot = bots.byId(job.bot);
  if (bot && bot.generation === job.generation) {
    const title = (JSON.parse(job.story) as StudioStory).title;
    rows.append(
      bot,
      {
        kind: "message",
        role: "assistant",
        text: (job.variant ? title + " — " + platformNames[job.variant as StudioPlatform] : title) + (file ? "" : " — " + error),
        ...(file ? { attachments: [file] } : {}),
      },
      job.thread,
      persist,
    );
    if (file) bots.bumpUnread(bot.id);
  } else persist();
}
export function drainExports(encode: Encoder) {
  while (active.size < 4) {
    const job = claimExport();
    if (!job) return;
    const abort = new AbortController();
    active.set(job.id, abort);
    const timer = setInterval(
      () =>
        q.run(
          "UPDATE studio_exports SET expires=? WHERE id=? AND lease=?",
          Date.now() + leaseMs,
          job.id,
          job.lease,
        ),
      20_000,
    );
    timer.unref();
    void (async () => {
      const bot = bots.byId(job.bot);
      if (!bot || bot.generation !== job.generation || bot.hidden || bot.kind !== "agent")
        throw Error("Montage indisponible.");
      if (job.attempts > 3)
        throw Error(
          tr(job.locale, "The server interrupted multiple attempts. You can retry this export."),
        );
      return encode(
        bot,
        JSON.parse(job.story),
        !!job.narration,
        job.locale,
        job.language,
        () => get(job.id)?.lease === job.lease && bots.byId(job.bot)?.generation === job.generation,
        { variant: job.variant ?? "", signal: abort.signal },
      );
    })()
      .then(
        (file) => settle(job, file, null),
        (e) => settle(job, null, e instanceof Error ? e.message : "Render failed"),
      )
      .catch((e) => console.error("[studio export]", job.id, String(e)))
      .finally(() => {
        clearInterval(timer);
        active.delete(job.id);
        drainExports(encode);
      });
  }
}
