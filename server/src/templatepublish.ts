/**
 * Spec 09, V1-073: publishing a team template with a link (docs/MODELES-EQUIPE.md, « Publier avec un lien »).
 *   POST   /api/templates/published      { text, scope: "team"|"public", workspaceId? } → { item, masked }
 *   GET    /api/templates/published                                                  → PublishedList (the caller's own)
 *   DELETE /api/templates/published/:id                                              → { ok } (bots already made stay)
 * Scopes:
 *  - "team": the members of ONE of the author's workspaces (any role but viewer may publish there) see it in their gallery
 *    and may open its link. Like sharing a bot with a team, it follows the hosted plan's « bots partagés » switch.
 *  - "public": any signed-in account of this server that has the link may preview and install it. It is never listed in
 *    anyone else's gallery nor on the public landing. The server's owner may turn this scope off (TEMPLATE_PUBLIC_LINKS=off).
 * The link's id is an unguessable token (randomBytes). Without access the answer is the same 404 as for an id that does
 * not exist (never a 403 that would confirm it exists). The text is masked for secrets again and must read as a team
 * (≥ 1 bot); a publication can never be « En avant » (that mark is for built-in and server templates only).
 */
import { randomBytes } from "node:crypto";
import type { Hono } from "hono";
import { config } from "./config.js";
import { q } from "./db.js";
import { planAllows, requirePlanFeature } from "./hosted.js";
import { tr } from "./i18n.js";
import { body, fail } from "./routeinput.js";
import { maskSecrets, type TemplateSummary } from "./shared.js";
import { audit, now, users, type UserRecord } from "./store.js";
import { parseTeamFile, setTemplateLookup, templateSummary } from "./teamfile.js";
import { roleOf } from "./workspaces.js";
import { PUBLISHED_ID, type PublishedList, type PublishedTemplate, type PublishScope } from "./clientshared/templatepublish.js";

export const PUBLISHED_MAX = 20;
interface Row { id: string; user_id: string; scope: PublishScope; workspace_id: string | null; title: string; text: string; created_at: number }

const publicLinksOn = () => !/^(0|off|false|no|non)$/i.test((process.env.TEMPLATE_PUBLIC_LINKS ?? "").trim());
const rowById = (id: string) => (PUBLISHED_ID.test(id) ? q.get<Row>("SELECT * FROM published_templates WHERE id = ?", id) ?? null : null);
/** Whether this account may open the publication: its author, anyone for a public link, a member of its workspace. */
export const canOpen = (userId: string, r: Row) => r.user_id === userId || r.scope === "public" || (!!r.workspace_id && roleOf(r.workspace_id, userId) !== null);

/** The « En avant » mark is taken out of a publication's header (only built-in and server templates are featured). */
export function withoutFeatured(text: string): string {
  const m = /^(﻿?---[ \t]*\n)([\s\S]*?\n)((?:---|\.\.\.)[ \t]*(?:\n|$))/.exec(text);
  if (!m) return text;
  const head = m[2].split("\n").filter((l) => !/^\s*(featured|en[\s_-]?avant|mise[\s_-]?en[\s_-]?avant)\s*:/i.test(l)).join("\n");
  return m[1] + head + m[3] + text.slice(m[0].length);
}

const wsName = (id: string | null) => (id ? q.get<{ name: string }>("SELECT name FROM workspaces WHERE id = ?", id)?.name ?? null : null);
function view(r: Row): PublishedTemplate {
  const path = `/?template=${r.id}`;
  let bots = 0;
  try { bots = parseTeamFile(r.text, { locale: "fr" }).bots.length; } catch { /* stored files always parse */ }
  return { id: r.id, scope: r.scope, workspaceId: r.workspace_id, workspace: wsName(r.workspace_id), title: r.title, bots, createdAt: r.created_at, path, url: process.env.PUBLIC_URL ? `${config.publicUrl}${path}` : null };
}

/** The caller's own publications, newest first. */
export function publishedBy(userId: string): PublishedList {
  const items = q.all<Row>("SELECT * FROM published_templates WHERE user_id = ? ORDER BY created_at DESC", userId).map(view);
  return { items, max: PUBLISHED_MAX, publicLinks: publicLinksOn(), teamPlan: planAllows(userId, "sharedAgents") };
}

/** The gallery's share of publications: the team ones of the caller's workspaces, by someone else (public links are never listed). */
export function teamTemplatesFor(userId: string): TemplateSummary[] {
  const rows = q.all<Row>(`SELECT p.* FROM published_templates p JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = ?
    WHERE p.scope = 'team' AND p.user_id != ? ORDER BY p.created_at DESC LIMIT 100`, userId, userId);
  const out: TemplateSummary[] = [];
  for (const r of rows) {
    try {
      const p = parseTeamFile(r.text, { locale: "fr" });
      out.push(templateSummary(r.id, p, { featured: false, author: p.meta.author || users.byId(r.user_id)?.name || "", published: { scope: "team", workspace: wsName(r.workspace_id) } }));
    } catch { /* stored files always parse */ }
  }
  return out;
}

export function publishTemplate(user: UserRecord, input: { text?: unknown; scope?: unknown; workspaceId?: unknown }): { item: PublishedTemplate; masked: number } {
  const scope = input.scope === "team" || input.scope === "public" ? input.scope : fail(400, "Choose who can open it: your team or anyone with the link.");
  if (typeof input.text !== "string" || !input.text.trim()) fail(400, "This file is empty.");
  let workspaceId: string | null = null;
  if (scope === "team") {
    const wid = typeof input.workspaceId === "string" ? input.workspaceId : "";
    const role = wid ? roleOf(wid, user.id) : null;
    if (!role) fail(404, "That workspace does not exist.");
    if (role === "viewer") fail(403, "Your role in this workspace does not allow that.");
    requirePlanFeature(user.id, "sharedAgents");
    workspaceId = wid;
  } else if (!publicLinksOn()) fail(403, "The owner of this server has turned off public template links.");
  const n = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM published_templates WHERE user_id = ?", user.id)!.n;
  if (n >= PUBLISHED_MAX) fail(409, "You already publish 20 templates: stop publishing one first.");
  const clean = maskSecrets(input.text as string, tr(user.locale, "[secret removed]"));
  const text = withoutFeatured(clean.text);
  // Throws (translated) when it is too large, not a team file, or has no bot.
  const parsed = parseTeamFile(text, { locale: user.locale });
  const id = `pub-${randomBytes(18).toString("base64url")}`;
  const title = parsed.meta.title || tr(user.locale, "My team");
  q.run("INSERT INTO published_templates (id, user_id, scope, workspace_id, title, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", id, user.id, scope, workspaceId, title.slice(0, 80), text, now());
  audit(user.id, "account", `Team template published (${scope === "team" ? `team ${wsName(workspaceId) ?? workspaceId}` : "anyone with the link"}): “${title}”${clean.secrets.length ? ` (${clean.secrets.length} secret(s) masked)` : ""}`);
  return { item: view(rowById(id)!), masked: clean.secrets.length };
}

export function unpublishTemplate(userId: string, id: string): void {
  const r = rowById(id);
  if (!r || r.user_id !== userId) fail(404, "That template does not exist.");
  q.run("DELETE FROM published_templates WHERE id = ?", r!.id);
  audit(userId, "account", `Team template no longer published: “${r!.title}”`);
}

// The preview (teamfile.ts previewTeamFile) opens a publication by its id when the caller may open it.
setTemplateLookup((userId, id) => {
  const r = rowById(id);
  return r && canOpen(userId, r) ? r.text : null;
});

export function registerTemplatePublishRoutes<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  api.get("/templates/published", (c) => c.json(publishedBy(c.get("user").id)));
  api.post("/templates/published", async (c) => {
    if (Number(c.req.header("content-length") ?? 0) > 1_000_000) fail(413, "This file is too large (200 KB at most).");
    const b = await body(c);
    return c.json(publishTemplate(c.get("user"), { text: b.text, scope: b.scope, workspaceId: b.workspaceId }));
  });
  api.delete("/templates/published/:id", (c) => {
    unpublishTemplate(c.get("user").id, c.req.param("id"));
    return c.json({ ok: true });
  });
}
