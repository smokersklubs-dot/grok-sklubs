import { q } from "./db.js";
import { ConvError } from "./convs.js";
import { resolveInWorkspace } from "./computer.js";
import { audit, bots, clip, newId, now, users, type BotRecord, type UserRecord } from "./store.js";
import { maskSecrets } from "./shared.js";

/**
 * Annotations ancrées (« Rune annotations » — idée seulement, notre code) : une note de quelqu'un qui peut parler
 * au bot, accrochée à une cible précise de son univers — un fichier de son espace, une page servie, une capture —
 * avec un ancrage libre (ligne, zone, sélecteur…). Le bot les relit par l'outil annotations (tools-annotations.ts) ;
 * l'UI les gère dans les paramètres du bot. Les annotations vivent par bot (supprimées avec lui), jamais partagées
 * entre comptes : lecture/écriture passent par l'accès agent du bot, suppression/résolution par l'auteur ou le
 * propriétaire. Le texte est masqué des secrets à l'enregistrement, comme l'export d'équipe.
 */
q.run(`CREATE TABLE IF NOT EXISTS bot_annotations (
  id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
  target_kind TEXT NOT NULL, target_ref TEXT NOT NULL, anchor TEXT NOT NULL DEFAULT '', body TEXT NOT NULL,
  created_at INTEGER NOT NULL, resolved_at INTEGER
)`);
q.run(`CREATE INDEX IF NOT EXISTS bot_annotations_bot ON bot_annotations (bot_id, created_at)`);

export const ANNOTATION_KINDS = ["file", "page", "screenshot"] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];
export interface Annotation { id: string; targetKind: AnnotationKind; targetRef: string; anchor: string; body: string; authorId: string; createdAt: number; resolvedAt: number | null }
interface Row { id: string; bot_id: string; user_id: string; target_kind: string; target_ref: string; anchor: string; body: string; created_at: number; resolved_at: number | null }
const view = (r: Row): Annotation => ({ id: r.id, targetKind: r.target_kind as AnnotationKind, targetRef: r.target_ref, anchor: r.anchor, body: r.body, authorId: r.user_id, createdAt: r.created_at, resolvedAt: r.resolved_at });
const oneLine = (v: unknown, max: number) => clip(String(typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim(), max);

export interface AnnotationInput { targetKind?: unknown; targetRef?: unknown; anchor?: unknown; body?: unknown }

/** Validates one annotation against the bot's own world: a file inside its workspace, or a page it serves. */
export function checkTarget(bot: BotRecord, kindRaw: unknown, refRaw: unknown): { kind: AnnotationKind; ref: string } {
  const kind = String(kindRaw ?? "") as AnnotationKind;
  if (!(ANNOTATION_KINDS as readonly string[]).includes(kind)) throw new ConvError(400, "Choose what to annotate: a file, a page or a screenshot.");
  const ref = String(typeof refRaw === "string" ? refRaw : "").trim();
  if (!ref || ref.length > 512) throw new ConvError(400, "Give the file, page or screenshot to annotate.");
  if (kind === "page") {
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(ref)) throw new ConvError(400, "That page link does not look valid.");
    if (!q.get("SELECT 1 FROM pages WHERE token = ? AND bot_id = ?", ref, bot.id)) throw new ConvError(404, "That page does not exist for this bot.");
    return { kind, ref };
  }
  try { resolveInWorkspace(bot.id, ref); } catch { throw new ConvError(400, "That file is outside this bot's files."); }
  return { kind, ref };
}

export function addAnnotation(user: UserRecord, bot: BotRecord, input: AnnotationInput): Annotation {
  const { kind, ref } = checkTarget(bot, input.targetKind, input.targetRef);
  const body = oneLine(input.body, 2000).replace(/\s+/g, " ").trim();
  if (!body) throw new ConvError(400, "Write the annotation first.");
  const masked = maskSecrets(body, "[secret removed]").text;
  const row: Row = { id: newId("ann"), bot_id: bot.id, user_id: user.id, target_kind: kind, target_ref: ref, anchor: oneLine(input.anchor, 500), body: masked, created_at: now(), resolved_at: null };
  q.run("INSERT INTO bot_annotations (id, bot_id, user_id, target_kind, target_ref, anchor, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    row.id, row.bot_id, row.user_id, row.target_kind, row.target_ref, row.anchor, row.body, row.created_at);
  return view(row);
}

export function listAnnotations(bot: BotRecord, filter: { kind?: string; ref?: string; openOnly?: boolean } = {}): Annotation[] {
  const clauses = ["bot_id = ?"];
  const args: string[] = [bot.id];
  if (filter.kind) { clauses.push("target_kind = ?"); args.push(filter.kind); }
  if (filter.ref) { clauses.push("target_ref = ?"); args.push(filter.ref); }
  if (filter.openOnly) clauses.push("resolved_at IS NULL");
  return q.all<Row>(`SELECT * FROM bot_annotations WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT 200`, ...args).map(view);
}

const owned = (user: UserRecord, bot: BotRecord, id: string): Row => {
  const r = q.get<Row>("SELECT * FROM bot_annotations WHERE id = ? AND bot_id = ?", id, bot.id);
  if (!r || (r.user_id !== user.id && bot.userId !== user.id)) throw new ConvError(404, "That annotation does not exist.");
  return r;
};

export function resolveAnnotation(user: UserRecord, bot: BotRecord, id: string, resolved: boolean): Annotation {
  const r = owned(user, bot, id);
  q.run("UPDATE bot_annotations SET resolved_at = ? WHERE id = ?", resolved ? now() : null, r.id);
  return view({ ...r, resolved_at: resolved ? now() : null });
}

export function deleteAnnotation(user: UserRecord, bot: BotRecord, id: string): boolean {
  const r = owned(user, bot, id);
  const out = q.run("DELETE FROM bot_annotations WHERE id = ?", r.id).changes > 0;
  if (out) audit(bot.userId, "system", `${bot.name}: an annotation removed`, bot.id);
  return out;
}

/** What the bot reads through its annotations tool: confirmed annotations only, secrets already masked at write time. */
export function annotationsText(bot: BotRecord, filter: { kind?: string; ref?: string } = {}): string {
  const list = listAnnotations(bot, { ...filter, openOnly: false }).slice(0, 50);
  if (!list.length) return "No annotation on this bot yet.";
  return list.map((a) => `- [${a.targetKind}: ${a.targetRef}${a.anchor ? ` @ ${a.anchor}` : ""}${a.resolvedAt ? " (resolved)" : ""}] ${a.body}`).join("\n");
}

export const _annotationsUserName = (userId: string) => users.byId(userId)?.name ?? "";
export const _annotationsBot = (botId: string) => bots.byId(botId);
