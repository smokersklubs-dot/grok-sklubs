/**
 * Missions et Créations (docs/experience/MISSIONS-CREATIONS.md §3–6): the HTTP bridge behind
 * web/src/lib/workApi.ts. Missions live in their own table (migration 048) and convert lazily
 * from board tasks (`mis_bt_<id>`, status follows the board until changed here); creations are
 * the existing trajectory catalogue (agent/creations.ts) extended with immutable versions —
 * each render also becomes a version (`crv_r<render>`) the first time it is read. Access (§5):
 * the owner, plus workspace members who may view the responsible bot (read) or manage it /
 * created the object and may talk to the bot (edit). Everything else answers 404.
 */
import { closeSync, existsSync } from "node:fs";
import type { Context, Hono } from "hono";
import { db, q } from "./db.js";
import { resolveCreationPage, workshopToken } from "./pagehistory.js";
import { creationCatalogue } from "./creationcatalogue.js";
import { clip, newId, now, bots, type UserRecord } from "./store.js";
import { tr } from "./i18n.js";
import { fail, body, HttpError } from "./routeinput.js";
import { emit } from "./bus.js";
import { botAccess, sharedBotsFor } from "./workspaces.js";
import { pickCoordinatorBot } from "./workboardroles.js";
import { hookMissionGoals, launchMission, launchOf } from "./missionlaunch.js";
import { creations, slugOf } from "./agent/creations.js";
import { addPromises, listPromises, removePromise } from "./missionpromises.js";
import { missionResultExists } from "./agent/missionproof.js";
import { isInlineImage, isInlineVideo, mimeOf, openLibraryFile } from "./computer.js";
import { textAtDigest } from "./botfileops.js";
import { AppDeliveryError,makeAppSourcePackage } from "./app-delivery-package.js";
import {
  CREATION_KINDS, CREATION_STATUSES, LINK_KINDS, MISSION_STATUSES, OPEN_MISSION_STATUSES, SOURCE_KINDS,
  type ConversationTarget, type CreationDetail, type CreationKind, type CreationStatus, type CreationSummary,
  type CreationVersion, type LinkKind, type MissionDetail, type MissionStatus, type MissionSummary,
  type VersionFile, type WorkEvent, type WorkLink,
} from "./missiontypes.js";

export interface MissionRow {
  id: string; user_id: string; created_by: string; title: string; goal: string; status: string;
  status_source: string; progress: number | null; progress_note: string; bot_id: string | null;
  helpers: string; budget_usd: number | null; deadline: number | null; approvals: string;
  origin_kind: string; origin_bot_id: string | null; origin_generation: number | null;
  origin_thread: number | null; origin_seq: number | null; origin_ref: string;
  rev: number; created_at: number; updated_at: number; ended_at: number | null;
}
export interface CreationRow {
  id: string; bot_id: string; slug: string; title: string; stage: string; generation: number | null;
  seq: number | null; kind: string | null; status: string | null; mission_id: string | null;
  current_version_id: string | null; rev: number; created_by: string | null;
  created_at: number; updated_at: number;
}
export interface VersionRow {
  id: string; creation_id: string; n: number; base_version_id: string | null;
  author_kind: string; author_id: string; author_name: string; summary: string;
  files: string; sources: string; mission_id: string | null;
  origin_bot_id: string | null; origin_generation: number | null; origin_thread: number | null;
  origin_seq: number | null; render_id: number | null; created_at: number;
}
interface LinkRow {
  id: number; object_kind: string; object_id: string; kind: string; ref: string; label: string;
  target_bot_id: string | null; target_generation: number | null; target_thread: number | null;
  target_seq: number | null; created_at: number;
}
type RenderRow = ReturnType<typeof creations.renders>[number];

const tableExists = (name: string): boolean =>
  !!q.get<{ n: number }>("SELECT 1 AS n FROM sqlite_master WHERE type = 'table' AND name = ?", name);
const jsonArr = <T,>(v: string): T[] => {
  try {
    const p = JSON.parse(v) as unknown;
    return Array.isArray(p) ? (p as T[]) : [];
  } catch {
    return [];
  }
};
const targetOf = (r: LinkRow): ConversationTarget | null =>
  r.target_bot_id ? { botId: r.target_bot_id, generation: r.target_generation ?? 0, thread: r.target_thread ?? 0, seq: r.target_seq } : null;
export const originTarget = (m: MissionRow): ConversationTarget | null =>
  m.origin_bot_id ? { botId: m.origin_bot_id, generation: m.origin_generation ?? 0, thread: m.origin_thread ?? 0, seq: m.origin_seq } : null;

// ── Access (§5) ────────────────────────────────────────────────────────────────────────────────
interface Access { read: boolean; edit: boolean; owner: boolean }
const NO_ACCESS: Access = { read: false, edit: false, owner: false };

export function missionAccess(userId: string, m: MissionRow): Access {
  if (m.user_id === userId) return { read: true, edit: true, owner: true };
  if (!m.bot_id) return m.created_by === userId ? { read: true, edit: true, owner: false } : NO_ACCESS;
  const acc = botAccess(userId, m.bot_id);
  if (!acc?.canView) return NO_ACCESS;
  // A member reached the bot through a share (canView); they read when it is theirs or the bot is shared to them.
  const read = m.created_by === userId || acc.share != null;
  const edit = acc.canManage || (m.created_by === userId && acc.canTalk);
  return { read, edit, owner: false };
}

export function creationAccess(userId: string, c: CreationRow): Access {
  const bot = bots.byId(c.bot_id);
  if (bot?.userId === userId) return { read: true, edit: true, owner: true };
  const acc = botAccess(userId, c.bot_id);
  if (!acc?.canView) return NO_ACCESS;
  const read = c.created_by === userId || acc.share != null;
  const edit = acc.canManage || (c.created_by === userId && acc.canTalk);
  return { read, edit, owner: false };
}

/** The responsible bot must exist and be talkable to by this user (its owner, or a member who may talk). */
function talkableBot(user: UserRecord, botId: unknown): string {
  const id = typeof botId === "string" ? botId : "";
  const acc = id ? botAccess(user.id, id) : null;
  if (!acc || !(acc.owner || acc.canTalk)) fail(404, tr(user.locale, "That bot does not exist."));
  return id;
}

// ── Events (§6) ────────────────────────────────────────────────────────────────────────────────
type WorkChange = "created" | "updated" | "status" | "progress" | "linked" | "decision" | "version";
export function emitWork(userIds: string[], object: "mission" | "creation", id: string, rev: number, change: WorkChange, versionId?: string): void {
  const ev = { type: "work", object, id, rev, change, ...(versionId ? { versionId } : {}) };
  for (const u of new Set(userIds)) emit(u, ev as unknown as Parameters<typeof emit>[1]);
}
export function recordEvent(objectKind: "mission" | "creation", objectId: string, rev: number, actor: { id: string; name: string; kind?: string }, kind: string, text: string, data: Record<string, unknown>, readers: string[]): void {
  q.run(
    "INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, actor_name, kind, text, data, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    objectKind, objectId, rev, actor.kind ?? "user", actor.id, actor.name, kind, text, JSON.stringify(data), now(),
  );
  const change = (["created", "updated", "status", "progress", "linked", "decision", "version"] as const).find((x) => x === kind) ?? "updated";
  emitWork(readers, objectKind, objectId, rev, change, typeof data.versionId === "string" ? data.versionId : undefined);
}
export const missionReaders = (m: MissionRow): string[] => [m.user_id, m.created_by];
export const creationReaders = (c: CreationRow): string[] => {
  const owner = bots.byId(c.bot_id)?.userId;
  return [owner ?? "", c.created_by ?? ""].filter(Boolean);
};

/** All the missions and créations this account can read (same access rules as the Missions and Créations pages, but
 *  without their 100-item display cap), reduced to their dates: the indicator history estimates past days from them
 *  (kpihistory.ts). Read only: board tasks not yet converted to missions are not counted. */
export function workDates(userId: string): { missions: { createdAt: number; endedAt: number | null; status: MissionStatus }[]; creations: { createdAt: number }[] } {
  const missions = q.all<MissionRow>(
    `SELECT m.* FROM missions m LEFT JOIN bots b ON b.id = m.bot_id
     WHERE m.user_id = ? OR m.created_by = ? OR b.user_id = ? OR m.bot_id IN (SELECT bot_id FROM bot_shares)`, userId, userId, userId,
  ).filter((m) => missionAccess(userId, m).read)
    .map((m) => ({ createdAt: m.created_at, endedAt: m.ended_at, status: missionSummary(m).status }));
  const creations = q.all<CreationRow>(
    `SELECT c.* FROM creations c JOIN bots b ON b.id = c.bot_id
     WHERE b.user_id = ? OR c.created_by = ? OR c.bot_id IN (SELECT bot_id FROM bot_shares)`, userId, userId,
  ).filter((c) => creationAccess(userId, c).read).map((c) => ({ createdAt: c.created_at }));
  return { missions, creations };
}

// ── Lazy conversions (§1/§8): board tasks become missions, renders become versions ─────────────
const BOARD_STATUS: Record<string, MissionStatus> = {
  waiting: "waiting", running: "running", review: "decision", delivering: "running", blocked: "blocked", done: "done",
};
function ensureBoardMissions(userId: string): void {
  if (!tableExists("board_tasks")) return;
  const tasks = q.all<{
    id: string; title: string; description: string; bot_id: string | null; state: string;
    created_at: number; updated_at: number; ended_at: number | null;
  }>("SELECT id, title, description, bot_id, state, created_at, updated_at, ended_at FROM board_tasks WHERE user_id = ?", userId);
  const at = now();
  for (const t of tasks) {
    const id = "mis_bt_" + t.id;
    const inserted = q.run(
      `INSERT OR IGNORE INTO missions (id, user_id, created_by, title, goal, status, status_source, bot_id, origin_kind, origin_ref, rev, created_at, updated_at, ended_at)
       VALUES (?, ?, ?, ?, ?, ?, 'board', ?, 'board', ?, 1, ?, ?, ?)`,
      id, userId, userId, t.title, t.description ?? "", BOARD_STATUS[t.state] ?? "waiting", t.bot_id, "board:" + t.id, t.created_at, t.updated_at, t.ended_at,
    ).changes;
    if (inserted > 0) {
      q.run(
        "INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, created_at) VALUES ('mission', ?, 'execution', ?, ?, ?)",
        id, "board:" + t.id, t.title, at,
      );
    }
  }
}

function renderVersionFile(r: RenderRow): VersionFile {
  const file: VersionFile = r.kind === "page"
    ? { kind: "page", path: r.path, name: r.name, bytes: r.bytes, digest: r.digest, renderId: r.id, ...(r.page_token ? { pageToken: r.page_token } : {}), ...(r.page_version != null ? { pageVersion: r.page_version } : {}) }
    : { kind: "render", path: r.path, name: r.name, bytes: r.bytes, digest: r.digest, renderId: r.id };
  return file;
}
const RENDER_KIND_TO_CREATION: Record<string, CreationKind> = { page: "page", image: "image", video: "video", file: "other" };

export function ensureCreationVersions(c: CreationRow): CreationRow {
  const renders = creations.renders(c.id);
  let current = c.current_version_id;
  let prev: string | null = null;
  for (const r of renders) {
    const vid = "crv_r" + r.id;
    q.run(
      `INSERT OR IGNORE INTO creation_versions (id, creation_id, n, base_version_id, author_kind, author_id, author_name, summary, files, sources, mission_id, origin_bot_id, origin_generation, origin_thread, origin_seq, render_id, created_at)
       VALUES (?, ?, ?, ?, 'bot', ?, '', ?, ?, '[]', ?, ?, ?, 0, ?, ?, ?)`,
      vid, c.id, r.n, prev, c.bot_id, r.note, JSON.stringify([renderVersionFile(r)]), c.mission_id, c.bot_id, c.generation, c.seq, r.id, r.created_at,
    );
    prev = vid;
  }
  const kind = c.kind ?? (renders.length ? RENDER_KIND_TO_CREATION[renders[renders.length - 1].kind] ?? "other" : "other");
  const status = c.status ?? (c.stage === "ready" ? "review" : "draft");
  const createdBy = c.created_by ?? bots.byId(c.bot_id)?.userId ?? c.bot_id;
  if (current == null && prev != null) current = prev;
  if (kind !== c.kind || status !== c.status || createdBy !== c.created_by || current !== c.current_version_id) {
    q.run("UPDATE creations SET kind = ?, status = ?, current_version_id = ?, created_by = ? WHERE id = ?", kind, status, current, createdBy, c.id);
    return { ...c, kind, status, current_version_id: current, created_by: createdBy };
  }
  return c;
}

// ── Serializers ────────────────────────────────────────────────────────────────────────────────
function liveBoardStatus(m: MissionRow): MissionStatus | null {
  if (m.status_source !== "board" || !tableExists("board_tasks")) return null;
  const taskId = m.id.startsWith("mis_bt_") ? m.id.slice("mis_bt_".length) : null;
  if (!taskId) return null;
  const t = q.get<{ state: string }>("SELECT state FROM board_tasks WHERE id = ?", taskId);
  return t ? BOARD_STATUS[t.state] ?? "waiting" : null;
}
function decisionLinks(missionId: string): { link: LinkRow; status: string; tool: string; title: string; askedAt: number; resolvedAt: number | null }[] {
  const links = q.all<LinkRow>("SELECT * FROM work_links WHERE object_kind = 'mission' AND object_id = ? AND kind = 'decision'", missionId);
  const out: { link: LinkRow; status: string; tool: string; title: string; askedAt: number; resolvedAt: number | null }[] = [];
  for (const link of links) {
    const a = q.get<{ tool: string; status: string; created_at: number; resolved_at: number | null }>(
      "SELECT tool, status, created_at, resolved_at FROM approvals WHERE id = ?", link.ref,
    );
    if (a) out.push({ link, status: a.status, tool: a.tool, title: link.label || a.tool, askedAt: a.created_at, resolvedAt: a.resolved_at });
  }
  return out;
}
export function missionSummary(m: MissionRow): MissionSummary {
  const status = liveBoardStatus(m) ?? (m.status as MissionStatus);
  const decisions = decisionLinks(m.id);
  const pending = decisions.filter((d) => d.status === "pending").length;
  const creationsCount = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM creations WHERE mission_id = ?", m.id)?.n ?? 0;
  return {
    id: m.id, title: m.title, goal: m.goal, status, state: pending > 0 && OPEN_MISSION_STATUSES.includes(status) ? "decision" : status,
    statusSource: m.status_source === "board" ? "board" : "own", progress: m.progress, progressNote: m.progress_note,
    ownerId: m.user_id, createdBy: m.created_by, botId: m.bot_id, helperIds: jsonArr<string>(m.helpers),
    constraints: { budgetUsd: m.budget_usd, deadline: m.deadline, approvals: m.approvals === "ask_first" ? "ask_first" : "default" },
    origin: { kind: (["conversation", "routine", "board", "manual"] as const).find((k) => k === m.origin_kind) ?? "manual", target: originTarget(m), ref: m.origin_ref },
    pendingDecisions: pending, creationCount: creationsCount, rev: m.rev, createdAt: m.created_at, updatedAt: m.updated_at, endedAt: m.ended_at,
  };
}
function linkOut(r: LinkRow, viewer: string): WorkLink {
  const ref = r.kind === "page" ? workshopToken(db, viewer, r.ref) ?? r.ref : r.ref;
  return { id: r.id, kind: r.kind as LinkKind, ref, label: r.label, target: targetOf(r), createdAt: r.created_at };
}
function eventOut(r: { id: number; rev: number; actor_kind: string; actor_id: string; actor_name: string; kind: string; text: string; data: string; at: number }): WorkEvent {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(r.data) as Record<string, unknown>;
  } catch { /* keep {} */ }
  return { id: r.id, rev: r.rev, at: r.at, actor: { kind: (["user", "bot", "system"] as const).find((k) => k === r.actor_kind) ?? "system", id: r.actor_id, name: r.actor_name }, kind: r.kind, text: r.text, data };
}
const eventsOf = (kind: "mission" | "creation", id: string, limit = 50, before?: number): WorkEvent[] =>
  q.all("SELECT * FROM work_events WHERE object_kind = ? AND object_id = ? AND (? IS NULL OR id < ?) ORDER BY id DESC LIMIT ?", kind, id, before ?? null, before ?? null, limit)
    .map((r) => eventOut(r as never));

function fileAvailable(c: CreationRow, f: VersionFile): boolean {
  try {
    if (f.kind === "page") return f.pageToken != null && f.pageVersion != null;
    if (f.kind === "render" && f.renderId != null) {
      const r = creations.render(c.id, f.renderId);
      const p = r ? creations.copyPath(c.bot_id, r) : null;
      return !!p && existsSync(p);
    }
    const opened = openLibraryFile(c.bot_id, f.path);
    closeSync(opened.fd);
    return true;
  } catch {
    return false;
  }
}
type Records = Map<string, VersionFile[]>;
/** The files the bot (or its owner) put in this creation's versions, by path, the latest first. Read once per request. */
function recordsOf(c: CreationRow): Records {
  const out: Records = new Map();
  for (const v of q.all<{ files: string }>("SELECT files FROM creation_versions WHERE creation_id = ? AND (author_kind <> 'user' OR author_id = ?) ORDER BY n DESC", c.id, bots.byId(c.bot_id)?.userId ?? ""))
    for (const f of jsonArr<VersionFile>(v.files)) { const l = out.get(f.path); if (l) l.push(f); else out.set(f.path, [f]); }
  return out;
}
/**
 * For someone who does not own the bot: the creation's own record of this file, i.e. the latest version by the bot (or its
 * owner) that carries it, with the same content when `f` names one. Null: this creation never had that file, so nothing
 * is said about it. A version gives no access to the bot's other files.
 */
function recordedFile(records: Records, f: VersionFile): VersionFile | null {
  const found = records.get(f.path)?.find((x) => (f.digest == null || x.digest === f.digest) && (f.renderId == null || x.renderId === f.renderId) && (f.pageVersion == null || x.pageVersion === f.pageVersion));
  if (!found) return null;
  const { available: _drop, ...file } = found;
  return file;
}
const ownsCreation = (c: CreationRow, viewerId?: string) => !viewerId || bots.byId(c.bot_id)?.userId === viewerId;
export function versionOut(c: CreationRow, v: VersionRow, viewerId?: string, records = ownsCreation(c, viewerId) ? null : recordsOf(c)): CreationVersion {
  const files = jsonArr<VersionFile>(v.files).map((file) => {
    if (records && !recordedFile(records, file)) return { ...file, pageToken: undefined, available: false };
    const f = resolveCreationPage(db, viewerId, c.bot_id, file);
    return { ...f, available: fileAvailable(c, f) };
  });
  return {
    id: v.id, creationId: v.creation_id, n: v.n, baseVersionId: v.base_version_id,
    author: { kind: (["user", "bot", "system"] as const).find((k) => k === v.author_kind) ?? "system", id: v.author_id, name: v.author_name },
    summary: v.summary, files, sources: jsonArr(v.sources), missionId: v.mission_id,
    origin: v.origin_bot_id ? { botId: v.origin_bot_id, generation: v.origin_generation ?? 0, thread: v.origin_thread ?? 0, seq: v.origin_seq } : null,
    createdAt: v.created_at,
  };
}
export function creationSummary(c: CreationRow, viewerId?: string): CreationSummary {
  const versions = q.all<VersionRow>("SELECT * FROM creation_versions WHERE creation_id = ? ORDER BY n", c.id);
  const current = versions.find((v) => v.id === c.current_version_id) ?? versions[versions.length - 1] ?? null;
  let cover: CreationSummary["cover"] = null;
  if (current) {
    for (const file of jsonArr<VersionFile>(current.files)) {
      const f = resolveCreationPage(db, viewerId, c.bot_id, file);
      if (f.kind === "page" && f.pageToken && f.pageVersion != null) { cover = { ...f, media: "page" }; break; }
      const mime = mimeOf(f.name || f.path);
      if (isInlineImage(mime)) { cover = { ...f, media: "image" }; break; }
      if (isInlineVideo(mime)) { cover = { ...f, media: "video" }; break; }
    }
  }
  return {
    id: c.id, title: c.title, kind: (CREATION_KINDS as readonly string[]).includes(c.kind ?? "") ? (c.kind as CreationKind) : "other",
    status: (CREATION_STATUSES as readonly string[]).includes(c.status ?? "") ? (c.status as CreationStatus) : "draft",
    botId: c.bot_id, missionId: c.mission_id, currentVersionId: current?.id ?? null, versionCount: versions.length,
    stage: c.stage, cover, rev: c.rev, createdAt: c.created_at, updatedAt: c.updated_at,
  };
}
export function missionDetail(user: UserRecord, m: MissionRow): MissionDetail {
  const access = missionAccess(user.id, m);
  const links = q.all<LinkRow>("SELECT * FROM work_links WHERE object_kind = 'mission' AND object_id = ? ORDER BY id", m.id).map((r) => linkOut(r, user.id));
  const decisions = decisionLinks(m.id).map((d) => ({
    approvalId: d.link.ref, tool: d.tool, status: d.status, title: d.title, askedAt: d.askedAt, resolvedAt: d.resolvedAt,
    target: targetOf(d.link) ?? { botId: m.bot_id ?? "", generation: 0, thread: 0, seq: null },
  }));
  const creationsList = q.all<CreationRow>("SELECT * FROM creations WHERE mission_id = ? ORDER BY updated_at DESC", m.id)
    .filter((c) => creationAccess(user.id, c).read)
    .map((c) => creationSummary(ensureCreationVersions(c), user.id));
  const l = launchOf(m.id, m.bot_id);
  const launch = l ? { at: l.at, botId: l.botId, target: { botId: l.botId, generation: l.generation, thread: l.thread, seq: l.thread } } : null;
  const promises = listPromises(m.id, (p) => missionResultExists(m, m.bot_id ?? "", jsonArr<string>(m.helpers), p));
  return { ...missionSummary(m), links, decisions, creations: creationsList, activity: eventsOf("mission", m.id), access: { canEdit: access.edit, owner: access.owner }, launch, promises };
}
export function creationDetail(user: UserRecord, cIn: CreationRow): CreationDetail {
  const c = ensureCreationVersions(cIn);
  const access = creationAccess(user.id, c);
  const records = ownsCreation(c, user.id) ? null : recordsOf(c);
  const versions = q.all<VersionRow>("SELECT * FROM creation_versions WHERE creation_id = ? ORDER BY n DESC", c.id).map((v) => versionOut(c, v, user.id, records));
  const current = versions.find((v) => v.id === c.current_version_id) ?? versions[0] ?? null;
  const links = q.all<LinkRow>("SELECT * FROM work_links WHERE object_kind = 'creation' AND object_id = ? ORDER BY id", c.id).map((r) => linkOut(r, user.id));
  return { ...creationSummary(c, user.id), versions, sources: current?.sources ?? [], links, activity: eventsOf("creation", c.id), access: { canEdit: access.edit, owner: access.owner } };
}

// ── Validation helpers ─────────────────────────────────────────────────────────────────────────
const str = (v: unknown, max: number): string => clip(typeof v === "string" ? v : "", max);
export function parseConstraints(user: UserRecord, v: unknown, base?: MissionRow): MissionSummary["constraints"] {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const prev = base ? { budgetUsd: base.budget_usd, deadline: base.deadline, approvals: base.approvals === "ask_first" ? "ask_first" as const : "default" as const } : { budgetUsd: null, deadline: null, approvals: "default" as const };
  let budgetUsd = prev.budgetUsd;
  if ("budgetUsd" in o) budgetUsd = o.budgetUsd === null ? null : Number(o.budgetUsd);
  if (budgetUsd != null && (!Number.isFinite(budgetUsd) || budgetUsd < 0)) fail(400, tr(user.locale, "That budget does not work."));
  let deadline = prev.deadline;
  if ("deadline" in o) {
    const d = o.deadline as string | number | null;
    deadline = d === null ? null : typeof d === "number" ? d : Date.parse(String(d));
    if (deadline != null && !Number.isFinite(deadline)) fail(400, tr(user.locale, "That deadline does not work."));
  }
  const approvals = o.approvals === "ask_first" || o.approvals === "default" ? o.approvals : o.approvals === undefined ? prev.approvals : fail(400, tr(user.locale, "That approvals choice does not work."));
  return { budgetUsd, deadline, approvals };
}
export function missionRow(id: string): MissionRow | null {
  return q.get<MissionRow>("SELECT * FROM missions WHERE id = ?", id) ?? null;
}
function readableMission(user: UserRecord, id: string): MissionRow {
  const m = missionRow(id);
  if (!m) throw new HttpError(404, tr(user.locale, "That mission does not exist."));
  if (!missionAccess(user.id, m).read) throw new HttpError(404, tr(user.locale, "That mission does not exist."));
  return m;
}
export function creationRow(id: string): CreationRow | null {
  return q.get<CreationRow>("SELECT * FROM creations WHERE id = ?", id) ?? null;
}
function readableCreation(user: UserRecord, id: string): CreationRow {
  const c = creationRow(id);
  if (!c) throw new HttpError(404, tr(user.locale, "That creation does not exist."));
  if (!creationAccess(user.id, c).read) throw new HttpError(404, tr(user.locale, "That creation does not exist."));
  return c;
}
function editableCreation(user: UserRecord, id: string): CreationRow {
  const c = readableCreation(user, id);
  if (!creationAccess(user.id, c).edit) fail(404, tr(user.locale, "That creation does not exist."));
  return c;
}
function editableMission(user: UserRecord, id: string): MissionRow {
  const m = readableMission(user, id);
  if (!missionAccess(user.id, m).edit) fail(404, tr(user.locale, "That mission does not exist."));
  return m;
}
const TERMINAL: readonly MissionStatus[] = ["done", "failed", "cancelled"];

export function insertMissionRow(m: MissionRow): void {
  q.run(
    `INSERT INTO missions (id, user_id, created_by, title, goal, status, status_source, progress, progress_note, bot_id, helpers, budget_usd, deadline, approvals, origin_kind, origin_bot_id, origin_generation, origin_thread, origin_seq, origin_ref, rev, created_at, updated_at, ended_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    m.id, m.user_id, m.created_by, m.title, m.goal, m.status, m.status_source, m.progress, m.progress_note, m.bot_id, m.helpers, m.budget_usd, m.deadline, m.approvals, m.origin_kind, m.origin_bot_id, m.origin_generation, m.origin_thread, m.origin_seq, m.origin_ref, m.rev, m.created_at, m.updated_at, m.ended_at,
  );
}

export function updateMissionRow(m: MissionRow): void {
  q.run(
    `UPDATE missions SET title=?, goal=?, status=?, status_source=?, progress=?, progress_note=?,
     bot_id=?, helpers=?, budget_usd=?, deadline=?, approvals=?, rev=?, updated_at=?, ended_at=? WHERE id=?`,
    m.title, m.goal, m.status, m.status_source, m.progress, m.progress_note, m.bot_id, m.helpers, m.budget_usd, m.deadline, m.approvals, m.rev, m.updated_at, m.ended_at, m.id,
  );
}

export function normalizeVersionFiles(raw: unknown): VersionFile[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((f): VersionFile => {
    if (typeof f === "string") return { kind: "library", path: f, name: f.split("/").pop() ?? f, bytes: 0, digest: null };
    const o = f as Record<string, unknown>;
    const pth = typeof o.path === "string" ? o.path : "";
    return {
      kind: (["library", "page", "render"] as const).find((k) => k === o.kind) ?? "library",
      path: pth, name: typeof o.name === "string" ? o.name : pth.split("/").pop() ?? pth,
      bytes: Number(o.bytes) || 0, digest: typeof o.digest === "string" ? o.digest : null,
      ...(typeof o.pageToken === "string" ? { pageToken: o.pageToken } : {}),
      ...(o.pageVersion != null ? { pageVersion: Number(o.pageVersion) } : {}),
      ...(o.renderId != null ? { renderId: Number(o.renderId) } : {}),
    };
  }).filter((f) => f.path);
}

export function normalizeCreationSources(raw: unknown): CreationVersion["sources"] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
    .filter((s) => (SOURCE_KINDS as readonly string[]).includes(String(s.kind)) && typeof s.ref === "string")
    .map((s) => ({ kind: s.kind as CreationVersion["sources"][number]["kind"], ref: String(s.ref), title: typeof s.title === "string" ? s.title : "" }));
}

export type InsertVersionResult =
  | { ok: true; version: VersionRow; creation: CreationRow }
  | { conflict: true; creation: CreationRow }
  | { missing: true };

/** One immutable version appended in a single transaction (routes and bot tools share this). */
export function insertCreationVersion(a: {
  creationId: string; baseVersionId: string | null; summary: string;
  files: VersionFile[]; sources: CreationVersion["sources"];
  author: { kind: "user" | "bot"; id: string; name: string };
}): InsertVersionResult {
  return q.tx((): InsertVersionResult => {
    const row = creationRow(a.creationId);
    if (!row) return { missing: true };
    const ensured = ensureCreationVersions(row);
    if (a.baseVersionId !== ensured.current_version_id) return { conflict: true, creation: ensured };
    const at = now();
    const v: VersionRow = {
      id: newId("crv"), creation_id: ensured.id,
      n: (q.get<{ n: number }>("SELECT COALESCE(MAX(n), 0) AS n FROM creation_versions WHERE creation_id = ?", ensured.id)?.n ?? 0) + 1,
      base_version_id: a.baseVersionId, author_kind: a.author.kind, author_id: a.author.id, author_name: a.author.name,
      summary: a.summary, files: JSON.stringify(a.files), sources: JSON.stringify(a.sources),
      mission_id: ensured.mission_id, origin_bot_id: null, origin_generation: null, origin_thread: null,
      origin_seq: null, render_id: null, created_at: at,
    };
    q.run(
      "INSERT INTO creation_versions (id, creation_id, n, base_version_id, author_kind, author_id, author_name, summary, files, sources, mission_id, origin_bot_id, origin_generation, origin_thread, origin_seq, render_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      v.id, v.creation_id, v.n, v.base_version_id, v.author_kind, v.author_id, v.author_name, v.summary, v.files, v.sources, v.mission_id, v.origin_bot_id, v.origin_generation, v.origin_thread, v.origin_seq, v.render_id, v.created_at,
    );
    const rev = ensured.rev + 1;
    q.run("UPDATE creations SET current_version_id = ?, rev = ?, updated_at = ? WHERE id = ?", v.id, rev, at, ensured.id);
    return { ok: true, version: v, creation: { ...ensured, current_version_id: v.id, rev, updated_at: at } };
  });
}


export function registerMissionRoutes(api: Hono<any>): void {
  const userOf = (c: Context): UserRecord => c.get("user") as UserRecord;
  hookMissionGoals();

  api.get("/missions", (c) => {
    const user = userOf(c);
    ensureBoardMissions(user.id);
    const rows = q.all<MissionRow>(
      `SELECT m.* FROM missions m LEFT JOIN bots b ON b.id = m.bot_id
       WHERE m.user_id = ? OR m.created_by = ? OR b.user_id = ? OR m.bot_id IN (SELECT bot_id FROM bot_shares)
       ORDER BY m.updated_at DESC LIMIT 500`,
      user.id, user.id, user.id,
    ).filter((m) => missionAccess(user.id, m).read);
    const fStatus = c.req.query("status");
    const open = c.req.query("open") === "1";
    const fBot = c.req.query("botId");
    const conv = c.req.query("conversation");
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 100));
    const linked = conv ? new Set(q.all<{ object_id: string }>(
      "SELECT object_id FROM work_links WHERE object_kind = 'mission' AND target_bot_id = ? AND target_generation = ?",
      conv.split(":")[0] ?? "", Number(conv.split(":")[1]) || 0,
    ).map((r) => r.object_id)) : null;
    const [convBot, convGen] = conv ? conv.split(":") : [];
    const kept = rows.filter((m) => {
      const s = missionSummary(m);
      if (fStatus && s.status !== fStatus) return false;
      if (open && !OPEN_MISSION_STATUSES.includes(s.status)) return false;
      if (fBot && m.bot_id !== fBot) return false;
      if (conv && !(linked?.has(m.id) || (m.origin_bot_id === convBot && m.origin_generation === Number(convGen)))) return false;
      return true;
    });
    return c.json({ missions: kept.slice(0, limit).map((m) => missionSummary(m)) });
  });

  api.post("/missions", async (c) => {
    const user = userOf(c);
    const b = await body(c);
    const title = str(b.title, 200);
    if (!title) fail(400, tr(user.locale, "Give the mission a title."));
    const botId = b.botId === undefined || b.botId === null || b.botId === "" ? pickCoordinatorBot(user.id) ?? fail(400, tr(user.locale, "Give the mission a bot: this account has no agent bot to take it.")) : talkableBot(user, b.botId);
    const helpers = [...new Set((Array.isArray(b.helpers) ? b.helpers : []).filter((h): h is string => typeof h === "string" && h !== botId && !!botAccess(user.id, h)?.canView))];
    const status = (MISSION_STATUSES as readonly string[]).includes(String(b.status)) ? (b.status as MissionStatus) : "draft";
    const constraints = parseConstraints(user, b.constraints);
    let originKind = "manual";
    let origin: ConversationTarget | null = null;
    let originRef = "";
    const o = b.origin as { botId?: unknown; seq?: unknown; generation?: unknown } | undefined;
    if (o && typeof o.botId === "string" && Number.isFinite(Number(o.seq))) {
      const acc = botAccess(user.id, o.botId);
      if (!acc?.canView) fail(404, tr(user.locale, "That bot does not exist."));
      const generation = Number.isFinite(Number(o.generation)) ? Number(o.generation) : (bots.byId(o.botId)?.generation ?? 0);
      origin = { botId: o.botId, generation, thread: 0, seq: Number(o.seq) };
      originKind = "conversation";
      originRef = `message:${o.botId}:${generation}:${Number(o.seq)}`;
    }
    const at = now();
    const m: MissionRow = {
      id: newId("mis"), user_id: user.id, created_by: user.id, title, goal: str(b.goal, 4000), status, status_source: "own",
      progress: null, progress_note: "", bot_id: botId, helpers: JSON.stringify(helpers),
      budget_usd: constraints.budgetUsd, deadline: constraints.deadline, approvals: constraints.approvals,
      origin_kind: originKind, origin_bot_id: origin?.botId ?? null, origin_generation: origin?.generation ?? null,
      origin_thread: origin?.thread ?? null, origin_seq: origin?.seq ?? null, origin_ref: originRef,
      rev: 1, created_at: at, updated_at: at, ended_at: TERMINAL.includes(status) ? at : null,
    };
    insertMissionRow(m);
    if (b.promises !== undefined) addPromises(m.id, b.promises, { kind: "user", id: user.id });
    recordEvent("mission", m.id, 1, user, "created", title, {}, missionReaders(m));
    launchMission(user, m, true); // created « en cours »: entrusted to its bot now; a draft starts nothing
    return c.json({ mission: missionDetail(user, m) }, 201);
  });

  api.get("/missions/:missionId", (c) => {
    const user = userOf(c);
    return c.json({ mission: missionDetail(user, readableMission(user, c.req.param("missionId"))) });
  });

  api.patch("/missions/:missionId", async (c) => {
    const user = userOf(c);
    const m = editableMission(user, c.req.param("missionId"));
    const b = await body(c);
    if (b.expectedRev !== undefined && Number(b.expectedRev) !== m.rev)
      return c.json({ error: tr(user.locale, "This mission changed since you opened it."), code: "revision_conflict", mission: missionDetail(user, m) }, 409);
    const at = now();
    const next: MissionRow = { ...m, updated_at: at, rev: m.rev + 1 };
    let change: WorkChange = "updated";
    if (typeof b.title === "string" && str(b.title, 200)) next.title = str(b.title, 200);
    if (typeof b.goal === "string") next.goal = clip(b.goal, 4000);
    if ((MISSION_STATUSES as readonly string[]).includes(String(b.status))) {
      next.status = b.status as string;
      next.status_source = "own";
      change = "status";
      next.ended_at = TERMINAL.includes(b.status as MissionStatus) ? at : null;
    }
    if (change === "updated" && ("progress" in b || "progressNote" in b)) change = "progress";
    if ("progress" in b) next.progress = b.progress === null ? null : Math.min(100, Math.max(0, Math.round(Number(b.progress)) || 0));
    if (typeof b.progressNote === "string") next.progress_note = clip(b.progressNote, 500);
    if (b.botId !== undefined) next.bot_id = talkableBot(user, b.botId);
    if (Array.isArray(b.helpers)) next.helpers = JSON.stringify([...new Set(b.helpers.filter((h): h is string => typeof h === "string" && h !== next.bot_id && !!botAccess(user.id, h)?.canView))]);
    if (b.constraints !== undefined) {
      const cc = parseConstraints(user, b.constraints, m);
      next.budget_usd = cc.budgetUsd; next.deadline = cc.deadline; next.approvals = cc.approvals;
    }
    updateMissionRow(next);
    recordEvent("mission", m.id, next.rev, user, change, next.title, {}, missionReaders(next));
    // « En cours » entrusts the mission to its bot (once per bot: saving the same state again sends nothing).
    if (next.status === "running") launchMission(user, next, m.status !== "running" || m.bot_id !== next.bot_id);
    return c.json({ mission: missionDetail(user, next) });
  });

  api.post("/missions/:missionId/links", async (c) => {
    const user = userOf(c);
    const m = editableMission(user, c.req.param("missionId"));
    const b = await body(c);
    const kind = (LINK_KINDS as readonly string[]).includes(String(b.kind)) ? (b.kind as LinkKind) : fail(400, tr(user.locale, "That link kind does not work."));
    const ref = str(b.ref, 500);
    if (!ref) fail(400, tr(user.locale, "Give the link a reference."));
    let target: ConversationTarget | null = null;
    if (kind === "decision") {
      const a = q.get<{ bot_id: string; generation: number; seq: number }>("SELECT bot_id, generation, seq FROM approvals WHERE id = ?", ref);
      if (!a || !botAccess(user.id, a.bot_id)?.canView) fail(404, tr(user.locale, "That decision does not exist."));
      target = { botId: a!.bot_id, generation: a!.generation, thread: 0, seq: a!.seq };
    } else if (kind === "message" || kind === "conversation") {
      const parts = ref.replace(/^(message|conversation):/, "").split(":");
      if (parts.length >= 2 && parts[0]) target = { botId: parts[0], generation: Number(parts[1]) || 0, thread: 0, seq: parts[2] !== undefined ? Number(parts[2]) : null };
    }
    const inserted = q.run(
      "INSERT OR IGNORE INTO work_links (object_kind, object_id, kind, ref, label, target_bot_id, target_generation, target_thread, target_seq, created_at) VALUES ('mission', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      m.id, kind, ref, str(b.label, 200), target?.botId ?? null, target?.generation ?? null, target?.thread ?? null, target?.seq ?? null, now(),
    ).changes > 0;
    if (inserted) {
      const rev = m.rev + 1;
      q.run("UPDATE missions SET rev = ?, updated_at = ? WHERE id = ?", rev, now(), m.id);
      recordEvent("mission", m.id, rev, user, "linked", ref, { linkKind: kind }, missionReaders(m));
      return c.json({ mission: missionDetail(user, missionRow(m.id)!) }, 201);
    }
    return c.json({ mission: missionDetail(user, m) });
  });

  api.delete("/missions/:missionId/links/:linkId", (c) => {
    const user = userOf(c);
    const m = editableMission(user, c.req.param("missionId"));
    const del = q.run("DELETE FROM work_links WHERE id = ? AND object_kind = 'mission' AND object_id = ?", Number(c.req.param("linkId")), m.id);
    if (!del.changes) fail(404, tr(user.locale, "That link does not exist."));
    const rev = m.rev + 1;
    q.run("UPDATE missions SET rev = ?, updated_at = ? WHERE id = ?", rev, now(), m.id);
    recordEvent("mission", m.id, rev, user, "linked", "", {}, missionReaders(m));
    return c.json({ mission: missionDetail(user, missionRow(m.id)!) });
  });

  // Promesses prouvées (missionpromises.ts): the owner writes what must be true at the end; the bot proves each one.
  api.post("/missions/:missionId/promises", async (c) => {
    const user = userOf(c);
    const m = editableMission(user, c.req.param("missionId"));
    const b = await body(c);
    const r = addPromises(m.id, b.texts ?? b.text, { kind: "user", id: user.id });
    if (!r.added) fail(r.full ? 409 : 400, tr(user.locale, r.full ? "This mission already has the maximum number of promises." : "Write the promise."));
    const rev = m.rev + 1;
    q.run("UPDATE missions SET rev = ?, updated_at = ? WHERE id = ?", rev, now(), m.id);
    recordEvent("mission", m.id, rev, user, "updated", "", { promises: r.added }, missionReaders(m));
    return c.json({ mission: missionDetail(user, missionRow(m.id)!) });
  });

  api.delete("/missions/:missionId/promises/:promiseId", (c) => {
    const user = userOf(c);
    const m = editableMission(user, c.req.param("missionId"));
    const r = removePromise(m.id, Number(c.req.param("promiseId")));
    if (r === "missing") fail(404, tr(user.locale, "That promise does not exist."));
    if (r === "kept") fail(409, tr(user.locale, "That promise is kept: its proof stays with the mission."));
    const rev = m.rev + 1;
    q.run("UPDATE missions SET rev = ?, updated_at = ? WHERE id = ?", rev, now(), m.id);
    recordEvent("mission", m.id, rev, user, "updated", "", {}, missionReaders(m));
    return c.json({ mission: missionDetail(user, missionRow(m.id)!) });
  });

  api.get("/missions/:missionId/activity", (c) => {
    const user = userOf(c);
    const m = readableMission(user, c.req.param("missionId"));
    const before = c.req.query("before") ? Number(c.req.query("before")) : undefined;
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
    return c.json({ events: eventsOf("mission", m.id, limit, Number.isFinite(before) ? before : undefined) });
  });

  api.get("/creations", (c) => {
    const user = userOf(c);
    const shared = sharedBotsFor(user.id).filter((a) => a.canView && a.share).map((a) => a.bot.id);
    const result = creationCatalogue(db, user.id, shared, c.req.query(), (id) =>
      creationSummary(ensureCreationVersions(readableCreation(user, id)), user.id));
    c.header("Cache-Control", "private, no-store");
    return c.json(c.req.query("catalogue") === "1" ? result : { creations: result.creations });
  });

  api.post("/creations", async (c) => {
    const user = userOf(c);
    const b = await body(c);
    const botId = talkableBot(user, b.botId);
    const title = str(b.title, 200);
    if (!title) fail(400, tr(user.locale, "Give the creation a title."));
    if (b.missionId) readableMission(user, String(b.missionId));
    let slug = slugOf(title) || "creation";
    for (let i = 2; creations.bySlug(botId, slug); i++) slug = `${slugOf(title) || "creation"}-${i}`;
    const at = now();
    const cRow: CreationRow = {
      id: newId("cre"), bot_id: botId, slug, title, stage: "study", generation: null, seq: null,
      kind: (CREATION_KINDS as readonly string[]).includes(String(b.kind)) ? (b.kind as string) : "other",
      status: (CREATION_STATUSES as readonly string[]).includes(String(b.status)) ? (b.status as string) : "draft",
      mission_id: b.missionId ? String(b.missionId) : null, current_version_id: null, rev: 1, created_by: user.id,
      created_at: at, updated_at: at,
    };
    q.run(
      "INSERT INTO creations (id, bot_id, slug, title, stage, generation, seq, kind, status, mission_id, current_version_id, rev, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      cRow.id, cRow.bot_id, cRow.slug, cRow.title, cRow.stage, cRow.generation, cRow.seq, cRow.kind, cRow.status, cRow.mission_id, cRow.current_version_id, cRow.rev, cRow.created_by, cRow.created_at, cRow.updated_at,
    );
    recordEvent("creation", cRow.id, 1, user, "created", title, {}, creationReaders(cRow));
    return c.json({ creation: creationDetail(user, cRow) }, 201);
  });

  api.get("/creations/:creationId", (c) => {
    const user = userOf(c);
    return c.json({ creation: creationDetail(user, readableCreation(user, c.req.param("creationId"))) });
  });

  api.patch("/creations/:creationId", async (c) => {
    const user = userOf(c);
    const cur = editableCreation(user, c.req.param("creationId"));
    const b = await body(c);
    if (b.expectedRev !== undefined && Number(b.expectedRev) !== cur.rev)
      return c.json({ error: tr(user.locale, "This creation changed since you opened it."), code: "revision_conflict", creation: creationDetail(user, cur) }, 409);
    const next: CreationRow = { ...ensureCreationVersions(cur), rev: cur.rev + 1, updated_at: now() };
    if (typeof b.title === "string" && str(b.title, 200)) next.title = str(b.title, 200);
    if ((CREATION_KINDS as readonly string[]).includes(String(b.kind))) next.kind = String(b.kind);
    if ((CREATION_STATUSES as readonly string[]).includes(String(b.status))) next.status = String(b.status);
    if (b.missionId !== undefined) {
      if (b.missionId === null) next.mission_id = null;
      else {
        readableMission(user, String(b.missionId));
        next.mission_id = String(b.missionId);
      }
    }
    q.run(
      "UPDATE creations SET title=?, kind=?, status=?, mission_id=?, rev=?, updated_at=? WHERE id=?",
      next.title, next.kind, next.status, next.mission_id, next.rev, next.updated_at, next.id,
    );
    recordEvent("creation", next.id, next.rev, user, "updated", next.title, {}, creationReaders(next));
    return c.json({ creation: creationDetail(user, next) });
  });

  const conflictVersion = (c: Context, user: UserRecord, cur: CreationRow) => {
    const versions = q.all<VersionRow>("SELECT * FROM creation_versions WHERE creation_id = ? ORDER BY n DESC", cur.id);
    const latestRow = versions.find((v) => v.id === cur.current_version_id) ?? versions[0] ?? null;
    return c.json(
      { error: tr(user.locale, "This creation changed since you opened it."), code: "version_conflict", latest: latestRow ? versionOut(cur, latestRow, user.id) : null },
      409,
    );
  };

  api.post("/creations/:creationId/versions", async (c) => {
    const user = userOf(c);
    const b = await body(c);
    const cur = editableCreation(user, c.req.param("creationId"));
    ensureCreationVersions(cur);
    const asked = normalizeVersionFiles(b.files);
    const records = creationAccess(user.id, cur).owner ? null : recordsOf(cur);
    const files = !records ? asked
      : asked.map((f) => recordedFile(records, f) ?? fail(404, tr(user.locale, "That file does not exist.")));
    const r = insertCreationVersion({
      creationId: cur.id,
      baseVersionId: b.baseVersionId === undefined ? null : (b.baseVersionId as string | null),
      summary: str(b.summary, 500),
      files,
      sources: normalizeCreationSources(b.sources),
      author: { kind: "user", id: user.id, name: user.name },
    });
    if ("missing" in r) return fail(404, tr(user.locale, "That creation does not exist."));
    if ("conflict" in r) return conflictVersion(c, user, r.creation);
    recordEvent("creation", r.version.creation_id, r.creation.rev, user, "version", r.version.summary, { versionId: r.version.id }, creationReaders(r.creation));
    return c.json({ version: versionOut(r.creation, r.version, user.id), creation: creationDetail(user, r.creation) }, 201);
  });


  api.get("/creations/:creationId/versions/:versionId", (c) => {
    const user = userOf(c);
    const cur = readableCreation(user, c.req.param("creationId"));
    const ensured = ensureCreationVersions(cur);
    const v = q.get<VersionRow>("SELECT * FROM creation_versions WHERE creation_id = ? AND id = ?", ensured.id, c.req.param("versionId"));
    if (!v) return fail(404, tr(user.locale, "That version does not exist."));
    return c.json({ version: versionOut(ensured, v, user.id) });
  });

  // Private handoff of the selected immutable app source version. No build, command, upload or publishing.
  const packaging=new Set<string>();
  api.get("/creations/:creationId/versions/:versionId/source-package", async (c) => {
    c.header("Cache-Control","private, no-store");
    const user=userOf(c), cur=creationRow(c.req.param("creationId"));
    if(!cur||!creationAccess(user.id,cur).owner)return fail(404,tr(user.locale,"That creation does not exist."));
    const v=getCreationVersionRow(c.req.param("versionId"));
    if(!v||v.creation_id!==cur.id)return fail(404,tr(user.locale,"That version does not exist."));
    if(cur.kind!=="app")return c.json({code:"unsupported_sources"},400);
    if(packaging.has(user.id))return c.json({code:"package_busy"},429);
    packaging.add(user.id);
    try{
      const zip=await makeAppSourcePackage(cur.bot_id,{id:v.id,n:v.n,files:jsonArr<VersionFile>(v.files)});
      const latest=creationRow(cur.id),still=getCreationVersionRow(v.id);
      if(!latest||latest.bot_id!==cur.bot_id||latest.kind!=="app"||!creationAccess(user.id,latest).owner||!still||still.creation_id!==cur.id||still.files!==v.files)return fail(404,tr(user.locale,"That version does not exist."));
      return new Response(new Uint8Array(zip),{headers:{"content-type":"application/zip","content-disposition":`attachment; filename="ollobu-source-v${v.n}.zip"`,"cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"sandbox; default-src 'none'"}});
    }catch(error){if(error instanceof AppDeliveryError)return c.json({code:error.code},error.status);throw error;}
    finally{packaging.delete(user.id);}
  });

  // The Atelier's preview and code tabs: one text file of a version as that version recorded it (web lib/atelierApi.ts).
  api.get("/creations/:creationId/versions/:versionId/text", (c) => {
    const user = userOf(c);
    const cur = readableCreation(user, c.req.param("creationId"));
    const ensured = ensureCreationVersions(cur);
    const v = q.get<VersionRow>("SELECT * FROM creation_versions WHERE creation_id = ? AND id = ?", ensured.id, c.req.param("versionId"));
    if (!v) return fail(404, tr(user.locale, "That version does not exist."));
    const want = String(c.req.query("path") ?? "");
    const listed = jsonArr<VersionFile>(v.files).find((f) => f.path === want);
    const file = listed && !creationAccess(user.id, ensured).owner ? recordedFile(recordsOf(ensured), listed) : listed;
    if (!file) return fail(404, tr(user.locale, "That file does not exist."));
    if (file.kind !== "library") return c.json({ path: file.path, text: null, exact: false, libraryVersion: null });
    try { return c.json(textAtDigest(ensured.bot_id, file.path, file.digest)); } catch { return fail(404, tr(user.locale, "That file does not exist.")); }
  });
  api.post("/creations/:creationId/versions/:versionId/restore", async (c) => {
    const user = userOf(c);
    const b = await body(c);
    const cur = editableCreation(user, c.req.param("creationId"));
    const ensured = ensureCreationVersions(cur);
    const target = getCreationVersionRow(c.req.param("versionId"));
    if (!target || target.creation_id !== ensured.id) return fail(404, tr(user.locale, "That version does not exist."));
    const r = insertCreationVersion({
      creationId: ensured.id,
      baseVersionId: b.baseVersionId === undefined ? null : (b.baseVersionId as string | null),
      summary: target.summary,
      files: jsonArr<VersionFile>(target.files).map(({ available: _drop, ...f }) => f),
      sources: jsonArr<CreationVersion["sources"][number]>(target.sources),
      author: { kind: "user", id: user.id, name: user.name },
    });
    if ("missing" in r) return fail(404, tr(user.locale, "That version does not exist."));
    if ("conflict" in r) return conflictVersion(c, user, r.creation);
    recordEvent("creation", r.version.creation_id, r.creation.rev, user, "version", r.version.summary, { versionId: r.version.id }, creationReaders(r.creation));
    return c.json({ version: versionOut(r.creation, r.version, user.id), creation: creationDetail(user, r.creation) }, 201);
  });

}

/** One creation version by id (the /resolve resolver in knowledgeroutes.ts). */
export function getCreationVersionRow(id: string): VersionRow | null {
  return q.get<VersionRow>("SELECT * FROM creation_versions WHERE id = ?", id) ?? null;
}
