import type { Context, Hono } from "hono";
import { createDesign, designThumb, duplicateDesign, getBrand, getDesign, GraphicDocError, listDesigns, listVersions, readVersion, removeDesign, restoreVersion, saveBrand, saveDesign, setDesignBots } from "./graphicdocs.js";
import { fail } from "./routeinput.js";
import { registerPortraitMattingRoutes, registerObjectCutoutRoutes } from "./portrait-matting-routes.js";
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
  registerPortraitMattingRoutes(api, getDesign);
  registerObjectCutoutRoutes(api, getDesign);
  api.get("/designs", (c) => c.json({ designs: listDesigns(uid(c), c.req.query("kind") === "template" ? "template" : "design") }));
  // Brand kit (before /designs/:id so "brand" is never read as a design id).
  api.get("/designs/brand", (c) => c.json({ brand: getBrand(uid(c)) }));
  api.put("/designs/brand", async (c) => { const b = await body(c); return guard(() => ({ brand: saveBrand(uid(c), b) }), c); });
  api.post("/designs", async (c) => { const b = await body(c); return guard(() => ({ design: createDesign(uid(c), b) }), c); });
  api.get("/designs/:id", (c) => guard(() => ({ design: getDesign(uid(c), c.req.param("id")) }), c));
  api.put("/designs/:id", async (c) => { const b = await body(c); return guard(() => ({ design: saveDesign(uid(c), c.req.param("id"), b) }), c); });
  api.put("/designs/:id/bots", async (c) => { const b = await body(c); return guard(() => ({ design: setDesignBots(uid(c), c.req.param("id"), b.bots) }), c); });
  api.get("/designs/:id/thumb", (c) => {
    const t = designThumb(uid(c), c.req.param("id"));
    return t ? new Response(new Uint8Array(t.bytes), { headers: { "content-type": t.type, "cache-control": "private, max-age=60", "x-content-type-options": "nosniff" } }) : fail(404, "Design not found");
  });
  /** Copy a design as a new design (title optional), or keep it as a template of the account (kind "template"). */
  api.post("/designs/:id/copy", async (c) => { const b = await body(c); return guard(() => ({ design: duplicateDesign(uid(c), c.req.param("id"), { title: b.title, kind: b.kind === "template" ? "template" : "design" }) }), c); });
  api.get("/designs/:id/versions", (c) => guard(() => ({ versions: listVersions(uid(c), c.req.param("id")) }), c));
  api.get("/designs/:id/versions/:v", (c) => guard(() => ({ doc: readVersion(uid(c), c.req.param("id"), Number(c.req.param("v"))) }), c));
  api.post("/designs/:id/restore", async (c) => { const b = await body(c); return guard(() => ({ design: restoreVersion(uid(c), c.req.param("id"), b) }), c); });
  api.delete("/designs/:id", (c) => (removeDesign(uid(c), c.req.param("id")) ? c.json({ ok: true }) : fail(404, "Design not found")));
}
