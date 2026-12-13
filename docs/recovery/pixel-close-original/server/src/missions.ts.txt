/**
 * Missions (docs/experience/MISSIONS-CREATIONS.md): the work a conversation starts — a title and a goal, a responsible bot
 * and helpers, constraints (ceiling, deadline, approvals policy), decisions (the approvals asked for it, read live), the
 * executions and results linked to it, its activity and its revision. Tables: migration 034.
 *
 * Board tasks (workboard.ts) are missions too: each card gets its mission `mis_bt_<task>` (made by migration 034, and
 * here for cards made later) whose state follows the card until someone changes it on the mission.
 */
import { q } from "./db.js";
import { MISSION_STATUSES, OPEN_MISSION_STATUSES, type ConversationTarget, type LinkKind, type MissionConstraints, type MissionDecision, type MissionDetail, type MissionStatus, type MissionSummary, type WorkAccess } from "./missiontypes.js";
import { approvals, bots, newId, now, rows, type BotRecord } from "./store.js";
import { accessOf, activityOf, bad, canOpenMessage, line, links, messageTarget, missing, recordChange, recordCreated, WorkError, type Actor } from "./workcore.js";
import { botAccess, sharedBotsFor } from "./workspaces.js";
import { creationSummariesOf } from "./workcreations.js";

export interface MissionRow {
  id: string; user_id: string; created_by: string; title: string; goal: string; status: string; status_source: string;
  progress: number | null; progress_note: string; bot_id: string | null; helpers: string; budget_usd: number | null; deadline: number | null;
  approvals: string; origin_kind: string; origin_bot_id: string | null; origin_generation: number | null; origin_thread: number | null;
  origin_seq: number | null; origin_ref: string; rev: number; created_at: number; updated_at: number; ended_at: number | null;
}

export const isMissionStatus = (s: unknown): s is MissionStatus => typeof s === "string" && (MISSION_STATUSES as readonly string[]).includes(s);
export const isOpen = (s: string) => (OPEN_MISSION_STATUSES as readonly string[]).includes(s);
const ENDED: readonly string[] = ["stopped", "done", "failed", "cancelled"];
export const MAX_MISSIONS = 2000;
export const TITLE_MAX = 160;
export const GOAL_MAX = 4000;
export const MAX_HELPERS = 10;

export const missionRow = (id: string) => q.get<MissionRow>("SELECT * FROM missions WHERE id = ?", id) ?? null;
const helpersOf = (r: MissionRow): string[] => { try { const v = JSON.parse(r.helpers); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };
export const accessToMission = (userId: string, r: MissionRow): WorkAccess | null => accessOf(userId, { ownerId: r.user_id, botId: r.bot_id, createdBy: r.created_by });

/** The mission if `userId` may read it (and change it when `edit`), else a 404 / 403. */
export function readable(userId: string, id: string, edit = false): { row: MissionRow; access: WorkAccess } {
  const row = missionRow(id) ?? missing("mission");
  const access = accessToMission(userId, row) ?? missing("mission");
  if (edit && !access.canEdit) throw new WorkError(403, "Your role in this workspace does not allow that.");
  return { row, access };
}

// ── Board tasks → missions ──────────────────────────────────────────────────────────────────────────────────────────
const BOARD_STATE = `CASE t.state WHEN 'waiting' THEN 'waiting' WHEN 'running' THEN 'running' WHEN 'review' THEN 'decision' WHEN 'delivering' THEN 'running'
  WHEN 'blocked' THEN 'blocked' WHEN 'done' THEN 'done' ELSE 'uncertain' END`;
let boardTable: boolean | null = null;
const hasBoard = () => (boardTable ??= !!q.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'board_tasks'"));

/**
 * Brings the account's board into its missions: a card without a mission gets one (as migration 034 did), and a mission
 * that follows its card (status_source 'board') takes the card's state when it moved (a change: revision, activity, event).
 */
export function syncBoard(userId: string) {
  if (!hasBoard()) return;
  const made = q.all<{ id: string }>(`INSERT OR IGNORE INTO missions (id, user_id, created_by, title, goal, status, status_source, progress, bot_id, origin_kind, origin_ref, rev, created_at, updated_at, ended_at)
    SELECT 'mis_bt_' || t.id, t.user_id, t.user_id, t.title, t.description, ${BOARD_STATE}, 'board', CASE t.state WHEN 'done' THEN 100 ELSE NULL END, t.bot_id, 'board', t.id, 1, t.created_at, t.updated_at, t.ended_at
    FROM board_tasks t WHERE t.user_id = ? AND NOT EXISTS (SELECT 1 FROM missions m WHERE m.id = 'mis_bt_' || t.id) RETURNING id`, userId);
  for (const m of made) {
    const r = missionRow(m.id)!;
    links.add(userId, "mission", m.id, "execution", `board:${r.origin_ref}`, r.title);
    recordCreated("mission", m.id, { kind: "system", id: "" }, "Mission made from the board task “{title}”.", { title: r.title });
  }
  const moved = q.all<{ id: string; next: string; ended: number | null }>(`SELECT m.id, ${BOARD_STATE} AS next, t.ended_at AS ended FROM missions m JOIN board_tasks t ON t.id = m.origin_ref
    WHERE m.user_id = ? AND m.origin_kind = 'board' AND m.status_source = 'board' AND m.status <> ${BOARD_STATE}`, userId);
  for (const m of moved) {
    q.run("UPDATE missions SET status = ?, ended_at = ?, progress = CASE WHEN ? = 'done' THEN 100 ELSE progress END WHERE id = ?", m.next, m.ended, m.next, m.id);
    recordChange("mission", m.id, { kind: "system", id: "" }, "status", "status", "The board task is now: {status}.", { status: m.next });
  }
}

// ── Views ────────────────────────────────────────────────────────────────────────────────────────────────────────────
function decisionsOf(r: MissionRow): MissionDecision[] {
  const out: MissionDecision[] = [];
  for (const l of links.of("mission", r.id, "decision")) {
    const a = approvals.byId(l.ref);
    if (!a || !l.target) continue;
    const row = q.get<{ status: string; created_at: number; resolved_at: number | null }>("SELECT status, created_at, resolved_at FROM approvals WHERE id = ?", a.id)!;
    out.push({ approvalId: a.id, tool: a.tool, status: row.status, title: l.label, askedAt: row.created_at, resolvedAt: row.resolved_at, target: l.target });
  }
  return out;
}
const pendingCount = (id: string) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM work_links l JOIN approvals a ON a.id = l.ref WHERE l.object_kind = 'mission' AND l.object_id = ? AND l.kind = 'decision' AND a.status = 'pending'", id)!.n;

function originOf(r: MissionRow): MissionSummary["origin"] {
  const target: ConversationTarget | null = r.origin_bot_id && r.origin_generation != null ? { botId: r.origin_bot_id, generation: r.origin_generation, thread: r.origin_thread ?? 0, seq: r.origin_seq } : null;
  const kind = (["conversation", "routine", "board", "manual"] as const).find((k) => k === r.origin_kind) ?? "manual";
  return { kind, target, ref: r.origin_ref };
}

export function summaryOf(r: MissionRow): MissionSummary {
  const status = (isMissionStatus(r.status) ? r.status : "uncertain") as MissionStatus;
  const pending = pendingCount(r.id);
  return {
    id: r.id, title: r.title, goal: r.goal, status, state: pending && isOpen(status) ? "decision" : status,
    statusSource: r.status_source === "board" ? "board" : "own", progress: r.progress, progressNote: r.progress_note,
    ownerId: r.user_id, createdBy: r.created_by, botId: r.bot_id, helperIds: helpersOf(r),
    constraints: { budgetUsd: r.budget_usd, deadline: r.deadline, approvals: r.approvals === "ask_first" ? "ask_first" : "default" },
    origin: originOf(r), pendingDecisions: pending,
    creationCount: q.get<{ n: number }>("SELECT COUNT(*) AS n FROM creations WHERE mission_id = ?", r.id)!.n,
    rev: r.rev, createdAt: r.created_at, updatedAt: r.updated_at, endedAt: r.ended_at,
  };
}

export function detailOf(userId: string, r: MissionRow, access: WorkAccess): MissionDetail {
  const all = links.of("mission", r.id);
  // A member sees only the conversation places they may open (the link is listed, its place is not).
  const visible = access.owner ? all : all.map((l) => (l.target && !canOpenMessage(userId, l.target) ? { ...l, target: null } : l));
  const decisions = decisionsOf(r).filter((d) => access.owner || canOpenMessage(userId, d.target));
  return { ...summaryOf(r), links: visible, decisions, creations: creationSummariesOf(userId, r.id), activity: activityOf("mission", r.id, userId), access };
}

// ── Reading ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `conversation`: "<bot>:<generation>" — the missions linked to that conversation (its origin, a message, a decision, the chat). */
export interface MissionFilter { status?: string; botId?: string; open?: boolean; limit?: number; conversation?: string }

/** The ids of the missions linked to one conversation of a bot (any thread): the mission chip of the conversation. */
function missionsOfConversation(spec: string): Set<string> {
  const at = spec.lastIndexOf(":");
  const botId = spec.slice(0, at), generation = Number(spec.slice(at + 1));
  if (at < 1 || !Number.isInteger(generation)) return new Set();
  const linked = q.all<{ id: string }>("SELECT DISTINCT object_id AS id FROM work_links WHERE object_kind = 'mission' AND kind IN ('conversation', 'message', 'decision') AND bot_id = ? AND generation = ?", botId, generation);
  const origin = q.all<{ id: string }>("SELECT id FROM missions WHERE origin_bot_id = ? AND origin_generation = ?", botId, generation);
  return new Set([...linked, ...origin].map((r) => r.id));
}

export function listMissions(userId: string, f: MissionFilter = {}): MissionSummary[] {
  syncBoard(userId);
  const limit = Math.max(1, Math.min(500, Math.floor(f.limit ?? 200) || 200));
  const own = q.all<MissionRow>("SELECT * FROM missions WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?", userId, limit);
  const shared = sharedBotsFor(userId).filter((a) => a.canView).flatMap((a) => q.all<MissionRow>("SELECT * FROM missions WHERE bot_id = ? AND user_id = ? ORDER BY updated_at DESC LIMIT ?", a.bot.id, a.bot.userId, limit))
    .filter((r) => !!accessToMission(userId, r));
  const place = f.conversation ? missionsOfConversation(f.conversation) : null;
  return [...own, ...shared]
    .filter((r) => (!place || place.has(r.id)) && (!f.status || r.status === f.status) && (!f.botId || r.bot_id === f.botId || helpersOf(r).includes(f.botId)) && (!f.open || isOpen(r.status)))
    .sort((a, b) => b.updated_at - a.updated_at).slice(0, limit).map(summaryOf);
}

export function getMission(userId: string, id: string): MissionDetail {
  const pre = missionRow(id);
  if (pre?.origin_kind === "board") syncBoard(pre.user_id);
  const { row, access } = readable(userId, id);
  return detailOf(userId, row, access);
}

// ── Writing ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A bot that may carry missions for this account: the owner's own agent bot, or (for a member) a shared one they may talk to. */
function workingBot(userId: string, botId: unknown): BotRecord {
  const a = typeof botId === "string" && botId ? botAccess(userId, botId) : null;
  if (!a || (!a.owner && !a.canTalk) || a.bot.kind === "room") bad("Choose one of your bots for this mission.");
  return a!.bot;
}

function helpersFrom(ownerId: string, raw: unknown, responsible: string | null): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) bad("The helpers must be a list of bots.");
  const ids = [...new Set((raw as unknown[]).map(String))].filter((id) => id !== responsible);
  if (ids.length > MAX_HELPERS) bad("At most {n} helpers per mission.", { n: MAX_HELPERS });
  for (const id of ids) if (bots.byId(id)?.userId !== ownerId) bad("A helper is not one of the account's bots.");
  return ids;
}

/** Deadline: milliseconds, or an ISO date-time with its time zone; ceiling: dollars > 0; approvals: default | ask_first. */
export function constraintsFrom(raw: unknown, cur: MissionConstraints = { budgetUsd: null, deadline: null, approvals: "default" }): MissionConstraints {
  if (raw === undefined) return cur;
  if (!raw || typeof raw !== "object") bad("The constraints must be an object.");
  const c = raw as Record<string, unknown>;
  const out = { ...cur };
  if ("budgetUsd" in c) {
    const v = c.budgetUsd;
    if (v === null || v === "") out.budgetUsd = null;
    else if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 100_000) bad("Give a mission ceiling between $0.01 and $100,000.");
    else out.budgetUsd = Math.round(v * 100) / 100;
  }
  if ("deadline" in c) {
    const v = c.deadline;
    if (v === null || v === "") out.deadline = null;
    else if (typeof v === "number" && Number.isInteger(v) && v > 100_000_000_000) out.deadline = v;
    else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v.trim()) && Number.isFinite(Date.parse(v))) out.deadline = Date.parse(v);
    else bad("Give the deadline as a date and time with its time zone (for example 2026-12-20T18:00+01:00).");
  }
  if ("approvals" in c) {
    if (c.approvals !== "default" && c.approvals !== "ask_first") bad("Unknown approvals policy.");
    out.approvals = c.approvals as MissionConstraints["approvals"];
  }
  return out;
}

export interface NewMission {
  title: unknown; goal?: unknown; botId: unknown; helpers?: unknown; status?: unknown; constraints?: unknown;
  /** The message it comes from (« Créer une mission depuis ce message »): its bot and seq, optionally its conversation. */
  origin?: { botId?: unknown; seq?: unknown; generation?: unknown } | null;
}
export interface MissionContext { origin?: { kind: "conversation" | "routine" | "manual"; target?: ConversationTarget | null; ref?: string } }

/** Creates a mission for `actor` (a person, or a bot of the account). The account is the responsible bot's owner. */
export function createMission(actorUserId: string, input: NewMission, actor: Actor = { kind: "user", id: actorUserId }, ctx: MissionContext = {}): MissionDetail {
  const bot = workingBot(actorUserId, input.botId);
  const ownerId = bot.userId;
  const title = line(input.title, TITLE_MAX);
  if (!title) bad("Give the mission a title.");
  const status = input.status === undefined ? "draft" : input.status;
  if (!isMissionStatus(status)) bad("Unknown mission state.");
  const constraints = constraintsFrom(input.constraints);
  if (q.get<{ n: number }>("SELECT COUNT(*) AS n FROM missions WHERE user_id = ?", ownerId)!.n >= MAX_MISSIONS) throw new WorkError(409, "At most {n} missions per account: delete finished ones first.", { n: MAX_MISSIONS });
  let origin = ctx.origin ?? { kind: "manual" as const, target: null };
  if (input.origin && typeof input.origin === "object" && input.origin.botId) {
    const ob = bots.byId(String(input.origin.botId));
    const gen = input.origin.generation === undefined ? ob?.generation : Number(input.origin.generation);
    const target = ob && ob.userId === ownerId && gen != null ? messageTarget(ob.id, gen, Number(input.origin.seq)) : null;
    if (!target || !canOpenMessage(actorUserId, target)) bad("That message does not exist.");
    origin = { kind: "conversation", target };
  }
  const id = newId("mis");
  const t = now();
  const helpers = helpersFrom(ownerId, input.helpers, bot.id);
  const tg = origin.target ?? null;
  q.run(`INSERT INTO missions (id, user_id, created_by, title, goal, status, bot_id, helpers, budget_usd, deadline, approvals, origin_kind, origin_bot_id, origin_generation, origin_thread, origin_seq, origin_ref, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, ownerId, actor.kind === "user" ? actorUserId : ownerId, title, String(input.goal ?? "").trim().slice(0, GOAL_MAX), status as string, bot.id, JSON.stringify(helpers),
    constraints.budgetUsd, constraints.deadline, constraints.approvals, origin.kind, tg?.botId ?? null, tg?.generation ?? null, tg?.thread ?? null, tg?.seq ?? null, origin.ref ?? "", t, t);
  if (tg) {
    links.add(ownerId, "mission", id, "conversation", `${tg.botId}:${tg.generation}:${tg.thread}`, "", { ...tg, seq: null });
    if (tg.seq) links.add(ownerId, "mission", id, "message", `${tg.botId}:${tg.generation}:${tg.seq}`, "", tg);
  }
  if (origin.kind === "routine" && origin.ref) links.add(ownerId, "mission", id, "routine", origin.ref);
  recordCreated("mission", id, actor, "Mission created: “{title}”.", { title });
  return getMission(actorUserId, id);
}

export interface MissionPatch { title?: unknown; goal?: unknown; status?: unknown; progress?: unknown; progressNote?: unknown; botId?: unknown; helpers?: unknown; constraints?: unknown; expectedRev?: unknown }

/** Changes a mission. `expectedRev` given and stale → 409 with the mission as it is now (nothing is written). */
export function updateMission(userId: string, id: string, p: MissionPatch, actor: Actor = { kind: "user", id: userId }): MissionDetail {
  const { row, access } = readable(userId, id, true);
  if (p.expectedRev !== undefined && p.expectedRev !== null && Number(p.expectedRev) !== row.rev) {
    throw new WorkError(409, "This mission changed in the meantime: nothing was saved. Here is its latest state.", {}, { code: "revision_conflict", mission: detailOf(userId, row, access) });
  }
  const set: Record<string, string | number | null> = {};
  const changed: string[] = [];
  if (p.title !== undefined) { const v = line(p.title, TITLE_MAX); if (!v) bad("Give the mission a title."); if (v !== row.title) { set.title = v; changed.push("title"); } }
  if (p.goal !== undefined) { const v = String(p.goal ?? "").trim().slice(0, GOAL_MAX); if (v !== row.goal) { set.goal = v; changed.push("goal"); } }
  if (p.botId !== undefined && p.botId !== row.bot_id) {
    if (!access.owner) throw new WorkError(403, "Only the owner can change who is responsible.");
    const b = bots.byId(String(p.botId ?? ""));
    if (!b || b.userId !== row.user_id || b.kind === "room") bad("Choose one of your bots for this mission.");
    set.bot_id = b!.id; changed.push("bot");
  }
  if (p.helpers !== undefined) { set.helpers = JSON.stringify(helpersFrom(row.user_id, p.helpers, (set.bot_id as string) ?? row.bot_id)); changed.push("helpers"); }
  if (p.constraints !== undefined) {
    const c = constraintsFrom(p.constraints, summaryOf(row).constraints);
    set.budget_usd = c.budgetUsd; set.deadline = c.deadline; set.approvals = c.approvals; changed.push("constraints");
  }
  if (p.progressNote !== undefined) set.progress_note = line(p.progressNote, 300);
  let progressChanged = false;
  if (p.progress !== undefined) {
    const v = p.progress === null ? null : Number(p.progress);
    if (v !== null && (!Number.isFinite(v) || v < 0 || v > 100)) bad("The progress goes from 0 to 100.");
    set.progress = v === null ? null : Math.round(v);
    progressChanged = set.progress !== row.progress || (set.progress_note !== undefined && set.progress_note !== row.progress_note);
  } else if (set.progress_note !== undefined && set.progress_note !== row.progress_note) progressChanged = true;
  let statusChanged = false;
  if (p.status !== undefined && p.status !== row.status) {
    if (!isMissionStatus(p.status)) bad("Unknown mission state.");
    set.status = p.status as string; set.status_source = "own"; statusChanged = true;
    set.ended_at = ENDED.includes(p.status as string) ? now() : null;
    if (p.status === "done" && p.progress === undefined) set.progress = 100;
  }
  const cols = Object.keys(set);
  if (cols.length) q.run(`UPDATE missions SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...cols.map((c) => set[c]), id);
  if (statusChanged) recordChange("mission", id, actor, "status", "status", "State changed to {status}.", { status: set.status as string });
  if (progressChanged) recordChange("mission", id, actor, "progress", "progress", "Progress: {progress} — {note}", { progress: set.progress ?? row.progress ?? "?", note: (set.progress_note as string | undefined) ?? row.progress_note });
  if (changed.length) recordChange("mission", id, actor, "updated", "updated", "Changed: {fields}.", { fields: changed.join(", ") });
  return getMission(userId, id);
}

/** Link kinds a person or a bot may add by hand (decisions and executions come from what really happened, or are checked). */
const LINKABLE: readonly LinkKind[] = ["message", "decision", "execution", "creation", "page", "file", "source"];

/** Adds a link to a mission after checking that what it points to belongs to the mission's account. */
export function addMissionLink(userId: string, id: string, body: { kind?: unknown; ref?: unknown; label?: unknown }, actor: Actor = { kind: "user", id: userId }): MissionDetail {
  const { row } = readable(userId, id, true);
  const kind = String(body.kind ?? "") as LinkKind;
  if (!LINKABLE.includes(kind)) bad("Unknown kind of link.");
  const ref = String(body.ref ?? "").trim();
  if (!ref || ref.length > 600) bad("Say what to link.");
  const target = checkRef(row.user_id, userId, kind, ref);
  const label = line(body.label ?? "", 200);
  if (links.add(row.user_id, "mission", id, kind, ref, label, target)) {
    if (kind === "creation") q.run("UPDATE creations SET mission_id = COALESCE(mission_id, ?) WHERE id = ?", id, ref);
    recordChange("mission", id, actor, kind === "decision" ? "decision" : "linked", "linked", "Linked: {kind} {label}", { kind, label: label || ref, ref });
  }
  return getMission(userId, id);
}

/** What a reference points to, checked for the account (and readable by the person adding it); its conversation place if any. */
function checkRef(ownerId: string, userId: string, kind: LinkKind, ref: string): ConversationTarget | null {
  const own = (botId: string | null | undefined) => !!botId && bots.byId(botId)?.userId === ownerId;
  if (kind === "message") {
    const [botId, gen, seq] = ref.split(":");
    const t = own(botId) ? messageTarget(botId, Number(gen), Number(seq)) : null;
    if (!t || !canOpenMessage(userId, t)) bad("That message does not exist.");
    return t;
  }
  if (kind === "decision") {
    const a = approvals.byId(ref);
    const t = a && own(a.botId) ? messageTarget(a.botId, a.generation, a.seq) : null;
    if (!t || !canOpenMessage(userId, t)) bad("That decision does not exist.");
    return t;
  }
  if (kind === "execution") {
    const [what, xid] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
    const ok = what === "board" ? !!q.get("SELECT 1 FROM sqlite_master WHERE name = 'board_tasks'") && !!q.get("SELECT 1 FROM board_tasks WHERE id = ? AND user_id = ?", xid, ownerId)
      : what === "goal" ? !!q.get("SELECT 1 FROM bot_goals WHERE id = ? AND user_id = ?", xid, ownerId)
      : what === "bgtask" ? own(q.get<{ bot_id: string }>("SELECT bot_id FROM bg_tasks WHERE id = ?", xid)?.bot_id)
      : what === "chantier" ? !!q.get("SELECT 1 FROM sqlite_master WHERE name = 'chantiers'") && !!q.get("SELECT 1 FROM chantiers WHERE id = ? AND user_id = ?", xid, ownerId) : false;
    if (!ok) bad("That execution does not exist.");
    return null;
  }
  if (kind === "creation") { if (!own(q.get<{ bot_id: string }>("SELECT bot_id FROM creations WHERE id = ?", ref)?.bot_id)) bad("That creation does not exist."); return null; }
  if (kind === "page") { if (!own(q.get<{ bot_id: string }>("SELECT bot_id FROM pages WHERE token = ?", ref)?.bot_id)) bad("That page does not exist."); return null; }
  if (kind === "file") { if (/(^|\/)\.\.(\/|$)/.test(ref) || ref.startsWith("/")) bad("Give a path inside the bot's library."); return null; }
  if (kind === "source") { if (!/^https?:\/\/[^\s]+$/i.test(ref)) bad("A source is a web address (http or https)."); return null; }
  return null;
}

export function removeMissionLink(userId: string, id: string, linkId: number, actor: Actor = { kind: "user", id: userId }): MissionDetail {
  readable(userId, id, true);
  const l = links.byId("mission", id, linkId);
  if (!l) throw new WorkError(404, "That link does not exist.");
  if (l.kind === "conversation" || l.kind === "routine") bad("The origin of a mission stays linked.");
  links.remove("mission", id, linkId);
  recordChange("mission", id, actor, "linked", "unlinked", "Unlinked: {kind} {label}", { kind: l.kind, label: l.label || l.ref });
  return getMission(userId, id);
}

// ── The conversation a turn runs in → its mission ──────────────────────────────────────────────────────────────────
/**
 * The open mission a bot's turn works for: the one linked to this conversation (bot, generation, thread) and updated
 * last, else the mission of the board task whose goal the turn runs. Null when there is none.
 */
export function currentMission(botId: string, generation: number, thread: number, goalId?: string): MissionRow | null {
  const open = OPEN_MISSION_STATUSES.map(() => "?").join(", ");
  const r = q.get<MissionRow>(`SELECT m.* FROM work_links l JOIN missions m ON m.id = l.object_id WHERE l.object_kind = 'mission' AND l.kind = 'conversation' AND l.bot_id = ? AND l.generation = ? AND l.thread = ?
    AND m.status IN (${open}) ORDER BY m.updated_at DESC LIMIT 1`, botId, generation, thread, ...OPEN_MISSION_STATUSES);
  if (r) return r;
  if (goalId && hasBoard()) {
    const t = q.get<{ id: string }>("SELECT id FROM board_tasks WHERE goal_id = ?", goalId);
    if (t) return missionRow(`mis_bt_${t.id}`);
  }
  if (goalId) return q.get<MissionRow>(`SELECT m.* FROM work_links l JOIN missions m ON m.id = l.object_id WHERE l.object_kind = 'mission' AND l.kind = 'execution' AND l.ref = ? AND m.status IN (${open}) LIMIT 1`, `goal:${goalId}`, ...OPEN_MISSION_STATUSES) ?? null;
  return null;
}

/** An approval was asked in a conversation that works for a mission: it becomes a decision of that mission (its exact card). */
export function linkDecision(approvalId: string, title: string, goalId?: string) {
  const a = approvals.byId(approvalId);
  const card = a ? rows.get(a.botId, a.generation, a.seq) : null;
  if (!a || !card) return;
  const thread = card.thread ?? 0;
  const goal = goalId ?? q.get<{ id: string }>("SELECT id FROM bot_goals WHERE bot_id = ? AND generation = ? AND thread = ? AND status IN ('proposed', 'active', 'paused') ORDER BY updated_at DESC LIMIT 1", a.botId, a.generation, thread)?.id;
  const m = currentMission(a.botId, a.generation, thread, goal);
  if (!m) return;
  if (links.add(m.user_id, "mission", m.id, "decision", a.id, line(title, 200), { botId: a.botId, generation: a.generation, thread: card.thread ?? 0, seq: a.seq })) {
    recordChange("mission", m.id, { kind: "bot", id: a.botId }, "decision", "decision", "Decision asked: {title}", { title: line(title, 200), approvalId: a.id });
  }
}

/** An approval was answered: each mission it belongs to gets a line and a live event (its state is read live). */
export function decisionResolved(approvalId: string) {
  const a = approvals.byId(approvalId);
  if (!a) return;
  for (const l of q.all<{ object_id: string }>("SELECT object_id FROM work_links WHERE object_kind = 'mission' AND kind = 'decision' AND ref = ?", approvalId)) {
    recordChange("mission", l.object_id, { kind: "system", id: "" }, "decision", "decision_resolved", "Decision answered: {status}.", { status: a.status, approvalId });
  }
}
