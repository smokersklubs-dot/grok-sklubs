import { requestedSection } from "./brand-scope.js";
import type { Context, Hono } from "hono";
import { brandKit, BrandKitError, clearBrandKit, saveBrandKit } from "./brandkit.js";
import { tr } from "./i18n.js";
import { fail } from "./routeinput.js";
import type { UserRecord } from "./store.js";

type E = { Variables: { user: UserRecord } };

/** « Charte de marque » (brandkit.ts): the account's own kit, read, saved or removed by its owner. */
export function registerBrandKitRoutes(api: Hono<E>) {
  const user = (c: Context<E>) => c.get("user");
  api.get("/brand", (c) => { c.header("Cache-Control", "private, no-store"); return c.json({ brand: brandKit(user(c).id, requestedSection(c)) }); });
  api.put("/brand", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    try { return c.json({ brand: saveBrandKit(user(c).id, body, requestedSection(c, body)) }); } catch (err) {
      if (err instanceof BrandKitError) return fail(400, tr(user(c).locale, err.message));
      throw err;
    }
  });
  api.delete("/brand", (c) => c.json({ removed: clearBrandKit(user(c).id, requestedSection(c)) }));
}
