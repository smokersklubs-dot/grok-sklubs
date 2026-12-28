/**
 * « Bureau partagé » routes (partnerdesk.ts, docs/COMMENT-SKLUBOT-FONCTIONNE.md). Every route needs a membership of the
 * workspace: anyone else gets the same 404 as for a workspace that does not exist.
 *   GET    /workspaces/:wid/share-rules            → { rules, unlisted, neverWords } (every member)
 *   PUT    /workspaces/:wid/share-rules { subject, rule }  → the rule (owner and admins; rule: auto | ask | never)
 *   DELETE /workspaces/:wid/share-rules/:subject   → { ok } (back to « ask »)
 *   GET    /workspaces/:wid/desk                   → { items } what the caller sent and what was shared with them
 *   POST   /workspaces/:wid/desk { to?, subject, text } → the result (a person's own click is their approval)
 *   GET    /partner/inbox                          → { items } shared with the caller, across their workspaces
 */
import type { Hono } from "hono";
import { body } from "./routeinput.js";
import type { UserRecord } from "./store.js";
import { desk, inbox, send, shareRules } from "./partnerdesk.js";

export function registerPartnerRoutes<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  api.get("/workspaces/:wid/share-rules", (c) => c.json(shareRules.list(c.get("user").id, c.req.param("wid"))));
  api.put("/workspaces/:wid/share-rules", async (c) => { const b = await body(c); return c.json({ rule: shareRules.set(c.get("user").id, c.req.param("wid"), b.subject, b.rule) }); });
  api.delete("/workspaces/:wid/share-rules/:subject", (c) => { shareRules.clear(c.get("user").id, c.req.param("wid"), decodeURIComponent(c.req.param("subject"))); return c.json({ ok: true }); });
  api.get("/workspaces/:wid/desk", (c) => c.json({ items: desk(c.get("user").id, c.req.param("wid")) }));
  api.post("/workspaces/:wid/desk", async (c) => {
    const b = await body(c);
    return c.json({ result: send({ workspaceId: c.req.param("wid"), fromUser: c.get("user").id, toUser: typeof b.to === "string" && b.to ? b.to : null, subject: b.subject, text: b.text, approved: true }) });
  });
  api.get("/partner/inbox", (c) => c.json({ items: inbox(c.get("user").id, false) }));
}
