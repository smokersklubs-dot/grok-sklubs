import type { Context, Hono } from "hono";
import { ConvError } from "./convs.js";
import { addAnnotation, deleteAnnotation, listAnnotations, resolveAnnotation } from "./annotations.js";
import { body as json, fail } from "./routeinput.js";
import { tr } from "./i18n.js";
import type { BotRecord, UserRecord } from "./store.js";

type E = { Variables: { user: UserRecord } };
const guard = <T>(c: Context<E>, run: () => T): T => {
  try { return run(); } catch (err) { if (err instanceof ConvError) return fail(err.status, tr(c.get("user").locale, err.message)); throw err; }
};

/** Annotations ancrées (annotations.ts): who may talk to the bot may pin a note on its files/pages; author or owner resolves/removes. */
export function registerAnnotationRoutes(api: Hono<E>, ownBot: (c: Context<E>) => BotRecord, ownAgent: (c: Context<E>) => BotRecord) {
  api.post("/bots/:id/annotations", async (c) => {
    const user = c.get("user"), bot = ownAgent(c), b = await json(c);
    const created = guard(c, () => addAnnotation(user, bot, b));
    return c.json({ annotation: created, annotations: listAnnotations(bot) });
  });
  api.get("/bots/:id/annotations", (c) => c.json({
    annotations: listAnnotations(ownAgent(c), {
      kind: c.req.query("kind") || undefined, ref: c.req.query("ref") || undefined, openOnly: c.req.query("open") === "1",
    }),
  }));
  api.patch("/bots/:id/annotations/:aid", async (c) => {
    const user = c.get("user"), bot = ownAgent(c), b = await json(c);
    return c.json({ annotation: guard(c, () => resolveAnnotation(user, bot, c.req.param("aid"), b.resolved === true)) });
  });
  api.delete("/bots/:id/annotations/:aid", (c) => {
    const user = c.get("user"), bot = ownAgent(c);
    return c.json({ removed: guard(c, () => deleteAnnotation(user, bot, c.req.param("aid"))) });
  });
}
