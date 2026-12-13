import { randomUUID } from "node:crypto";
import { q } from "./db.js";
import { now } from "./store.js";
import { assertDoc, MAX_JSON, type GraphicDoc } from "./clientshared/graphicdoc.js";

/**
 * « Design Studio SKLUBS »: the account's own graphic designs (schema sklubs.graphic.v1, clientshared/graphicdoc.ts).
 * One row per design, always read and written through the owner's user id — a design of someone else is "not found",
 * never "forbidden", so nothing is revealed. Every save is validated again here (never trust the browser), and carries
 * the version it was based on: a stale save is refused (optimistic concurrency) instead of silently overwriting.
 */
export class GraphicDocError extends Error { constructor(message: string, readonly status: 400 | 404 | 409 | 413 = 400) { super(message); } }
export interface GraphicDocInfo { id: string; title: string; version: number; width: number; height: number; layers: number; updatedAt: number }
export interface GraphicDocFull extends GraphicDocInfo { doc: GraphicDoc }
export const MAX_DESIGNS_PER_USER = 200;

q.run("CREATE TABLE IF NOT EXISTS graphic_docs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, doc TEXT NOT NULL, version INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
q.run("CREATE INDEX IF NOT EXISTS graphic_docs_user ON graphic_docs (user_id, updated_at DESC)");

type Row = { id: string; title: string; doc: string; version: number; updated_at: number };
const title = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Sans titre";
const info = (r: Row, d: GraphicDoc): GraphicDocInfo => ({ id: r.id, title: r.title, version: r.version, width: d.width, height: d.height, layers: d.layers.length, updatedAt: r.updated_at });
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
  return q.all<Row>("SELECT id, title, doc, version, updated_at FROM graphic_docs WHERE user_id = ? ORDER BY updated_at DESC", userId).map((r) => info(r, JSON.parse(r.doc) as GraphicDoc));
}
export function getDesign(userId: string, id: string): GraphicDocFull {
  const r = q.get<Row>("SELECT id, title, doc, version, updated_at FROM graphic_docs WHERE id = ? AND user_id = ?", id, userId);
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
  const res = q.run("UPDATE graphic_docs SET doc = ?, title = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ? AND version = ?", json, input.title === undefined ? cur.title : title(input.title), now(), id, userId, cur.version);
  if (!res.changes) throw new GraphicDocError("Version conflict", 409);
  return getDesign(userId, id);
}
export const removeDesign = (userId: string, id: string) => q.run("DELETE FROM graphic_docs WHERE id = ? AND user_id = ?", id, userId).changes > 0;
