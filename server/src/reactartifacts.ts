import { publishPage, pathOf } from "./agent/pagetools.js";
import type { ToolContext } from "./agent/tools.js";
import { config } from "./config.js";
import { RateWindow } from "./hardening.js";
import { checkFiles, PageFileError, pageFiles, pageVersions } from "./pagefiles.js";
import { pages, randomToken } from "./store.js";
import { compileReactArtifact, parseReactProject, REACT_PROJECT_FILE, ReactArtifactError, type ReactProject } from "./reactartifact-compiler.js";

type SaveContext = Pick<ToolContext, "bot" | "user" | "thread"> & { signal?: AbortSignal; beforePublish?: () => void };
type Page = NonNullable<ReturnType<typeof pages.byToken>>;
const builds = new RateWindow(30, 60_000);

/** Read an exact saved revision, not mutable source mixed with another version's preview. */
export function readReactProject(page: Page, versionId?: number): { project: ReactProject; versionId: number } | null {
  const current = pageVersions.list(page.botId, page.path)[0];
  const id = versionId ?? current?.id;
  if (!id) return null;
  const snapshot = pageVersions.get(page.botId, page.path, id);
  const source = snapshot?.files.find((f) => f.file === REACT_PROJECT_FILE)?.content;
  if (!source) return null;
  try { return { project: parseReactProject(JSON.parse(source)), versionId: id }; } catch { return null; }
}

export async function saveReactArtifact(input: { title?: string; project: unknown; name?: string; expectedVersionId?: number }, ctx: SaveContext) {
  if (ctx.bot.userId !== ctx.user.id) throw new ReactArtifactError("This artifact does not belong to this account.");
  const name = input.name ?? `artifact-react-${randomToken(12)}`;
  if (!/^artifact-react-[A-Za-z0-9_-]{8,48}$/.test(name)) throw new ReactArtifactError("Use the original React artifact name.");
  const target = pathOf(ctx.bot.id, name, true);
  const existing = pages.forPath(ctx.bot.id, target, config.publicUrl);
  if (input.name && (!existing || existing.userId !== ctx.user.id || !readReactProject(existing))) throw new ReactArtifactError("React artifact not found.");
  if (input.name && (!Number.isSafeInteger(input.expectedVersionId) || pageVersions.list(ctx.bot.id, target)[0]?.id !== input.expectedVersionId)) throw new ReactArtifactError("This artifact changed. Reload its latest version before saving.", 409);
  if (builds.over(ctx.user.id)) throw new ReactArtifactError("Too many compilations. Wait a minute.", 429);
  const title = (input.title ?? existing?.title ?? "React artifact").trim().slice(0, 120);
  if (!title) throw new ReactArtifactError("Give the artifact a title.");
  const compiled = await compileReactArtifact(input.project, title, ctx.signal);
  // Compilation is asynchronous. An AI edit, restore or deletion can happen while it is running.
  // Re-read immediately before the synchronous save; never overwrite that newer revision.
  if (existing) {
    const latest = pages.byToken(existing.token, config.publicUrl);
    if (!latest || latest.userId !== ctx.user.id || latest.botId !== ctx.bot.id || latest.visibility !== existing.visibility || pageVersions.list(ctx.bot.id, target)[0]?.id !== input.expectedVersionId) throw new ReactArtifactError("This artifact changed during compilation. Reload it before saving.", 409);
  }
  try { checkFiles(ctx.user.id, compiled.files, Buffer.byteLength(compiled.html)); }
  catch (error) { if (error instanceof PageFileError) throw new ReactArtifactError(error.message, 413); throw error; }
  // Only for owner-reviewed collaborative changes. Recheck the invitation after compilation.
  ctx.beforePublish?.();
  const result = publishPage({ name, title, html: compiled.html, files: compiled.files, visibility: existing?.visibility ?? "private" }, ctx, true);
  if (result.isError) throw new ReactArtifactError(result.content, 413);
  const saved = pages.forPath(ctx.bot.id, target, config.publicUrl)!;
  return { name, token: saved.token, versionId: pageVersions.list(ctx.bot.id, target)[0].id, content: result.content };
}

/** Compile and measure a draft without publishing, saving or returning executable HTML. */
export async function checkReactArtifactDraft(page: Page, expectedVersionId: unknown, project: unknown, ctx: SaveContext) {
  if (page.userId !== ctx.user.id || page.botId !== ctx.bot.id || ctx.bot.userId !== ctx.user.id || !page.path.startsWith("artifacts/")) throw new ReactArtifactError("React artifact not found.");
  const current = readReactProject(page);
  if (!current || !Number.isSafeInteger(expectedVersionId) || current.versionId !== expectedVersionId) throw new ReactArtifactError("This artifact changed. Reload its latest version.", 409);
  // Same per-account rate budget and global compiler concurrency as saved builds.
  if (builds.over(ctx.user.id)) throw new ReactArtifactError("Too many compilations. Wait a minute.", 429);
  const started = Date.now();
  const compiled = await compileReactArtifact(project, page.title, ctx.signal);
  const latest = pages.byToken(page.token, config.publicUrl);
  if (!latest || latest.userId !== ctx.user.id || latest.botId !== ctx.bot.id || readReactProject(latest)?.versionId !== expectedVersionId) throw new ReactArtifactError("This artifact changed during compilation.", 409);
  const htmlBytes = Buffer.byteLength(compiled.html);
  try { checkFiles(ctx.user.id, compiled.files, htmlBytes); }
  catch (error) { if (error instanceof PageFileError) throw new ReactArtifactError(error.message, 413); throw error; }
  return { versionId: current.versionId, compiled: true as const, saved: false as const,
    durationMs: Math.max(0, Date.now() - started), sourceFiles: compiled.project.files.length,
    sourceBytes: compiled.project.files.reduce((sum, f) => sum + Buffer.byteLength(f.content), 0),
    htmlBytes, assetBytes: compiled.files.reduce((sum, f) => sum + Buffer.byteLength(f.content), 0) };
}

/** A source-backed artifact must be compiled as a project; page_edit would make its source and preview disagree. */
export const isReactArtifact = (botId: string, path: string) => pageFiles.get(botId, path, REACT_PROJECT_FILE) !== null;
