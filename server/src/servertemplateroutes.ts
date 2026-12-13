/**
 * Team templates the owner shares with every account of the server (docs/MODELES-EQUIPE.md, « Modèles du serveur »):
 *   POST   /api/templates/server        { text, featured? } → { id, masked }   the owner publishes a team file (secrets masked again; featured: « En avant »)
 *   DELETE /api/templates/server/:id              → { ok }           the owner stops sharing it (bots already made stay)
 * Every account sees them in the gallery (GET /api/templates, `fromServer: true`); the public landing does not.
 */
import type { Hono } from "hono";
import { isOperator } from "./hosted.js";
import { body, fail } from "./routeinput.js";
import { audit } from "./store.js";
import { removeServerTemplate, shareServerTemplate } from "./teamfile.js";

export function registerServerTemplateRoutes<E extends { Variables: { user: { id: string } } }>(api: Hono<E>) {
  const guard = (id: string) => { if (!isOperator(id)) fail(403, "Only the owner of this server can share a template with every account."); };
  api.post("/templates/server", async (c) => {
    const user = c.get("user");
    guard(user.id);
    const b = await body(c), text = b.text;
    if (typeof text !== "string" || !text.trim()) fail(400, "This file is empty.");
    const r = shareServerTemplate(text as string, { featured: b.featured === true });
    audit(user.id, "account", `Team template shared with every account of the server: ${r.id}${r.masked ? ` (${r.masked} secret(s) masked)` : ""}`);
    return c.json(r);
  });
  api.delete("/templates/server/:id", (c) => {
    const user = c.get("user");
    guard(user.id);
    removeServerTemplate(c.req.param("id"));
    audit(user.id, "account", `Team template no longer shared: ${c.req.param("id")}`);
    return c.json({ ok: true });
  });
}
