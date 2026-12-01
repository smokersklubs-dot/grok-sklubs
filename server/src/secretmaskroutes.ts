import type { Context, Hono } from "hono";
import { body, fail } from "./routeinput.js";
import { MASK_KINDS, type MaskKind } from "./secretmask.js";
import { maskEvents, maskRules, maskSettings, maskText, tryMask } from "./secretmaskstore.js";
import { audit, bots, type UserRecord } from "./store.js";

/**
 * « Masquage des secrets » (Settings; magpie audit item 5). Every route reads and writes the caller's own account only.
 *   GET    /secret-masking                    { settings, rules, events, week, bots: {id: name} }
 *   PUT    /secret-masking                    { emails?, blockKinds? } → the same
 *   POST   /secret-masking/try                { text } → { masked, found: [{ kind, hash, placeholder, blocked, hint }] } (nothing stored)
 *   POST   /secret-masking/rules              { hash, action: "allow" | "block", kind, hint } → the same as GET
 *   DELETE /secret-masking/rules/:maskRuleId  → the same as GET (404 when it is not the caller's)
 */
export function registerSecretMaskRoutes(api: Hono<any>) {
  const me = (c: Context) => c.get("user") as UserRecord;
  const state = (userId: string) => ({
    settings: maskSettings.get(userId), rules: maskRules.list(userId), events: maskEvents.list(userId), week: maskEvents.week(userId),
    bots: Object.fromEntries(bots.list(userId, true).map((b) => [b.id, b.name])),
  });
  const kindOf = (v: unknown): MaskKind | null => (MASK_KINDS.includes(v as MaskKind) ? (v as MaskKind) : null);

  api.get("/secret-masking", (c) => c.json(state(me(c).id)));
  api.put("/secret-masking", async (c) => {
    const user = me(c);
    const b = await body(c);
    const blockKinds = Array.isArray(b.blockKinds) ? b.blockKinds.map(kindOf).filter((k: MaskKind | null): k is MaskKind => !!k) : undefined;
    maskSettings.set(user.id, { emails: typeof b.emails === "boolean" ? b.emails : undefined, blockKinds });
    audit(user.id, "account", `Secret masking changed (e-mails: ${maskSettings.get(user.id).emails ? "masked" : "sent"}; blocked kinds: ${maskSettings.get(user.id).blockKinds.join(", ") || "none"})`);
    return c.json(state(user.id));
  });
  api.post("/secret-masking/try", async (c) => {
    const user = me(c);
    const b = await body(c);
    const text = typeof b.text === "string" ? b.text : "";
    if (!text.trim() || text.length > 20_000) fail(400, maskText(user.id, "Type a text to try (at most 20,000 characters)."));
    return c.json(tryMask(user.id, text));
  });
  api.post("/secret-masking/rules", async (c) => {
    const user = me(c);
    const b = await body(c);
    const hash = typeof b.hash === "string" && /^[0-9a-f]{32}$/.test(b.hash) ? b.hash : null;
    const kind = kindOf(b.kind);
    const action = b.action === "allow" || b.action === "block" ? b.action : null;
    if (!hash || !kind || !action) fail(400, maskText(user.id, "Unknown rule."));
    if (action === "allow" && kind === "vault") fail(400, maskText(user.id, "A vault value is always masked."));
    const hint = typeof b.hint === "string" ? b.hint.replace(/[^\w.…@ -]/g, "").slice(0, 40) : "";
    maskRules.set(user.id, hash!, action!, kind!, hint);
    audit(user.id, "account", `Secret masking rule added: ${action === "allow" ? "never mask" : "block"} one ${kind}`);
    return c.json(state(user.id));
  });
  api.delete("/secret-masking/rules/:maskRuleId", (c) => {
    const user = me(c);
    if (!maskRules.remove(user.id, c.req.param("maskRuleId"))) fail(404, maskText(user.id, "That rule does not exist."));
    audit(user.id, "account", "Secret masking rule removed");
    return c.json(state(user.id));
  });
}
