import type { Context, Hono } from "hono";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { ElicitCard, ElicitField } from "./elicittypes.js";
import { tr } from "./i18n.js";
import { pushLater } from "./push.js";
import { audit, bots, newId, rows, users, type BotRecord, type UserRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

/**
 * Platform item 5 — MCP elicitation: a connected app (MCP server) asks the OWNER a question in the middle of one of its
 * tools (spec 2025-06-18, https://modelcontextprotocol.io/specification/2025-06-18/client/elicitation: the client
 * declares `capabilities.elicitation`, the server sends `elicitation/create` { message, requestedSchema }, the client
 * answers { action: "accept", content } | { action: "decline" } | { action: "cancel" }).
 *
 *  - The question is a card in the chat of the bot whose tool call is running (else the account's main bot), with the
 *    app's name; a push tells the owner. Only the bot's owner answers it, by a button (POST /bots/:id/elicitations/:eid).
 *    The bot has no tool to answer it and nothing answers it automatically: no answer within 10 minutes is « cancel ».
 *  - Only the flat form of the spec (string / number / integer / boolean / enum fields); anything else is declined and
 *    the answer is checked against the form before it leaves (required, enum, bounds, lengths, formats).
 *  - The spec says servers MUST NOT ask for sensitive information: a field that looks like a password, a key, a code or
 *    a card number marks the card `sensitive` and only « Refuser » / « Plus tard » remain.
 *  - Rate limits (the spec's SHOULD): at most 3 questions waiting per app, 20 per app per hour; more are declined at once.
 *  - The tool call that asked waits while the card waits (connectors.ts uses callWithElicitation): its usual timeout
 *    counts again once the owner has answered.
 * Only the "form" mode; a "url" request (later spec versions) is declined.
 */
const timing = { waitMs: 10 * 60_000 };
export const setElicitTiming = (t: Partial<typeof timing>) => Object.assign(timing, t);
export const MAX_WAITING = 3, MAX_PER_HOUR = 20;
type Answer = { action: "accept"; content: Record<string, string | number | boolean> } | { action: "decline" } | { action: "cancel" };
interface Pending { botId: string; userId: string; connectorId: string; fields: ElicitField[]; sensitive: boolean; resolve: (a: Answer) => void; timer: NodeJS.Timeout; seq: number; generation: number }
const pending = new Map<string, Pending>();
const asked = new Map<string, number[]>();

const SENSITIVE = /pass(word|phrase|wd)?\b|mot.?de.?passe|secret|token|api.?key|\bkey\b|cl[ée]|\bpin\b|otp|2fa|cvv|cvc|card.?number|iban|ssn|num[ée]ro.?de.?carte/i;
const FORMATS = new Set(["email", "uri", "date", "date-time"]);
const text = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n) : "");

/** The form's fields, or null when it is not the spec's flat object of primitive fields. */
export function fieldsOf(schema: unknown): ElicitField[] | null {
  const s = schema as { type?: unknown; properties?: unknown; required?: unknown } | null;
  if (!s || s.type !== "object" || (s.properties !== undefined && (typeof s.properties !== "object" || Array.isArray(s.properties)))) return null;
  const req = new Set(Array.isArray(s.required) ? s.required.filter((x): x is string => typeof x === "string") : []);
  const out: ElicitField[] = [];
  for (const [name, raw] of Object.entries((s.properties ?? {}) as Record<string, any>).slice(0, 20)) {
    if (!raw || typeof raw !== "object" || !/^[A-Za-z0-9_.-]{1,64}$/.test(name)) return null;
    const base = { name, title: text(raw.title, 80) || name, ...(text(raw.description, 300) ? { description: text(raw.description, 300) } : {}), required: req.has(name) };
    if (raw.type === "string" && Array.isArray(raw.enum)) {
      if (!raw.enum.every((x: unknown) => typeof x === "string") || raw.enum.length > 50) return null;
      const labels = Array.isArray(raw.enumNames) ? raw.enumNames : [];
      out.push({ ...base, kind: "enum", options: raw.enum.map((v: string, i: number) => ({ value: v.slice(0, 200), label: text(labels[i], 80) || v.slice(0, 80) })) });
    } else if (raw.type === "string") {
      out.push({ ...base, kind: "string", ...(FORMATS.has(raw.format) ? { format: raw.format } : {}), ...(Number.isInteger(raw.minLength) ? { minLength: raw.minLength } : {}), ...(Number.isInteger(raw.maxLength) ? { maxLength: Math.min(raw.maxLength, 2000) } : {}), ...(typeof raw.default === "string" ? { default: raw.default.slice(0, 500) } : {}) });
    } else if (raw.type === "number" || raw.type === "integer") {
      out.push({ ...base, kind: raw.type, ...(Number.isFinite(raw.minimum) ? { min: raw.minimum } : {}), ...(Number.isFinite(raw.maximum) ? { max: raw.maximum } : {}), ...(Number.isFinite(raw.default) ? { default: raw.default } : {}) });
    } else if (raw.type === "boolean") {
      out.push({ ...base, kind: "boolean", ...(typeof raw.default === "boolean" ? { default: raw.default } : {}) });
    } else return null;
  }
  return out;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, DATE = /^\d{4}-\d{2}-\d{2}$/, DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** The owner's answer checked against the form; unknown keys are dropped. */
export function checkContent(fields: ElicitField[], content: unknown): { ok: true; content: Record<string, string | number | boolean> } | { ok: false; field: string } {
  const c = (content && typeof content === "object" && !Array.isArray(content) ? content : {}) as Record<string, unknown>;
  const out: Record<string, string | number | boolean> = {};
  for (const f of fields) {
    const v = c[f.name];
    if (v === undefined || v === null || v === "") { if (f.required) return { ok: false, field: f.name }; continue; }
    if (f.kind === "boolean") { if (typeof v !== "boolean") return { ok: false, field: f.name }; out[f.name] = v; continue; }
    if (f.kind === "number" || f.kind === "integer") {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n) || (f.kind === "integer" && !Number.isInteger(n)) || (f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) return { ok: false, field: f.name };
      out[f.name] = n; continue;
    }
    if (typeof v !== "string") return { ok: false, field: f.name };
    if (f.kind === "enum") { if (!f.options!.some((o) => o.value === v)) return { ok: false, field: f.name }; out[f.name] = v; continue; }
    if ((f.minLength !== undefined && v.length < f.minLength) || v.length > (f.maxLength ?? 2000)) return { ok: false, field: f.name };
    if ((f.format === "email" && !EMAIL.test(v)) || (f.format === "uri" && !/^[a-z][a-z0-9+.-]*:\S+$/i.test(v)) || (f.format === "date" && !DATE.test(v)) || (f.format === "date-time" && !DATETIME.test(v))) return { ok: false, field: f.name };
    out[f.name] = v;
  }
  return { ok: true, content: out };
}

// ── Who asked: the bot whose call to this app is running ─────────────────────────────────────────────────────────
const callers = new Map<string, string[]>();
/**
 * Runs one tool call of an app, noting which bot it is for (a question goes to that bot's chat). The call's own timeout
 * (`baseMs`) is ours: it pauses while a question of this app waits for the owner, and counts again once answered.
 */
export async function callWithElicitation<T>(connectorId: string, botId: string | undefined, signal: AbortSignal | undefined, baseMs: number, run: (signal: AbortSignal, timeoutMs: number) => Promise<T>): Promise<T> {
  const list = callers.get(connectorId) ?? [];
  if (botId) { list.push(botId); callers.set(connectorId, list); }
  const ctl = new AbortController();
  const onAbort = () => ctl.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort);
  let last = Date.now();
  const tick = setInterval(() => {
    if (waitingFor(connectorId) > 0) { last = Date.now(); return; }
    if (Date.now() - last > baseMs) ctl.abort(new Error(`the app did not answer within ${Math.round(baseMs / 1000)} seconds`));
  }, Math.min(1000, Math.max(20, Math.floor(baseMs / 10))));
  try { return await run(ctl.signal, 24 * 3600_000); } finally {
    clearInterval(tick); signal?.removeEventListener("abort", onAbort);
    if (botId) { const i = list.lastIndexOf(botId); if (i >= 0) list.splice(i, 1); if (!list.length) callers.delete(connectorId); }
  }
}
const waitingFor = (connectorId: string) => [...pending.values()].filter((p) => p.connectorId === connectorId).length;

export interface ElicitApp { connectorId: string; userId: string; appName: string }

/** Shows the question and waits for the owner. Never answered on its own: no answer in time is « cancel ». */
export function askOwner(app: ElicitApp, params: { message?: unknown; requestedSchema?: unknown; mode?: unknown }, botId?: string): Promise<Answer> {
  const t = Date.now();
  const recent = (asked.get(app.connectorId) ?? []).filter((at) => at > t - 3600_000);
  const fields = params.mode && params.mode !== "form" ? null : fieldsOf(params.requestedSchema);
  if (!fields || waitingFor(app.connectorId) >= MAX_WAITING || recent.length >= MAX_PER_HOUR) return Promise.resolve({ action: "decline" });
  recent.push(t); asked.set(app.connectorId, recent);
  const owner = users.byId(app.userId);
  const candidate = botId ?? callers.get(app.connectorId)?.at(-1);
  const bot = (candidate ? bots.byId(candidate) : null) ?? bots.primary(app.userId);
  if (!owner || !bot || bot.userId !== app.userId) return Promise.resolve({ action: "decline" });
  const sensitive = fields.some((f) => SENSITIVE.test(`${f.name} ${f.title}`));
  const elicitId = newId("eli");
  const card: ElicitCard = { type: "elicit", elicitId, app: text(app.appName, 80) || "app", message: text(params.message, 1000) || "?", fields, ...(sensitive ? { sensitive: true } : {}), status: "pending" };
  const row = rows.append(bot, { kind: "card", card });
  bots.bumpUnread(bot.id);
  pushLater(app.userId, { kind: "needs", title: bot.name, body: tr(owner.locale, "{app} asks you a question", { app: card.app }), botId: bot.id, tag: `elicit-${elicitId}` });
  audit(app.userId, "apps", `${card.app} asked the owner a question in ${bot.name}'s chat`, bot.id);
  return new Promise<Answer>((resolve) => {
    const timer = setTimeout(() => settle(elicitId, { action: "cancel" }, "expired"), timing.waitMs);
    pending.set(elicitId, { botId: bot.id, userId: app.userId, connectorId: app.connectorId, fields, sensitive, resolve, timer, seq: row.seq, generation: bot.generation });
  });
}

function settle(id: string, answer: Answer, status: ElicitCard["status"]): boolean {
  const p = pending.get(id);
  if (!p) return false;
  pending.delete(id); clearTimeout(p.timer);
  const bot = bots.byId(p.botId);
  if (bot) rows.updateCard(bot, p.generation, p.seq, (k) => (k.type === "elicit" && k.elicitId === id ? { ...k, status } : k));
  p.resolve(answer);
  return true;
}

/** Listens for the app's questions on this client (the client must declare `capabilities: { elicitation: {} }`). */
export function watchElicitation(app: ElicitApp, client: Pick<Client, "setRequestHandler">) {
  client.setRequestHandler(ElicitRequestSchema, async (req) => askOwner(app, req.params as { message?: unknown; requestedSchema?: unknown; mode?: unknown }) as any);
}

export function registerElicitationRoutes(api: Hono<any>) {
  api.post("/bots/:id/elicitations/:eid", async (c: Context) => {
    const user = c.get("user") as UserRecord;
    const bot: BotRecord | null = bots.byId(c.req.param("id") ?? "");
    const id = c.req.param("eid") ?? "";
    const p = pending.get(id);
    // Only the bot's owner, and only for a question of this bot (404 for anyone else, whatever the id).
    if (!bot || bot.userId !== user.id || (p && (p.botId !== bot.id || p.userId !== user.id))) return c.json({ error: tr(user.locale, "That question does not exist.") }, 404);
    if (!p) return c.json({ error: tr(user.locale, "This question was already answered, or it expired.") }, 409);
    const b = await c.req.json().catch(() => ({})) as { action?: unknown; content?: unknown };
    if (b.action === "decline") { settle(id, { action: "decline" }, "declined"); return c.json({ ok: true }); }
    if (b.action === "cancel") { settle(id, { action: "cancel" }, "cancelled"); return c.json({ ok: true }); }
    if (b.action !== "accept") return c.json({ error: refusalText(c, "action must be accept, decline or cancel.") }, 400);
    if (p.sensitive) return c.json({ error: tr(user.locale, "This app asks for a password or a secret: Sklubot does not send that. Refuse, then sign in to the app in Settings → Apps.") }, 400);
    const checked = checkContent(p.fields, b.content);
    if (!checked.ok) return c.json({ error: tr(user.locale, "Check the field « {field} ».", { field: p.fields.find((f) => f.name === checked.field)?.title ?? checked.field }), field: checked.field }, 400);
    settle(id, { action: "accept", content: checked.content }, "accepted");
    audit(user.id, "apps", `Answered a question of an app in ${bot.name}'s chat`, bot.id);
    return c.json({ ok: true });
  });
}
