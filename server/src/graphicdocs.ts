import { randomUUID } from "node:crypto";
import { q } from "./db.js";
import { bots, now } from "./store.js";
import { apply, assertDoc, MAX_JSON, type Cmd, type GraphicDoc, type Layer } from "./clientshared/graphicdoc.js";

/**
 * « Design Studio SKLUBS »: the account's own graphic designs (schema sklubs.graphic.v1, clientshared/graphicdoc.ts).
 * One row per design, always read and written through the owner's user id — a design of someone else is "not found",
 * never "forbidden", so nothing is revealed. Every save is validated again here (never trust the browser), and carries
 * the version it was based on: a stale save is refused (optimistic concurrency) instead of silently overwriting.
 */
export class GraphicDocError extends Error { constructor(message: string, readonly status: 400 | 404 | 409 | 413 = 400) { super(message); } }
export interface GraphicDocInfo { id: string; title: string; version: number; width: number; height: number; layers: number; updatedAt: number; /** Companions the owner allowed on this design (and only these may touch it). */ bots: string[]; /** "owner", or "bot:<id>" for the last change. */ updatedBy: string }
export interface GraphicDocFull extends GraphicDocInfo { doc: GraphicDoc }
export const MAX_DESIGNS_PER_USER = 200;

q.run("CREATE TABLE IF NOT EXISTS graphic_docs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, doc TEXT NOT NULL, version INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
// Additive migrations: which companions may work on a design (per project), and who changed it last.
const cols = q.all<{ name: string }>("PRAGMA table_info(graphic_docs)").map((c) => c.name);
if (!cols.includes("bots")) q.run("ALTER TABLE graphic_docs ADD COLUMN bots TEXT NOT NULL DEFAULT '[]'");
if (!cols.includes("updated_by")) q.run("ALTER TABLE graphic_docs ADD COLUMN updated_by TEXT NOT NULL DEFAULT 'owner'");
q.run("CREATE INDEX IF NOT EXISTS graphic_docs_user ON graphic_docs (user_id, updated_at DESC)");

type Row = { id: string; title: string; doc: string; version: number; updated_at: number; bots: string; updated_by: string };
const COLS = "id, title, doc, version, updated_at, bots, updated_by";
const botList = (r: Row): string[] => { try { const v = JSON.parse(r.bots); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const title = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Sans titre";
const info = (r: Row, d: GraphicDoc): GraphicDocInfo => ({ id: r.id, title: r.title, version: r.version, width: d.width, height: d.height, layers: d.layers.length, updatedAt: r.updated_at, bots: botList(r), updatedBy: r.updated_by });
function parse(json: string): GraphicDoc {
  if (typeof json !== "string" || json.length > MAX_JSON) throw new GraphicDocError("Document too large", 413);
  let d: GraphicDoc;
  try { d = JSON.parse(json) as GraphicDoc; assertDoc(d); } catch (e) { throw new GraphicDocError(e instanceof GraphicDocError ? e.message : `Invalid document: ${(e as Error).message}`); }
  return d;
}
/** Accepts the document as an object (from the request body) and checks it as strictly as a file import. */
const checked = (input: unknown): { doc: GraphicDoc; json: string } => {
  const json = JSON.stringify(input ?? null);
  if (json.length > MAX_JSON) throw new GraphicDocError("Document too large", 413);
  return { doc: parse(json), json };
};

export function listDesigns(userId: string): GraphicDocInfo[] {
  return q.all<Row>(`SELECT ${COLS} FROM graphic_docs WHERE user_id = ? ORDER BY updated_at DESC`, userId).map((r) => info(r, JSON.parse(r.doc) as GraphicDoc));
}
export function getDesign(userId: string, id: string): GraphicDocFull {
  const r = q.get<Row>(`SELECT ${COLS} FROM graphic_docs WHERE id = ? AND user_id = ?`, id, userId);
  if (!r) throw new GraphicDocError("Design not found", 404);
  const doc = JSON.parse(r.doc) as GraphicDoc; return { ...info(r, doc), doc };
}
export function createDesign(userId: string, input: { title?: unknown; doc?: unknown }): GraphicDocFull {
  const n = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM graphic_docs WHERE user_id = ?", userId)?.n ?? 0;
  if (n >= MAX_DESIGNS_PER_USER) throw new GraphicDocError(`Limit of ${MAX_DESIGNS_PER_USER} designs reached`, 409);
  const { doc, json } = checked(input.doc);
  const id = randomUUID(), at = now();
  q.run("INSERT INTO graphic_docs (id, user_id, title, doc, version, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)", id, userId, title(input.title), json, at, at);
  return getDesign(userId, id);
}
/** `baseVersion` is the version the client last saw; any other value means someone saved in between (409). */
export function saveDesign(userId: string, id: string, input: { title?: unknown; doc?: unknown; baseVersion?: unknown }): GraphicDocFull {
  const cur = getDesign(userId, id);
  if (!Number.isInteger(input.baseVersion)) throw new GraphicDocError("baseVersion is required");
  if (input.baseVersion !== cur.version) throw new GraphicDocError(`Version conflict: the design is at version ${cur.version}`, 409);
  const { json } = checked(input.doc);
  const res = q.run("UPDATE graphic_docs SET doc = ?, title = ?, version = version + 1, updated_at = ?, updated_by = 'owner' WHERE id = ? AND user_id = ? AND version = ?", json, input.title === undefined ? cur.title : title(input.title), now(), id, userId, cur.version);
  if (!res.changes) throw new GraphicDocError("Version conflict", 409);
  return getDesign(userId, id);
}
export const removeDesign = (userId: string, id: string) => q.run("DELETE FROM graphic_docs WHERE id = ? AND user_id = ?", id, userId).changes > 0;

/** The owner decides, design by design, which of THEIR OWN companions may work on it. Unknown or foreign ids are refused. */
export function setDesignBots(userId: string, id: string, botIds: unknown): GraphicDocFull {
  getDesign(userId, id);
  if (!Array.isArray(botIds) || botIds.length > 20 || botIds.some((b) => typeof b !== "string")) throw new GraphicDocError("bots must be a list of at most 20 companion ids");
  const ids = [...new Set(botIds as string[])];
  for (const b of ids) if (!bots.owned(userId, b)) throw new GraphicDocError("Unknown companion", 404);
  q.run("UPDATE graphic_docs SET bots = ? WHERE id = ? AND user_id = ?", JSON.stringify(ids), id, userId);
  return getDesign(userId, id);
}

// ---- What a companion may do: only on designs of its own owner that the owner allowed it on. ----
export const MAX_BOT_COMMANDS = 30, MAX_BOT_DESIGNS = 50;
/** Not shared with this companion looks exactly like not existing (no information about the owner's other designs). */
function sharedWith(userId: string, botId: string, id: string): GraphicDocFull {
  const d = getDesign(userId, id);
  if (!bots.owned(userId, botId) || !d.bots.includes(botId)) throw new GraphicDocError("Design not found", 404);
  return d;
}
export const botListDesigns = (userId: string, botId: string): GraphicDocInfo[] => (bots.owned(userId, botId) ? listDesigns(userId).filter((d) => d.bots.includes(botId)) : []);
export const botReadDesign = (userId: string, botId: string, id: string) => sharedWith(userId, botId, id);
export function botCreateDesign(userId: string, botId: string, input: { title?: unknown; width?: unknown; height?: unknown; background?: unknown }): GraphicDocFull {
  if (!bots.owned(userId, botId)) throw new GraphicDocError("Design not found", 404);
  if (listDesigns(userId).filter((d) => d.updatedBy === `bot:${botId}`).length >= MAX_BOT_DESIGNS) throw new GraphicDocError(`Limit of ${MAX_BOT_DESIGNS} designs made by one companion reached`, 409);
  const w = input.width ?? 1080, h = input.height ?? 1080;
  const doc: GraphicDoc = { schema: "sklubs.graphic.v1", revision: 0, width: w as number, height: h as number, background: (input.background ?? "var(--bot-blanc-perle)") as string, layers: [] };
  const made = createDesign(userId, { title: input.title, doc });
  q.run("UPDATE graphic_docs SET bots = ?, updated_by = ? WHERE id = ? AND user_id = ?", JSON.stringify([botId]), `bot:${botId}`, made.id, userId);
  return getDesign(userId, made.id);
}
const BOT_LAYERS = new Set(["text", "rect", "ellipse"]);
/**
 * Applies a batch of commands atomically (all or nothing) to a design shared with this companion, against the version it
 * read. Images are not accepted from companions here; whatever they add is marked as made by a companion.
 */
export function botEditDesign(userId: string, botId: string, id: string, expectedVersion: unknown, commands: unknown): GraphicDocFull {
  const cur = sharedWith(userId, botId, id);
  if (!Number.isInteger(expectedVersion)) throw new GraphicDocError("expectedVersion is required");
  if (expectedVersion !== cur.version) throw new GraphicDocError(`Version conflict: the design is at version ${cur.version}; read it again`, 409);
  if (!Array.isArray(commands) || commands.length < 1 || commands.length > MAX_BOT_COMMANDS) throw new GraphicDocError(`Send 1 to ${MAX_BOT_COMMANDS} commands`);
  let doc = cur.doc;
  for (const raw of commands as Cmd[]) {
    if (!raw || typeof raw !== "object") throw new GraphicDocError("Invalid command");
    let cmd = raw;
    if (cmd.op === "add") {
      const l = cmd.layer as Layer;
      if (!l || !BOT_LAYERS.has(l.type)) throw new GraphicDocError("Companions may add text, rect and ellipse layers");
      cmd = { op: "add", layer: { ...l, id: l.id ?? "b" + randomUUID().replace(/-/g, "").slice(0, 12), visible: l.visible ?? true, locked: l.locked ?? false, rotation: l.rotation ?? 0, opacity: l.opacity ?? 1, provenance: { source: "bot", note: botId } } };
    } else if (cmd.op === "update") {
      const patch = { ...(cmd.patch as Record<string, unknown>) }; delete patch.src; delete patch.provenance; delete patch.id; delete patch.type; // no image swap, no forged provenance, no identity change
      cmd = { op: "update", id: cmd.id, patch };
    } else if (!["remove", "move", "page"].includes(cmd.op)) throw new GraphicDocError("Unknown command");
    try { doc = apply(doc, cmd); } catch (e) { throw new GraphicDocError((e as Error).message); }
  }
  const { json } = checked(doc);
  const res = q.run("UPDATE graphic_docs SET doc = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ? AND user_id = ? AND version = ?", json, now(), `bot:${botId}`, id, userId, cur.version);
  if (!res.changes) throw new GraphicDocError("Version conflict", 409);
  return getDesign(userId, id);
}
