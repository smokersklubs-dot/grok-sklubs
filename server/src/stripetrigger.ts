/**
 * « Paiement Stripe » — a ready-made routine trigger on top of the signed webhooks (L20, hooktrust.ts / hookroutes.ts).
 *
 * A Stripe routine IS a webhook routine (trigger "webhook", its own secret address) with a preset kept in a side table
 * (`hook_stripe`): which Stripe event it waits for and, for money events, the smallest amount that wakes the bot. So
 * "Si un client paie plus de 1 000 €, préviens-moi" is one routine_create call (kind "stripe", min_amount 1000).
 *
 *   payment               payment_intent.succeeded        data.object.amount_received (else amount), currency
 *   subscription_canceled customer.subscription.deleted   (no amount)
 *   invoice_failed        invoice.payment_failed          data.object.amount_due, currency
 *   https://docs.stripe.com/api/events/types — event names; amounts are in the currency's smallest unit
 *   (https://docs.stripe.com/currencies#zero-decimal): cents for EUR, whole yen for JPY, thousandths for KWD…
 *
 * What it adds to a plain webhook:
 *  - a Stripe routine NEVER runs an unsigned call: until the signing secret Stripe shows (whsec_…) is pasted, every call
 *    is refused (401, logged « no_signature »). The signature itself is checked by hooktrust.ts (Stripe-Signature,
 *    ±5 min), and a repeated event id is de-duplicated there too;
 *  - another event type, another currency or a smaller amount is ignored (2xx, kept in the refused or ignored calls
 *    with its reason), so the bot is not woken for nothing;
 *  - its description says what it waits for (« Quand un paiement Stripe d'au moins 1 000 € réussit »).
 *
 * Setup in Stripe (docs/STRIPE-ROUTINE.md): Dashboard → Developers → Webhooks → Add endpoint, paste the routine's
 * address, pick the one event, then copy the endpoint's « Signing secret » into the routine (Signature → Coller).
 *
 *   GET  /routines/:id/hook/stripe    { event, minAmount, currency } | 404 when the webhook has no preset
 *   PUT  /routines/:id/hook/stripe    { event?, minAmount?, currency? } → the same
 *   POST /bots/:id/routines/stripe    { name, prompt, event, minAmount?, currency? } → { routine }
 */
import type { Context, Hono } from "hono";
import { emit } from "./bus.js";
import { q } from "./db.js";
import { intlOf, localize, localizeVars } from "./lang/index.js"; import { tr } from "./i18n.js";
import { body, fail } from "./routeinput.js";
import { publicRoutine, routines, setWebhookDescriber, type RoutineRecord } from "./routines.js";
import type { Locale } from "./shared.js";
import { audit, bots, rows, users, type BotRecord, type UserRecord } from "./store.js";

q.run(`CREATE TABLE IF NOT EXISTS hook_stripe (
  routine_id TEXT PRIMARY KEY REFERENCES routines(id) ON DELETE CASCADE,
  event TEXT NOT NULL, min_amount REAL, currency TEXT NOT NULL DEFAULT '')`);

export const STRIPE_EVENTS = { payment: "payment_intent.succeeded", subscription_canceled: "customer.subscription.deleted", invoice_failed: "invoice.payment_failed" } as const;
export type StripeEvent = keyof typeof STRIPE_EVENTS;
export interface StripePreset { event: StripeEvent; minAmount: number | null; currency: string }
export const MAX_AMOUNT = 100_000_000;

/** https://docs.stripe.com/currencies — zero-decimal and three-decimal currencies; every other one has two decimals. */
const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);
const THREE_DECIMAL = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);
export const decimalsOf = (currency: string) => (ZERO_DECIMAL.has(currency) ? 0 : THREE_DECIMAL.has(currency) ? 3 : 2);
const isEvent = (v: unknown): v is StripeEvent => typeof v === "string" && Object.prototype.hasOwnProperty.call(STRIPE_EVENTS, v);
const hasAmount = (e: StripeEvent) => e !== "subscription_canceled";
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export const stripePresets = {
  get(routineId: string): StripePreset | null {
    const r = q.get<{ event: string; min_amount: number | null; currency: string }>("SELECT event, min_amount, currency FROM hook_stripe WHERE routine_id = ?", routineId);
    return r && isEvent(r.event) ? { event: r.event, minAmount: r.min_amount ?? null, currency: r.currency } : null;
  },
  set(routineId: string, p: StripePreset) {
    q.run("INSERT INTO hook_stripe (routine_id, event, min_amount, currency) VALUES (?, ?, ?, ?) ON CONFLICT(routine_id) DO UPDATE SET event = excluded.event, min_amount = excluded.min_amount, currency = excluded.currency",
      routineId, p.event, p.minAmount, p.currency);
  },
};

/** What a person or a bot typed, cleaned. Returns the preset, or the English reason it is refused. */
export function cleanStripe(input: unknown, cur?: StripePreset | null): StripePreset | string {
  const b = isRecord(input) ? input : {};
  const event = b.event === undefined && cur ? cur.event : b.event;
  if (!isEvent(event)) return "Choose the Stripe event: payment, subscription_canceled or invoice_failed.";
  const rawCur = b.currency === undefined ? cur?.currency ?? "eur" : b.currency;
  const currency = typeof rawCur === "string" ? rawCur.trim().toLowerCase() : "";
  if (currency && !/^[a-z]{3}$/.test(currency)) return "The currency is a three-letter code such as eur or usd.";
  const raw = b.minAmount === undefined ? cur?.minAmount ?? null : b.minAmount;
  const amount = raw === null || raw === "" ? null : Number(String(raw).replace(/[\s  ]/g, "").replace(",", "."));
  if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT)) return "The amount must be a number from 0 to 100,000,000.";
  if (!hasAmount(event)) return { event, minAmount: null, currency: "" };
  if (amount !== null && !currency) return "Give the currency of the amount (eur, usd…).";
  return { event, minAmount: amount, currency };
}

/**
 * Why a call does not fit the preset (a short English reason kept with it), or null when it does. Read after the
 * signature check, so the data really comes from Stripe.
 */
export function stripeMismatch(p: StripePreset, payload: unknown): string | null {
  const type = isRecord(payload) && typeof payload.type === "string" ? payload.type : "";
  if (type !== STRIPE_EVENTS[p.event]) return type ? `Stripe event "${type.slice(0, 60)}", expected "${STRIPE_EVENTS[p.event]}"` : `no Stripe event type, expected "${STRIPE_EVENTS[p.event]}"`;
  if (!hasAmount(p.event) || (p.minAmount === null && !p.currency)) return null;
  const obj = isRecord(payload) && isRecord(payload.data) && isRecord(payload.data.object) ? payload.data.object : {};
  const currency = typeof obj.currency === "string" ? obj.currency.toLowerCase() : "";
  if (p.currency && currency !== p.currency) return `currency "${currency.slice(0, 10) || "?"}", expected "${p.currency}"`;
  if (p.minAmount === null) return null;
  const minor = Number(p.event === "payment" ? obj.amount_received ?? obj.amount : obj.amount_due);
  if (!Number.isFinite(minor)) return "no amount in the event";
  const major = minor / 10 ** decimalsOf(currency);
  return major + 1e-9 >= p.minAmount ? null : `amount ${major} ${currency}, under ${p.minAmount}`;
}

const FR: Record<string, string> = {
  "When a Stripe payment of at least {amount} succeeds": "Quand un paiement Stripe d'au moins {amount} réussit",
  "When a Stripe payment succeeds": "Quand un paiement Stripe réussit",
  "When a Stripe subscription is cancelled": "Quand un abonnement Stripe est résilié",
  "When a Stripe invoice of at least {amount} fails": "Quand une facture Stripe d'au moins {amount} n'est pas payée",
  "When a Stripe invoice payment fails": "Quand le paiement d'une facture Stripe échoue",
  "Choose the Stripe event: payment, subscription_canceled or invoice_failed.": "Choisis l'événement Stripe : paiement, abonnement résilié ou facture impayée.",
  "The currency is a three-letter code such as eur or usd.": "La devise s'écrit en trois lettres, par exemple eur ou usd.",
  "The amount must be a number from 0 to 100,000,000.": "Le montant doit être un nombre entre 0 et 100 000 000.",
  "Give the currency of the amount (eur, usd…).": "Indique la devise du montant (eur, usd…).",
  "This webhook has no Stripe preset.": "Ce webhook n'a pas de réglage Stripe.",
  "A routine needs a name and an instruction.": "Une routine demande un nom et une consigne.",
};

/** "1 000 €", "$1,000", "¥5,000": the threshold in the reader's language (the code itself when Intl does not know it). */
export function amountText(amount: number, currency: string, locale?: Locale | string): string {
  try { return amount.toLocaleString(intlOf(locale, "en-US"), { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: decimalsOf(currency), minimumFractionDigits: 0 }); } catch { return `${amount} ${currency.toUpperCase()}`; }
}

export function describeStripe(p: StripePreset, locale?: Locale | string): string {
  const amount = p.minAmount ? amountText(p.minAmount, p.currency || "eur", locale) : "";
  if (p.event === "subscription_canceled") return localize(locale, "When a Stripe subscription is cancelled", FR);
  if (p.event === "invoice_failed") return amount ? localizeVars(locale, "When a Stripe invoice of at least {amount} fails", FR, { amount }) : localize(locale, "When a Stripe invoice payment fails", FR);
  return amount ? localizeVars(locale, "When a Stripe payment of at least {amount} succeeds", FR, { amount }) : localize(locale, "When a Stripe payment succeeds", FR);
}
setWebhookDescriber((routineId, locale) => { const p = stripePresets.get(routineId); return p ? describeStripe(p, locale) : null; });

/** What the user does in Stripe, for the bot's answer (English; the bot says it in the user's language). */
export const stripeSetupNote = (r: RoutineRecord, p: StripePreset) =>
  `Tell the user the one setup step, in their language: in Stripe, Developers → Webhooks → Add endpoint, paste this address: ${r.hookUrl}; choose the event "${STRIPE_EVENTS[p.event]}"; then copy the endpoint's "Signing secret" (whsec_…) into this routine's Signature section (Settings of the bot → Routines → Paste). Until then every call is refused.`;

/** Creates a Stripe routine on this bot (the web form and routine_create kind "stripe"). */
export function createStripeRoutine(bot: BotRecord, name: string, prompt: string, p: StripePreset): RoutineRecord {
  const r = routines.create(bot.id, { name, prompt, trigger: "webhook" });
  stripePresets.set(r.id, p);
  const loc = users.localeOf(bot.userId);
  audit(bot.userId, "routine", `${bot.name}: Stripe routine created — ${r.name} (${describeStripe(p, "en")})`, bot.id);
  rows.append(bot, { kind: "event", event: "routine", text: tr(loc, "Routine created: {name} — {when}", { name: r.name, when: describeStripe(p, loc) }) });
  emit(bot.userId, { type: "routines", botId: bot.id });
  return routines.byId(r.id)!;
}

/** routine_create with kind "stripe" (agent/tools.ts). */
export function stripeFromTool(a: Record<string, any>, botId: string): { content: string; summary?: string; isError?: boolean } {
  const bot = bots.byId(botId);
  if (!bot) return { content: "No bot.", isError: true };
  const p = cleanStripe({ event: a.stripe_event ?? "payment", minAmount: a.min_amount ?? null, currency: a.currency ?? "eur" });
  if (typeof p === "string") return { content: p, isError: true };
  const r = createStripeRoutine(bot, String(a.name ?? "Stripe"), String(a.prompt ?? ""), p);
  return { content: JSON.stringify({ id: r.id, when: describeStripe(p), webhook_url: r.hookUrl, stripe_event: STRIPE_EVENTS[p.event], note: stripeSetupNote(r, p) }), summary: r.name };
}

type Env = { Variables: { user: UserRecord } };
const m = (c: Context<Env>, en: string) => localize(c.get("user").locale, en, FR);

export function registerStripeRoutes(api: Hono<Env>) {
  const own = (c: Context<Env>): RoutineRecord => {
    const r = routines.owned(c.get("user").id, c.req.param("id") ?? "");
    return r && r.trigger === "webhook" ? r : fail(404, tr(c.get("user").locale, "That routine does not exist."));
  };
  api.get("/routines/:id/hook/stripe", (c) => c.json(stripePresets.get(own(c).id) ?? fail(404, m(c, "This webhook has no Stripe preset."))));
  api.put("/routines/:id/hook/stripe", async (c) => {
    const r = own(c);
    const cur = stripePresets.get(r.id) ?? fail(404, m(c, "This webhook has no Stripe preset."));
    const p = cleanStripe(await body(c), cur);
    if (typeof p === "string") return fail(400, m(c, p));
    stripePresets.set(r.id, p);
    audit(c.get("user").id, "routine", `${r.name}: Stripe preset changed (${describeStripe(p, "en")})`, r.botId);
    emit(c.get("user").id, { type: "routines", botId: r.botId });
    return c.json(p);
  });
  api.post("/bots/:id/routines/stripe", async (c) => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent") return fail(404, tr(user.locale, "That bot does not exist."));
    const b = await body(c);
    const name = String(b.name ?? "").trim(), prompt = String(b.prompt ?? "").trim();
    if (!name || !prompt) return fail(400, m(c, "A routine needs a name and an instruction."));
    const p = cleanStripe(b);
    if (typeof p === "string") return fail(400, m(c, p));
    return c.json({ routine: publicRoutine(createStripeRoutine(bot, name, prompt, p), user.locale) });
  });
}
