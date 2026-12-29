import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context, Hono } from "hono";
import { submitUserMessage } from "./agent/loop.js";
import { audit, bots, rows } from "./store.js";
import { refusalText } from "./apierrors.js";

/**
 * Inbound phone triggers (SMS / call → a bot turn), dormant until configured — the OpenMan idea,
 * our own implementation: the operator routes numbers to bots in SKLUBOT_PHONE_ROUTES (JSON:
 * {"+33123456789":"botId"}) and signs deliveries with AGENTPHONE_WEBHOOK_SECRET (HMAC-SHA256 hex
 * over the raw body, header x-sklubot-signature or x-agentphone-signature). No secret configured
 * means the endpoint answers 501 and nothing is ingested. Inbound email triggers already exist
 * natively (botmail + native routines); this adds the phone twin for SMS and call transcripts.
 *   POST /webhooks/agentphone  { from, to, text?, transcript?, type?: "sms"|"call", id? }
 * A verified delivery becomes a user message from that number on the routed bot (main chat),
 * exactly like a typed message — same queue, same turn machinery, same audit trail.
 */
const seen = new Map<string, number>(); // delivery id -> seen at (ms): vendor retries deduped in-process
const SEEN_MAX = 1000;

export function phoneRoutes(): Record<string, string> {
  try {
    const raw = JSON.parse(process.env.SKLUBOT_PHONE_ROUTES || "{}") as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, string> : {};
  } catch { return {}; }
}

/** The public number routed to this bot, if any (for the identity screen). */
export function phoneRouteFor(botId: string): string | null {
  for (const [number, routed] of Object.entries(phoneRoutes())) if (routed === botId) return number;
  return null;
}

function signatureOk(raw: string, given: string, secret: string): boolean {
  const hex = given.trim().replace(/^sha256=/i, "");
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(hex, "utf8"); const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function registerPhoneInboundRoutes(api: Hono<any>) {
  api.post("/webhooks/agentphone", async (c: Context) => {
    const secret = (process.env.AGENTPHONE_WEBHOOK_SECRET ?? "").trim();
    if (!secret) return c.json({ error: refusalText(c, "Phone webhook is not configured.") }, 501);
    const raw = await c.req.raw.clone().text();
    if (raw.length > 65_536) return c.json({ error: refusalText(c, "Payload too large.") }, 413);
    const sig = c.req.header("x-sklubot-signature") || c.req.header("x-agentphone-signature") || c.req.header("x-hub-signature-256") || "";
    if (!sig || !signatureOk(raw, sig, secret)) return c.json({ error: refusalText(c, "Invalid signature.") }, 401);
    let payload: Record<string, unknown>;
    try { payload = JSON.parse(raw) as Record<string, unknown>; } catch { return c.json({ error: refusalText(c, "Invalid JSON.") }, 400); }
    const from = String(payload.from ?? "").trim().slice(0, 40);
    const to = String(payload.to ?? "").trim().slice(0, 40);
    const type = payload.type === "call" || (payload.type !== "sms" && (payload.transcript ?? payload.text) && payload.transcript) ? "call" : "sms";
    const content = String((type === "call" ? payload.transcript ?? payload.text : payload.text) ?? "").trim().slice(0, 10_000);
    if (!from || !to || !content) return c.json({ error: refusalText(c, "from, to and text (or transcript) are required.") }, 400);
    const botId = phoneRoutes()[to];
    const bot = botId ? bots.byId(botId) : null;
    if (!bot || bot.kind !== "agent") return c.json({ error: refusalText(c, "Unknown number.") }, 404);
    const deliveryId = typeof payload.id === "string" && payload.id ? payload.id.slice(0, 120) : null;
    if (deliveryId) {
      if (seen.has(deliveryId)) return c.json({ ok: true, deduped: true, botId: bot.id });
      seen.set(deliveryId, Date.now());
      if (seen.size > SEEN_MAX) { const oldest = seen.keys().next().value; if (oldest) seen.delete(oldest); }
    }
    const label = type === "call" ? `Appel de ${from}` : `SMS de ${from}`;
    const text = `[${label}] ${content}`;
    rows.append(bot, { kind: "message", role: "user", text }, 0);
    submitUserMessage(bot, text, false, [], undefined, 0, undefined, undefined);
    audit(bot.userId, "system", `Phone ${type} from ${from} routed to ${bot.name}`, bot.id);
    return c.json({ ok: true, botId: bot.id });
  });
}
