import type { Context, Hono } from "hono";
import { createDesign, getDesign, GraphicDocError, listDesigns, removeDesign, saveDesign, setDesignBots } from "./graphicdocs.js";
import { fail } from "./routeinput.js";
import type { UserRecord } from "./store.js";

type E = { Variables: { user: UserRecord } };

/** « Design Studio SKLUBS » (graphicdocs.ts): the account's own designs. Only the owner's session reaches them. */
export function registerGraphicDocRoutes(api: Hono<E>) {
  const uid = (c: Context<E>) => c.get("user").id;
  const body = async (c: Context<E>) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const guard = <T>(run: () => T, c: Context<E>) => {
    try { return c.json(run() as object); } catch (err) {
      if (err instanceof GraphicDocError) return fail(err.status, err.message);
      throw err;
    }
  };
  api.get("/designs", (c) => c.json({ designs: listDesigns(uid(c)) }));
  api.post("/designs", async (c) => { const b = await body(c); return guard(() => ({ design: createDesign(uid(c), b) }), c); });
  api.get("/designs/:id", (c) => guard(() => ({ design: getDesign(uid(c), c.req.param("id")) }), c));
  api.put("/designs/:id", async (c) => { const b = await body(c); return guard(() => ({ design: saveDesign(uid(c), c.req.param("id"), b) }), c); });
  api.put("/designs/:id/bots", async (c) => { const b = await body(c); return guard(() => ({ design: setDesignBots(uid(c), c.req.param("id"), b.bots) }), c); });
  api.delete("/designs/:id", (c) => (removeDesign(uid(c), c.req.param("id")) ? c.json({ ok: true }) : fail(404, "Design not found")));
}
