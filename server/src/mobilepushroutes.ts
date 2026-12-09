import type { Context, Hono } from "hono";
import { decideApproval } from "./agent/loop.js";
import { checkFloorApproval } from "./floorapproval.js";
import { hasPassword } from "./googlelogin.js";
import { localize } from "./lang/index.js";
import { actionResult, MobilePushError, mobilePush, quickApprovable, readAction, rememberAction } from "./mobilepush.js";
import { fail } from "./routeinput.js";
import { approvals, audit, type UserRecord } from "./store.js";

/**
 * The phone app's push routes (mobilepush.ts), behind the session like every /api route:
 *
 *   GET    /push/mobile                        this account's phones { devices }
 *   POST   /push/mobile { token, platform, label?, appVersion? }   register the app's Expo push token
 *   POST   /push/mobile/unregister { token }   the app signs out (or notifications were turned off in the app)
 *   PATCH  /push/mobile/:id { enabled }        pause / resume a phone (web settings)
 *   DELETE /push/mobile/:id                    forget a phone
 *   POST   /push/action { action, decision }   « Autoriser » / « Refuser » tapped on an approval notification: `action` is
 *                                              the signed token the notification carried. Answers { result } where result
 *                                              is "allowed", "denied", "gone" (already answered or lapsed) or "open" (this
 *                                              one needs the app: irreversible, or behind the second-factor floor). The
 *                                              same action twice answers the first result (idempotent).
 *   GET    /account/deletion                   { needsPassword }: whether DELETE /account asks the password (an account
 *                                              made with Google or an e-mail link confirms with its address instead)
 */
type Env = { Variables: { user: UserRecord } };
const FR: Record<string, string> = {
  "That is not a push token of the app.": "Ce n'est pas un jeton de notification de l'appli.",
  "Unknown platform.": "Système inconnu.",
  "That phone does not exist.": "Ce téléphone n'existe pas.",
  "This notification is no longer valid: open the app to answer.": "Cette notification n'est plus valable : ouvre l'appli pour répondre.",
  "Unknown decision.": "Décision inconnue.",
};
const m = (c: Context<Env>, en: string) => localize(c.get("user").locale, en, FR);

export function registerMobilePushRoutes(api: Hono<Env>) {
  api.get("/push/mobile", (c) => c.json({ devices: mobilePush.list(c.get("user").id) }));
  api.post("/push/mobile", async (c) => {
    const user = c.get("user");
    const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    try {
      const device = mobilePush.register(user.id, { token: b.token, platform: b.platform, label: b.label, appVersion: b.appVersion });
      return c.json({ device });
    } catch (err) {
      if (err instanceof MobilePushError) return fail(err.status, m(c, err.message));
      throw err;
    }
  });
  api.post("/push/mobile/unregister", async (c) => {
    const b = await c.req.json().catch(() => ({})) as { token?: unknown };
    mobilePush.unregister(c.get("user").id, String(b?.token ?? ""));
    return c.json({ ok: true });
  });
  api.patch("/push/mobile/:id", async (c) => {
    const b = await c.req.json().catch(() => ({})) as { enabled?: unknown };
    const device = mobilePush.setEnabled(c.get("user").id, c.req.param("id") ?? "", b?.enabled !== false) ?? fail(404, m(c, "That phone does not exist."));
    return c.json({ device });
  });
  api.delete("/push/mobile/:id", (c) => {
    if (!mobilePush.remove(c.get("user").id, c.req.param("id") ?? "")) fail(404, m(c, "That phone does not exist."));
    return c.json({ ok: true });
  });

  api.post("/push/action", async (c) => {
    const user = c.get("user");
    const b = await c.req.json().catch(() => ({})) as { action?: unknown; decision?: unknown };
    const decision = b?.decision === "allow" ? "allow" : b?.decision === "deny" ? "deny" : fail(400, m(c, "Unknown decision."));
    const a = readAction(String(b?.action ?? ""), user.id);
    if (!a.ok) return c.json({ error: m(c, "This notification is no longer valid: open the app to answer."), result: a.reason === "expired" ? "expired" : "invalid" }, 410);
    const done = actionResult(a.jti, user.id);
    if (done) return c.json({ result: done, again: true });
    const approval = approvals.byId(a.approvalId);
    let result: string;
    if (!approval || approval.userId !== user.id || approval.status !== "pending") result = "gone";
    else if (decision === "allow" && !quickApprovable(user.id, approval.id)) result = "open";
    else {
      try {
        checkFloorApproval(approval.userId, user.id, approval, decision, undefined);
        result = decideApproval(user.id, approval.id, decision) ? (decision === "allow" ? "allowed" : "denied") : "gone";
      } catch { result = "open"; }
    }
    if (result === "allowed" || result === "denied") audit(user.id, "account", `Approval ${result} from a phone notification (${approval!.tool})`, approval!.botId);
    rememberAction(a.jti, user.id, result);
    return c.json({ result });
  });

  api.get("/account/deletion", (c) => c.json({ needsPassword: hasPassword(c.get("user")) }));
}
