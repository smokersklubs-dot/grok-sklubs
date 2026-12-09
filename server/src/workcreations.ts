/**
 * Créations (docs/experience/MISSIONS-CREATIONS.md): the catalogue of results — a stable id, a kind, a status (brouillon,
 * en revue, validée, publiée), its mission of origin, and immutable versions. The `creations` table of the trajectory
 * (agent/creations.ts, L158) is the same object: its renders become versions that reference them.
 *
 * A version's files are REFERENCES to storage that already exists (a library file with its fingerprint, a page pinned to
 * one of its versions, a trajectory render): nothing is copied. Saving a version names the version it builds on; when that
 * is no longer the current one, nothing is written and the caller gets the latest (409 « version_conflict »).
 */
import { createHash } from "node:crypto";
import { closeSync, existsSync, readSync } from "node:fs";
import { config } from "./config.js";
import { openLibraryFile, resolveInWorkspace } from "./computer.js";
import { q } from "./db.js";
import { CREATION_KINDS, CREATION_STATUSES, SOURCE_KINDS, type ConversationTarget, type CreationDetail, type CreationKind, type CreationSource, type CreationStatus, type CreationSummary, type CreationVersion, type VersionFile, type WorkAccess } from "./missiontypes.js";
import { pageVersions } from "./pagefiles.js";
import { bots, newId, now, pages, type BotRecord } from "./store.js";
import { accessOf, activityOf, bad, canOpenMessage, line, links, messageTarget, missing, recordChange, recordCreated, WorkError, type Actor } from "./workcore.js";
import { botAccess, sharedBotsFor } from "./workspaces.js";

export interface CreationRow {
  id: string; bot_id: string; slug: string; title: string; stage: string; generation: number | null; seq: number | null; created_at: number; updated_at: number;
  kind: string; status: string; mission_id: string | null; current_version_id: string | null; rev: number; created_by: string; owner_id: string;
}
interface VersionRow {
  id: string; creation_id: string; n: number; base_version_id: string | null; author_kind: string; author_id: string; summary: string; files: string; sources: string;
  mission_id: string | null; bot_id: string | null; generation: number | null; thread: number | null; seq: number | null; render_id: number | null; created_at: number;
}

export const MAX_VERSION_FILES = 20;
export const MAX_SOURCES = 30;
export const MAX_VERSIONS = 500;
const isKind = (s: unknown): s is CreationKind => typeof s === "string" && (CREATION_KINDS as readonly string[]).includes(s);
const isStatus = (s: unknown): s is CreationStatus => typeof s === "string" && (CREATION_STATUSES as readonly string[]).includes(s);
const slugOf = (title: string) => title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const json = <T>(s: string, fallback: T): T => { try { const v = JSON.parse(s); return v ?? fallback; } catch { return fallback; } };

export const creationRow = (id: string) => q.get<CreationRow>("SELECT c.*, b.user_id AS owner_id FROM creations c JOIN bots b ON b.id = c.bot_id WHERE c.id = ?", id) ?? null;
const versionRow = (id: string) => q.get<VersionRow>("SELECT * FROM creation_versions WHERE id = ?", id) ?? null;
export const accessToCreation = (userId: string, r: CreationRow): WorkAccess | null => accessOf(userId, { ownerId: r.owner_id, botId: r.bot_id, createdBy: r.created_by || r.owner_id });

export function readableCreation(userId: string, id: string, edit = false): { row: CreationRow; access: WorkAccess } {
  const row = creationRow(id) ?? missing("creation");
  const access = accessToCreation(userId, row) ?? missing("creation");
  if (edit && !access.canEdit) throw new WorkError(403, "Your role in this workspace does not allow that.");
  return { row, access };
}

// ── Views ────────────────────────────────────────────────────────────────────────────────────────────────────────────
function available(botId: string, f: VersionFile): boolean {
  try {
    if (f.kind === "page") return f.pageVersion != null && !!q.get("SELECT 1 FROM page_versions WHERE id = ? AND bot_id = ?", f.pageVersion, botId);
    if (f.kind === "render") return f.renderId != null && !!q.get("SELECT 1 FROM creation_renders WHERE id = ?", f.renderId);
    return existsSync(resolveInWorkspace(botId, f.path));
  } catch { return false; }
}

function toVersion(r: VersionRow, botId: string, withAvailability: boolean): CreationVersion {
  const files = json<VersionFile[]>(r.files, []).map((f) => {
    const clean: VersionFile = { kind: f.kind, path: f.path, name: f.name, bytes: f.bytes ?? null, digest: f.digest ?? null, ...(f.pageToken ? { pageToken: f.pageToken } : {}), ...(f.pageVersion != null ? { pageVersion: f.pageVersion } : {}), ...(f.renderId != null ? { renderId: f.renderId } : {}) };
    return withAvailability ? { ...clean, available: available(botId, clean) } : clean;
  });
  const author = r.author_kind === "user" ? { kind: "user" as const, id: r.author_id, name: q.get<{ name: string }>("SELECT name FROM users WHERE id = ?", r.author_id)?.name ?? "—" }
    : { kind: "bot" as const, id: r.author_id, name: bots.byId(r.author_id)?.name ?? "—" };
  const origin: ConversationTarget | null = r.bot_id && r.generation != null && r.seq != null ? { botId: r.bot_id, generation: r.generation, thread: r.thread ?? 0, seq: r.seq } : null;
  return { id: r.id, creationId: r.creation_id, n: r.n, baseVersionId: r.base_version_id, author, summary: r.summary, files, sources: json<CreationSource[]>(r.sources, []), missionId: r.mission_id, origin, createdAt: r.created_at };
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
/** The first file of the current version that can be shown as a thumbnail (no copy, no file read: names and kinds only). */
function coverOf(r: CreationRow): CreationSummary["cover"] {
  if (!r.current_version_id) return null;
  const v = q.get<{ files: string }>("SELECT files FROM creation_versions WHERE id = ?", r.current_version_id);
  for (const f of json<VersionFile[]>(v?.files ?? "[]", [])) {
    if (f.kind === "page" && f.pageToken && f.pageVersion != null) return { ...f, media: "page" };
    const kind = f.kind === "render" && f.renderId != null ? q.get<{ kind: string }>("SELECT kind FROM creation_renders WHERE id = ?", f.renderId)?.kind : null;
    if (kind === "image" || kind === "video" || kind === "page") return { ...f, media: kind };
    if (f.kind === "library" && IMAGE_EXT.test(f.path)) return { ...f, media: "image" };
    if (f.kind === "library" && VIDEO_EXT.test(f.path)) return { ...f, media: "video" };
  }
  return null;
}

export function creationSummary(r: CreationRow): CreationSummary {
  return {
    cover: coverOf(r),
    id: r.id, title: r.title, kind: isKind(r.kind) ? r.kind : "other", status: isStatus(r.status) ? r.status : "draft", botId: r.bot_id, missionId: r.mission_id,
    currentVersionId: r.current_version_id, versionCount: q.get<{ n: number }>("SELECT COUNT(*) AS n FROM creation_versions WHERE creation_id = ?", r.id)!.n,
    stage: r.stage, rev: r.rev, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

/** The créations of a mission that `userId` may read. */
export function creationSummariesOf(userId: string, missionId: string): CreationSummary[] {
  return q.all<CreationRow>("SELECT c.*, b.user_id AS owner_id FROM creations c JOIN bots b ON b.id = c.bot_id WHERE c.mission_id = ? ORDER BY c.updated_at DESC LIMIT 200", missionId)
    .filter((r) => !!accessToCreation(userId, r)).map(creationSummary);
}

export function creationDetail(userId: string, r: CreationRow, access: WorkAccess): CreationDetail {
  const versions = q.all<VersionRow>("SELECT * FROM creation_versions WHERE creation_id = ? ORDER BY n DESC LIMIT ?", r.id, MAX_VERSIONS)
    .map((v) => toVersion(v, r.bot_id, false)).map((v) => (access.owner || !v.origin || canOpenMessage(userId, v.origin) ? v : { ...v, origin: null }));
  const seen = new Set<string>();
  const sources: CreationSource[] = [];
  for (const s of [...versions.flatMap((v) => v.sources), ...links.of("creation", r.id, "source").map((l) => ({ kind: "url" as const, ref: l.ref, title: l.label }))]) {
    const k = `${s.kind}:${s.ref}`;
    if (!seen.has(k)) { seen.add(k); sources.push(s); }
  }
  const all = links.of("creation", r.id);
  return { ...creationSummary(r), versions, sources, links: access.owner ? all : all.map((l) => (l.target && !canOpenMessage(userId, l.target) ? { ...l, target: null } : l)), activity: activityOf("creation", r.id, userId), access };
}

export interface CreationFilter { missionId?: string; botId?: string; kind?: string; status?: string; q?: string; limit?: number }
export function listCreations(userId: string, f: CreationFilter = {}): CreationSummary[] {
  const limit = Math.max(1, Math.min(500, Math.floor(f.limit ?? 200) || 200));
  const own = q.all<CreationRow>("SELECT c.*, b.user_id AS owner_id FROM creations c JOIN bots b ON b.id = c.bot_id WHERE b.user_id = ? ORDER BY c.updated_at DESC LIMIT 2000", userId);
  const shared = sharedBotsFor(userId).filter((a) => a.canView).flatMap((a) => q.all<CreationRow>("SELECT c.*, b.user_id AS owner_id FROM creations c JOIN bots b ON b.id = c.bot_id WHERE c.bot_id = ? ORDER BY c.updated_at DESC LIMIT 500", a.bot.id))
    .filter((r) => !!accessToCreation(userId, r));
  const needle = (f.q ?? "").trim().toLowerCase();
  return [...own, ...shared]
    .filter((r) => (!f.missionId || r.mission_id === f.missionId) && (!f.botId || r.bot_id === f.botId) && (!f.kind || r.kind === f.kind) && (!f.status || r.status === f.status) && (!needle || r.title.toLowerCase().includes(needle)))
    .sort((a, b) => b.updated_at - a.updated_at).slice(0, limit).map(creationSummary);
}

export function getCreation(userId: string, id: string): CreationDetail {
  const { row, access } = readableCreation(userId, id);
  return creationDetail(userId, row, access);
}

export function getVersion(userId: string, id: string, versionId: string): CreationVersion {
  const { row, access } = readableCreation(userId, id);
  const v = versionRow(versionId);
  if (!v || v.creation_id !== row.id) throw new WorkError(404, "That version does not exist.");
  const out = toVersion(v, row.bot_id, true);
  return access.owner || !out.origin || canOpenMessage(userId, out.origin) ? out : { ...out, origin: null };
}

// ── Writing ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A mission the creation may belong to: of the same account (null clears it). */
function missionFor(ownerId: string, raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const m = q.get<{ id: string }>("SELECT id FROM missions WHERE id = ? AND user_id = ?", String(raw), ownerId);
  if (!m) bad("That mission does not exist.");
  return m!.id;
}

export interface NewCreation { botId: unknown; title: unknown; kind?: unknown; status?: unknown; missionId?: unknown }
export interface WorkPlace { origin?: ConversationTarget | null }

export function createCreation(userId: string, input: NewCreation, actor: Actor = { kind: "user", id: userId }, place: WorkPlace = {}): CreationDetail {
  const a = typeof input.botId === "string" ? botAccess(userId, input.botId) : null;
  if (!a || (!a.owner && !a.canTalk) || a.bot.kind === "room") bad("Choose one of your bots for this creation.");
  const bot = a!.bot;
  const title = line(input.title, 160);
  if (!title) bad("Give the creation a title.");
  const kind = input.kind === undefined ? "other" : input.kind;
  if (!isKind(kind)) bad("Unknown kind of creation.");
  const status = input.status === undefined ? "draft" : input.status;
  if (!isStatus(status)) bad("Unknown creation status.");
  const missionId = missionFor(bot.userId, input.missionId);
  const base = slugOf(title) || "creation";
  let slug = base;
  for (let i = 2; q.get("SELECT 1 FROM creations WHERE bot_id = ? AND slug = ?", bot.id, slug); i++) slug = `${base}-${i}`;
  const id = newId("cre");
  q.run("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at, kind, status, mission_id, created_by) VALUES (?, ?, ?, ?, 'build', ?, ?, ?, ?, ?, ?)",
    id, bot.id, slug, title, now(), now(), kind as string, status as string, missionId, actor.kind === "user" ? userId : bot.userId);
  if (place.origin) links.add(bot.userId, "creation", id, "conversation", `${place.origin.botId}:${place.origin.generation}:${place.origin.thread}`, "", { ...place.origin, seq: null });
  recordCreated("creation", id, actor, "Creation made: “{title}”.", { title });
  if (missionId) attachToMission(bot.userId, missionId, id, title, actor);
  return getCreation(userId, id);
}

function attachToMission(ownerId: string, missionId: string, creationId: string, title: string, actor: Actor) {
  if (links.add(ownerId, "mission", missionId, "creation", creationId, title)) recordChange("mission", missionId, actor, "linked", "linked", "Linked: {kind} {label}", { kind: "creation", label: title, ref: creationId });
}

export interface CreationPatch { title?: unknown; kind?: unknown; status?: unknown; missionId?: unknown; expectedRev?: unknown }
export function updateCreation(userId: string, id: string, p: CreationPatch, actor: Actor = { kind: "user", id: userId }): CreationDetail {
  const { row, access } = readableCreation(userId, id, true);
  if (p.expectedRev !== undefined && p.expectedRev !== null && Number(p.expectedRev) !== row.rev) {
    throw new WorkError(409, "This creation changed in the meantime: nothing was saved. Here is its latest state.", {}, { code: "revision_conflict", creation: creationDetail(userId, row, access) });
  }
  const fields: string[] = [];
  if (p.title !== undefined) { const v = line(p.title, 160); if (!v) bad("Give the creation a title."); if (v !== row.title) { q.run("UPDATE creations SET title = ? WHERE id = ?", v, id); fields.push("title"); } }
  if (p.kind !== undefined && p.kind !== row.kind) { if (!isKind(p.kind)) bad("Unknown kind of creation."); q.run("UPDATE creations SET kind = ? WHERE id = ?", p.kind as string, id); fields.push("kind"); }
  if (p.missionId !== undefined && (p.missionId ?? null) !== row.mission_id) {
    const m = missionFor(row.owner_id, p.missionId);
    q.run("UPDATE creations SET mission_id = ? WHERE id = ?", m, id); fields.push("mission");
    if (m) attachToMission(row.owner_id, m, id, row.title, actor);
  }
  if (p.status !== undefined && p.status !== row.status) {
    if (!isStatus(p.status)) bad("Unknown creation status.");
    q.run("UPDATE creations SET status = ? WHERE id = ?", p.status as string, id);
    recordChange("creation", id, actor, "status", "status", "Status changed to {status}.", { status: p.status });
  }
  if (fields.length) recordChange("creation", id, actor, "updated", "updated", "Changed: {fields}.", { fields: fields.join(", ") });
  return getCreation(userId, id);
}

// ── Versions ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function fingerprint(fd: number): { digest: string; bytes: number } {
  const h = createHash("sha256");
  const buf = Buffer.allocUnsafe(1 << 20);
  let bytes = 0;
  for (;;) { const n = readSync(fd, buf, 0, buf.length, null); if (!n) break; h.update(buf.subarray(0, n)); bytes += n; }
  return { digest: h.digest("hex"), bytes };
}

/** A file of the bot's library (or one of its published pages) as a version reference. */
export function fileRef(botId: string, raw: unknown): VersionFile {
  const rel = String((raw && typeof raw === "object" ? (raw as { path?: unknown }).path : raw) ?? "").trim().replace(/^\/root\/files\//, "").replace(/^~\/files\//, "");
  if (!rel) bad("Give the path of each file in the bot's library.");
  const name = rel.split("/").pop()!.slice(0, 120);
  const page = pages.forPath(botId, rel, config.publicUrl);
  if (page) {
    const v = pageVersions.list(botId, rel)[0];
    return { kind: "page", path: rel, name, bytes: v?.bytes ?? null, digest: null, pageToken: page.token, ...(v ? { pageVersion: v.id } : {}) };
  }
  let f: { fd: number };
  try { f = openLibraryFile(botId, rel); } catch { return bad("“{path}” cannot be read in the bot's library: save it there first.", { path: rel.slice(0, 200) }); }
  try { return { kind: "library", path: rel, name, ...fingerprint(f.fd) }; } finally { closeSync(f.fd); }
}

function sourcesFrom(ownerId: string, raw: unknown): CreationSource[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) bad("The sources must be a list.");
  if ((raw as unknown[]).length > MAX_SOURCES) bad("At most {n} sources per version.", { n: MAX_SOURCES });
  return (raw as unknown[]).map((s) => {
    const o = (s && typeof s === "object" ? s : { kind: "url", ref: s }) as Record<string, unknown>;
    const kind = String(o.kind ?? "url") as CreationSource["kind"];
    const ref = String(o.ref ?? o.url ?? "").trim().slice(0, 600);
    if (!(SOURCE_KINDS as readonly string[]).includes(kind) || !ref) bad("Each source needs a kind (url, file, creation, message) and a reference.");
    if (kind === "url" && !/^https?:\/\/\S+$/i.test(ref)) bad("A source is a web address (http or https).");
    if (kind === "creation" && !q.get("SELECT 1 FROM creations c JOIN bots b ON b.id = c.bot_id WHERE c.id = ? AND b.user_id = ?", ref, ownerId)) bad("That creation does not exist.");
    if (kind === "message") { const [b, g, sq] = ref.split(":"); if (bots.byId(b)?.userId !== ownerId || !messageTarget(b, Number(g), Number(sq))) bad("That message does not exist."); }
    if (kind === "file" && (/(^|\/)\.\.(\/|$)/.test(ref) || ref.startsWith("/"))) bad("Give a path inside the bot's library.");
    return { kind, ref, title: line(o.title ?? "", 200) };
  });
}

export interface NewVersion { baseVersionId?: unknown; summary?: unknown; files?: unknown; sources?: unknown; missionId?: unknown }
export interface VersionContext { origin?: ConversationTarget | null; renderId?: number; prebuiltFiles?: VersionFile[] }

/**
 * Saves a new version on `baseVersionId` (null/absent only while the creation has none). A stale base → 409 with the
 * latest version; nothing is written. Check and write happen in one transaction.
 */
export function saveVersion(userId: string, id: string, input: NewVersion, actor: Actor = { kind: "user", id: userId }, ctx: VersionContext = {}): { version: CreationVersion; creation: CreationDetail } {
  const { row } = readableCreation(userId, id, true);
  const files = ctx.prebuiltFiles ?? (() => {
    if (!Array.isArray(input.files) || !input.files.length) bad("A version needs at least one file of the bot's library.");
    if ((input.files as unknown[]).length > MAX_VERSION_FILES) bad("At most {n} files per version.", { n: MAX_VERSION_FILES });
    return (input.files as unknown[]).map((f) => fileRef(row.bot_id, f));
  })();
  const sources = sourcesFrom(row.owner_id, input.sources);
  const missionId = input.missionId !== undefined ? missionFor(row.owner_id, input.missionId) : row.mission_id;
  const base = input.baseVersionId === undefined || input.baseVersionId === null || input.baseVersionId === "" ? null : String(input.baseVersionId);
  const summary = line(input.summary ?? "", 300);
  const vid = ctx.renderId != null ? `crv_r${ctx.renderId}` : newId("crv");
  const conflict = q.tx(() => {
    const cur = q.get<{ current_version_id: string | null }>("SELECT current_version_id FROM creations WHERE id = ?", id)!.current_version_id;
    if (cur !== base) return cur ?? "none";
    const n = (q.get<{ n: number | null }>("SELECT MAX(n) AS n FROM creation_versions WHERE creation_id = ?", id)!.n ?? 0) + 1;
    if (n > MAX_VERSIONS * 4) throw new WorkError(409, "This creation has too many versions: start a new one.");
    const o = ctx.origin ?? null;
    q.run(`INSERT INTO creation_versions (id, creation_id, n, base_version_id, author_kind, author_id, summary, files, sources, mission_id, bot_id, generation, thread, seq, render_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, vid, id, n, base, actor.kind === "bot" ? "bot" : "user", actor.kind === "bot" ? actor.id : userId, summary,
      JSON.stringify(files), JSON.stringify(sources), missionId, o?.botId ?? row.bot_id, o?.generation ?? null, o?.thread ?? null, o?.seq ?? null, ctx.renderId ?? null, now());
    q.run("UPDATE creations SET current_version_id = ?, mission_id = COALESCE(mission_id, ?) WHERE id = ?", vid, missionId, id);
    return null;
  });
  if (conflict) {
    const latest = conflict === "none" ? null : toVersion(versionRow(conflict)!, row.bot_id, false);
    throw new WorkError(409, "This creation has a newer version than the one you started from: nothing was saved. Start again from the latest version.", {}, { code: "version_conflict", latest, currentVersionId: latest?.id ?? null });
  }
  const v = toVersion(versionRow(vid)!, row.bot_id, false);
  recordChange("creation", id, actor, "version", "version", "Version {n} saved: {summary}", { n: v.n, summary: summary || "—", versionId: vid }, vid);
  if (missionId) {
    if (!row.mission_id) attachToMission(row.owner_id, missionId, id, row.title, actor);
    recordChange("mission", missionId, actor, "linked", "output", "New version {n} of “{title}”.", { n: v.n, title: row.title, creationId: id, versionId: vid });
  }
  return { version: v, creation: getCreation(userId, id) };
}

/** Restoring an old version makes a new version with its files and sources (no version is ever erased). */
export function restoreVersion(userId: string, id: string, versionId: string, baseVersionId: unknown, actor: Actor = { kind: "user", id: userId }) {
  const old = getVersion(userId, id, versionId);
  const files = old.files.map(({ available: _a, ...f }) => f);
  return saveVersion(userId, id, { baseVersionId, summary: `↺ ${old.n}${old.summary ? ` — ${old.summary}` : ""}`, sources: old.sources }, actor, { prebuiltFiles: files });
}

/** creation_render (agent/creations.ts) also makes a version of the creation that references the render. */
export function versionFromRender(bot: BotRecord, creationId: string, render: { id: number; path: string; name: string; bytes: number; digest?: string; note: string; pageToken?: string | null; pageVersion?: number | null }, place: WorkPlace & { missionId?: string | null } = {}) {
  const cur = q.get<{ current_version_id: string | null; mission_id: string | null }>("SELECT current_version_id, mission_id FROM creations WHERE id = ?", creationId);
  if (!cur) return null;
  const file: VersionFile = { kind: "render", path: render.path, name: render.name, bytes: render.bytes, digest: render.digest ?? null, renderId: render.id, ...(render.pageToken ? { pageToken: render.pageToken } : {}), ...(render.pageVersion != null ? { pageVersion: render.pageVersion } : {}) };
  try {
    return saveVersion(bot.userId, creationId, { baseVersionId: cur.current_version_id, summary: render.note, missionId: cur.mission_id ?? place.missionId ?? undefined }, { kind: "bot", id: bot.id }, { origin: place.origin ?? null, renderId: render.id, prebuiltFiles: [file] }).version;
  } catch (err) { if (err instanceof WorkError) return null; throw err; }
}
