/**
 * Missions and Créations — the routes (docs/experience/MISSIONS-CREATIONS.md §3–4), behind the session like every /api
 * route. Someone who may not read an object gets 404 (its existence is never confirmed); a member without the right to
 * change it gets 403. A stale `expectedRev` or `baseVersionId` gets 409 with the latest state.
 *
 *  GET    /missions?status=&botId=&open=1&conversation=<bot>:<generation>&limit=   { missions }
 *  POST   /missions                                      { mission }
 *  GET    /missions/:missionId                           { mission }
 *  PATCH  /missions/:missionId                           { mission } | 409 { code: "revision_conflict", mission }
 *  POST   /missions/:missionId/links   { kind, ref, label? }      { mission }
 *  DELETE /missions/:missionId/links/:linkId             { mission }
 *  GET    /missions/:missionId/activity?before=&limit=   { events }
 *  GET    /creations?missionId=&botId=&kind=&status=&q=&limit=   { creations }
 *  POST   /creations                                     { creation }
 *  GET    /creations/:creationId                         { creation }
 *  PATCH  /creations/:creationId                         { creation } | 409
 *  POST   /creations/:creationId/versions { baseVersionId, summary, files, sources }   201 { version, creation } | 409 { code: "version_conflict", latest }
 *  GET    /creations/:creationId/versions/:versionId     { version }
 *  POST   /creations/:creationId/versions/:versionId/restore { baseVersionId }   201 { version, creation } | 409
 *  GET    /creations/:creationId/versions/:versionId/text?path=   { path, text, exact, libraryVersion } — lot C, Atelier (owner)
 *  GET    /resolve?ref=mission:…|creation:…|version:…|decision:…|message:<bot>:<generation>:<seq>
 */
import type { Context, Hono } from "hono";
import { onInternalEvent } from "./internalevents.js";
import { mt } from "./missioni18n.js";
import type { ConversationTarget, ResolvedRef } from "./missiontypes.js";
import { addMissionLink, createMission, getMission, linkDecision, listMissions, missionRow, readable, removeMissionLink, syncBoard, updateMission, accessToMission } from "./missions.js";
import { approvals, type UserRecord } from "./store.js";
import { q } from "./db.js";
import { activityOf, canOpenMessage, messageTarget, WorkError } from "./workcore.js";
import { createCreation, getCreation, getVersion, listCreations, readableCreation, restoreVersion, saveVersion, updateCreation } from "./workcreations.js";
import { botAccess } from "./workspaces.js";
import { FileOpError, textAtDigest } from "./botfileops.js";
import { tr } from "./i18n.js";

type Env = { Variables: { user: UserRecord } };
const body = async (c: Context) => ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, any>;

function guard(c: Context<Env>, fn: () => Response | Promise<Response>) {
  return Promise.resolve().then(fn).catch((e) => {
    if (e instanceof WorkError) return c.json({ error: mt(c.get("user").locale, e.message, e.vars), ...e.extra }, e.status);
    throw e;
  });
}

const missing = (): never => { throw new WorkError(404, "Nothing to open at this address."); };
const placeFor = (userId: string, t: ConversationTarget | null) => (t && canOpenMessage(userId, t) ? t : null);
const conversationPath = (t: ConversationTarget) => `/conversations/${encodeURIComponent(t.botId)}/${t.generation}/${t.seq ?? 0}`;

/** The first mission linked to `kind`/`ref` that `userId` may read. */
function missionOf(userId: string, kind: string, ref: string): string | null {
  for (const l of q.all<{ object_id: string }>("SELECT object_id FROM work_links WHERE object_kind = 'mission' AND kind = ? AND ref = ? ORDER BY id DESC LIMIT 20", kind, ref)) {
    const m = missionRow(l.object_id);
    if (m && accessToMission(userId, m)) return m.id;
  }
  return null;
}

/** What a stable reference opens, for this reader (a 404 when they may not read it). Survives reloads: nothing local. */
export function resolveRef(userId: string, ref: string): ResolvedRef {
  const at = ref.indexOf(":");
  const kind = ref.slice(0, at), id = ref.slice(at + 1);
  if (at < 1 || !id) missing();
  const base = { ref, conversation: null, missionId: null, creationId: null, versionId: null } as const;
  if (kind === "mission") {
    const { row } = readable(userId, id);
    const t = row.origin_bot_id && row.origin_generation != null ? { botId: row.origin_bot_id, generation: row.origin_generation, thread: row.origin_thread ?? 0, seq: row.origin_seq } : null;
    return { ...base, kind, path: `/missions/${row.id}`, conversation: placeFor(userId, t), missionId: row.id };
  }
  if (kind === "creation") {
    const { row } = readableCreation(userId, id);
    return { ...base, kind, path: `/creations/${row.id}`, missionId: row.mission_id, creationId: row.id, versionId: row.current_version_id };
  }
  if (kind === "version") {
    const v = q.get<{ creation_id: string }>("SELECT creation_id FROM creation_versions WHERE id = ?", id) ?? missing();
    const out = getVersion(userId, v.creation_id, id);
    return { ...base, kind, path: `/creations/${v.creation_id}/versions/${id}`, conversation: out.origin, missionId: out.missionId, creationId: v.creation_id, versionId: id };
  }
  if (kind === "decision") {
    const a = approvals.byId(id) ?? missing();
    const t = messageTarget(a.botId, a.generation, a.seq) ?? missing();
    const can = a.userId === userId || !!botAccess(userId, a.botId)?.canView;
    if (!can || !canOpenMessage(userId, t)) missing();
    const status = q.get<{ status: string }>("SELECT status FROM approvals WHERE id = ?", id)!.status;
    return { ...base, kind, path: `/decisions/${id}`, conversation: t, missionId: missionOf(userId, "decision", id), decision: { approvalId: id, status } };
  }
  if (kind === "message") {
    const [botId, gen, seq] = id.split(":");
    const t = messageTarget(botId, Number(gen), Number(seq)) ?? missing();
    if (!canOpenMessage(userId, t)) missing();
    return { ...base, kind, path: conversationPath(t), conversation: t, missionId: missionOf(userId, "message", id) ?? missionOf(userId, "conversation", `${t.botId}:${t.generation}:${t.thread}`) };
  }
  return missing();
}

export function registerMissionRoutes(api: Hono<Env>, onWaiting: (fn: (e: { type: string; approvalId?: string; text?: string }) => void) => void) {
  const uid = (c: Context<Env>) => c.get("user").id;
  // A decision asked in a conversation that works for a mission joins that mission (loop.ts tells "waiting").
  onWaiting((e) => { if (e.type === "waiting" && e.approvalId) { try { linkDecision(e.approvalId, e.text ?? ""); } catch (err) { console.error("[missions]", (err as Error).message); } } });
  // A board task moved: its mission follows at once (the same rule as when missions are read).
  onInternalEvent((e) => { if (e.type === "board.task_done" || e.type === "board.task_blocked") syncBoard(e.userId); });

  api.get("/missions", (c) => guard(c, () => c.json({ missions: listMissions(uid(c), { status: c.req.query("status") || undefined, botId: c.req.query("botId") || undefined, open: c.req.query("open") === "1", conversation: c.req.query("conversation") || undefined, limit: Number(c.req.query("limit") ?? 200) }) })));
  api.post("/missions", (c) => guard(c, async () => c.json({ mission: createMission(uid(c), (await body(c)) as any) })));
  api.get("/missions/:missionId", (c) => guard(c, () => c.json({ mission: getMission(uid(c), c.req.param("missionId")) })));
  api.patch("/missions/:missionId", (c) => guard(c, async () => c.json({ mission: updateMission(uid(c), c.req.param("missionId"), await body(c)) })));
  api.post("/missions/:missionId/links", (c) => guard(c, async () => c.json({ mission: addMissionLink(uid(c), c.req.param("missionId"), await body(c)) })));
  api.delete("/missions/:missionId/links/:linkId", (c) => guard(c, () => c.json({ mission: removeMissionLink(uid(c), c.req.param("missionId"), Number(c.req.param("linkId"))) })));
  api.get("/missions/:missionId/activity", (c) => guard(c, () => {
    const { row } = readable(uid(c), c.req.param("missionId"));
    return c.json({ events: activityOf("mission", row.id, uid(c), Number(c.req.query("limit") ?? 50), Number(c.req.query("before") ?? 0) || undefined) });
  }));

  api.get("/creations", (c) => guard(c, () => c.json({ creations: listCreations(uid(c), { missionId: c.req.query("missionId") || undefined, botId: c.req.query("botId") || undefined, kind: c.req.query("kind") || undefined, status: c.req.query("status") || undefined, q: c.req.query("q") || undefined, limit: Number(c.req.query("limit") ?? 200) }) })));
  api.post("/creations", (c) => guard(c, async () => c.json({ creation: createCreation(uid(c), (await body(c)) as any) })));
  api.get("/creations/:creationId", (c) => guard(c, () => c.json({ creation: getCreation(uid(c), c.req.param("creationId")) })));
  api.patch("/creations/:creationId", (c) => guard(c, async () => c.json({ creation: updateCreation(uid(c), c.req.param("creationId"), await body(c)) })));
  api.post("/creations/:creationId/versions", (c) => guard(c, async () => c.json(saveVersion(uid(c), c.req.param("creationId"), await body(c)), 201)));
  api.get("/creations/:creationId/versions/:versionId", (c) => guard(c, () => c.json({ version: getVersion(uid(c), c.req.param("creationId"), c.req.param("versionId")) })));
  // Lot C (Atelier): a text file of a version as that version recorded it — owner only, like the library it reads.
  api.get("/creations/:creationId/versions/:versionId/text", (c) => guard(c, () => {
    const { row, access } = readableCreation(uid(c), c.req.param("creationId"));
    if (!access.owner) throw new WorkError(404, "That version does not exist.");
    const v = getVersion(uid(c), row.id, c.req.param("versionId"));
    const f = v.files.find((x) => x.kind === "library" && x.path === c.req.query("path"));
    if (!f) throw new WorkError(404, "That file is not in this version.");
    try { return c.json(textAtDigest(row.bot_id, f.path, f.digest)); }
    catch (e) { if (e instanceof FileOpError) return c.json({ error: tr(c.get("user").locale, e.message) }, e.status); throw e; }
  }));
  api.post("/creations/:creationId/versions/:versionId/restore", (c) => guard(c, async () => c.json(restoreVersion(uid(c), c.req.param("creationId"), c.req.param("versionId"), (await body(c)).baseVersionId), 201)));

  api.get("/resolve", (c) => guard(c, () => c.json(resolveRef(uid(c), String(c.req.query("ref") ?? "").trim().slice(0, 300)))));
}

