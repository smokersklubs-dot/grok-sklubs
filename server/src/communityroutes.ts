import type { Context, Hono } from "hono";
import { community, CommunityError } from "./community.js";
import { localize } from "./lang/index.js";
import { HttpError } from "./routeinput.js";
import type { Locale } from "./shared.js";
import type { UserRecord } from "./store.js";

/**
 * « Communauté » (community.ts): registered after the session check, so only signed-in accounts of this server reach it.
 *   GET    /community?kind=&q=          the shared items (and the account's own, and hidden ones for the operator)
 *   GET    /community/:id               everything that would be installed, with the security check
 *   POST   /community                   { kind: "skill"|"app", skillId | token, title, summary?, authorLabel?, consent: true }
 *   POST   /community/:id/install       { botId } a private copy in one of the account's bots
 *   POST   /community/:id/report        { reason? }
 *   POST   /community/:id/moderate      { action: "hide"|"restore"|"delete" } server operator only
 *   DELETE /community/:id               the author, or the operator
 */
export const COMMUNITY_FR: Record<string, string> = {
  "This item is not in the community.": "Cet élément n'est pas dans la communauté.",
  "Confirm that you want to share this with every account of this server.": "Confirme que tu veux partager ceci avec tous les comptes de ce serveur.",
  "Give it a title.": "Donne-lui un titre.",
  "Too many publications. Try again in a while.": "Trop de publications. Réessaie dans un moment.",
  "That skill does not exist.": "Cette compétence n'existe pas.",
  "Activate this skill before sharing it.": "Active cette compétence avant de la partager.",
  "That app does not exist.": "Cette application n'existe pas.",
  "Choose a skill or an app to share.": "Choisis une compétence ou une application à partager.",
  "This is too large to share (2 MB at most).": "C'est trop gros pour être partagé (2 Mo au plus).",
  "The security check found a danger: this cannot be shared.": "Le contrôle de sécurité a trouvé un danger : ceci ne peut pas être partagé.",
  "This contains a key, a password or a secret: remove it before sharing.": "Ceci contient une clé, un mot de passe ou un secret : retire-le avant de partager.",
  "You already share 20 items. Remove one first.": "Tu partages déjà 20 éléments. Retires-en un d'abord.",
  "That bot does not exist.": "Ce bot n'existe pas.",
  "Too many installations. Try again in a while.": "Trop d'installations. Réessaie dans un moment.",
  "This bot already has a skill with that name.": "Ce bot a déjà une compétence de ce nom.",
  "You cannot report your own item.": "Tu ne peux pas signaler ton propre élément.",
  "Too many reports. Try again in a while.": "Trop de signalements. Réessaie dans un moment.",
  "Unknown action.": "Action inconnue.",
};
const say = (loc: Locale | undefined, en: string) => localize(loc, en, COMMUNITY_FR);

export function registerCommunityRoutes(api: Hono<any>) {
  const handle = (fn: (c: Context, user: UserRecord, b: Record<string, unknown>) => Response | Promise<Response>) => async (c: Context) => {
    const user = c.get("user") as UserRecord;
    c.header("Cache-Control", "private, no-store");
    try {
      let b: Record<string, unknown> = {};
      if (c.req.method !== "GET" && c.req.method !== "DELETE") {
        const parsed = await c.req.json().catch(() => ({}));
        b = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
      }
      return await fn(c, user, b);
    } catch (err) {
      if (err instanceof CommunityError) return c.json({ error: say(user.locale, err.message) }, err.status);
      if (err instanceof HttpError) return c.json({ error: say(user.locale, err.message) }, err.status);
      throw err;
    }
  };
  const id = (c: Context) => c.req.param("id") ?? "";
  api.get("/community", handle((c, user) => c.json(community.list(user, c.req.query("kind"), c.req.query("q")))));
  api.get("/community/:id", handle((c, user) => c.json(community.detail(user, id(c)))));
  api.post("/community", handle((c, user, b) => c.json({ item: community.publish(user, b) })));
  api.post("/community/:id/install", handle((c, user, b) => c.json(community.install(user, id(c), String(b.botId ?? "")))));
  api.post("/community/:id/report", handle((c, user, b) => c.json(community.report(user, id(c), b.reason))));
  api.post("/community/:id/moderate", handle((c, user, b) => { community.moderate(user, id(c), b.action); return c.json({ ok: true }); }));
  api.delete("/community/:id", handle((c, user) => { community.remove(user, id(c)); return c.json({ ok: true }); }));
}
