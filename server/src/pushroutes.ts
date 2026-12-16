import type { Hono } from "hono";
import { body, fail } from "./routeinput.js";
import { audit, type UserRecord } from "./store.js";
import { notePresence, push, pushSettings, savePushSettings, sendPush } from "./push.js";
import { registerNativePushRoutes } from "./nativepush.js";
import { deskIdleSecOf } from "./notifyrules.js";
import { PUSH_KINDS } from "./shared.js";
import { isValidTimezone } from "./cron.js";
import { tr } from "./i18n.js";

/** Existing authenticated notification and presence routes, including native push registration. */
export function registerPushRoutes<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  // ── Push notifications ───────────────────────────────────────────────────────
  registerNativePushRoutes(api);
  api.get("/push", (c) => {
    const user = c.get("user");
    const endpoint = c.req.query("endpoint");
    return c.json({ ...push.state(user.id), currentId: endpoint ? push.byEndpoint(user.id, endpoint)?.id ?? null : null });
  });
  api.post("/push/subscribe", async (c) => {
    const user = c.get("user");
    const b = await body(c);
    let device;
    try { device = push.subscribe(user.id, b.subscription ?? {}, typeof b.label === "string" ? b.label : ""); }
    catch (err) { return fail(400, (err as Error).message); }
    audit(user.id, "account", `Push notifications on for ${device.label}`);
    return c.json({ device });
  });
  api.post("/push/unsubscribe", async (c) => {
    push.removeEndpoint(c.get("user").id, String((await body(c)).endpoint ?? ""));
    return c.json({ ok: true });
  });
  api.patch("/push/devices/:id", async (c) => {
    const b = await body(c);
    const device = push.update(c.get("user").id, c.req.param("id"), { enabled: typeof b.enabled === "boolean" ? b.enabled : undefined, label: typeof b.label === "string" ? b.label : undefined }) ?? fail(404, "That device does not exist.");
    return c.json({ device });
  });
  api.delete("/push/devices/:id", (c) => {
    if (!push.remove(c.get("user").id, c.req.param("id"))) fail(404, "That device does not exist.");
    return c.json({ ok: true });
  });
  api.put("/push/settings", async (c) => {
    const user = c.get("user");
    const b = await body(c);
    const cur = pushSettings(user.id);
    const kinds = { ...cur.kinds };
    for (const k of PUSH_KINDS) if (typeof b.kinds?.[k] === "boolean") kinds[k] = b.kinds[k];
    const qt = b.quiet ?? {};
    const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
    if (qt.timezone !== undefined && !isValidTimezone(String(qt.timezone))) fail(400, "Unknown timezone.");
    const next = { kinds, quiet: { enabled: typeof qt.enabled === "boolean" ? qt.enabled : cur.quiet.enabled, start: hhmm(qt.start, cur.quiet.start), end: hhmm(qt.end, cur.quiet.end), timezone: qt.timezone ? String(qt.timezone) : cur.quiet.timezone }, deskIdleSec: deskIdleSecOf(b.deskIdleSec, cur.deskIdleSec) };
    savePushSettings(user.id, next);
    return c.json({ settings: next });
  });
  api.post("/push/test", async (c) => {
    const user = c.get("user");
    const sent = await sendPush(user.id, { kind: "test", title: "Sklubot", body: tr(user.locale, "Notifications work on this device.") });
    return c.json({ sent });
  });
  /** Open app windows say whether they are visible, so a finished reply is pushed only when nobody is looking. */
  api.post("/presence", async (c) => {
    const b = await body(c);
    notePresence(c.get("user").id, String(b.clientId ?? "default"), b.visible === true, typeof b.idleMs === "number" ? b.idleMs : null); // L151 idleMs (notifyrules.ts)
    return c.json({ ok: true });
  });
}
