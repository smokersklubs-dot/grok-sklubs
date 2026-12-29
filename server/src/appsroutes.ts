import { appsAllowed } from "./agent/permission-presets.js";
/**
 * Refonte, lot D — the Applications destination (docs/experience/MISE-EN-OEUVRE.md « Lot D »): one page per connected
 * app with its availability (the capability contract), the account(s) behind it and who connected them, what was
 * granted (OAuth scopes, the tools a server offers, phone lines, groups), which agents may use it, and the latest access
 * lines — all read from the account's own records. Plus the catalogue of apps not connected yet (« à configurer »).
 *
 *   GET /api/apps        { apps: AppEntry[] (log: [] or null), catalog: AppCatalogEntry[] }
 *   GET /api/apps/:id    { app: AppEntry } with its log (usage journal: the app's tool calls; telephony: the phone log)
 *                        404 when the account has no such app
 *
 * Apps belong to the account (connectors.ts, native/accounts.ts, telephony/, the bots' channels): only the account itself
 * reads them — a workspace member sees their own account's apps, never someone else's. Connecting, reconnecting and
 * disconnecting stay with the existing screens and routes (ConnectorsModal, TelephonySettings, BotChannels, OAuth flows).
 */
import type { Context, Hono } from "hono";
import type { AppAgent, AppCatalogEntry, AppEntry, AppLogLine, AppScope, AppsView, MarketplaceEntry } from "./apptypes.js";
import { appCapability, toolCapability, type Capability } from "./clientshared/capabilities.js";
import { CATALOG, catalogFor } from "./catalog.js";
import { groups } from "./channelgroups.js";
import { connectorAllowedFor } from "./connectorbots.js";
import { connectors, slug } from "./connectors.js";
import { q } from "./db.js";
import { discord } from "./discord.js";
import { tr } from "./i18n.js";
import { imap } from "./imapwatch.js";
import { accounts as nativeAccounts, labelKey } from "./native/accounts.js";
import { appsFor } from "./native/vendors.js";
import { slack } from "./slack.js";
import { whatsapp } from "./whatsapp.js";
import { imessage } from "./imessage.js";
import { twilioLink } from "./telephony/twiliochannel.js"; import { whatsappCloud } from "./telephony/whatsappcloud.js";
import { bots, users, type BotRecord, type UserRecord } from "./store.js";
import { social } from "./social-service.js";
import { socialIdentities,socialIdentityApps } from "./social-account-capability.js";
import { socialRemoteNetworkAllowed } from "./social-local-policy.js";
import { isPrivateBot } from "./agent/privatebots.js";

type Env = { Variables: { user: UserRecord } };
const LOG_LINES = 30;
const cap = (c: Capability) => c;

/** The usage journal's lines of tool calls whose name starts with one of `prefixes` (a tool server's or an account's tools). */
function journalFor(userId: string, prefixes: string[], names: Map<string, string>, limit = LOG_LINES): AppLogLine[] {
  if (!prefixes.length) return [];
  const where = prefixes.map(() => "substr(tool, 1, ?) = ?").join(" OR ");
  const args = prefixes.flatMap((p) => [p.length, p]);
  return q.all<{ at: number; bot_id: string; label: string; status: string }>(`SELECT at, bot_id, label, status FROM action_journal WHERE user_id = ? AND (${where}) ORDER BY id DESC LIMIT ?`, userId, ...args, limit)
    .map((r) => ({ at: r.at, botId: r.bot_id, botName: names.get(r.bot_id) ?? "—", code: "journal", what: r.label, status: r.status }));
}

const agentsOf = (userId: string) => bots.list(userId).filter((b) => b.kind === "agent" && !b.hidden);
const appsOn = appsAllowed;
const originOf = (url: string) => { try { const u = new URL(url); return u.origin + u.pathname.replace(/(?<!\/)\/+$/, ""); } catch { return ""; } };
const hostOf = (url: string) => { try { return new URL(url).host; } catch { return null; } };
const safe = <T>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };

/** GitHub Code and GitHub token share an endpoint; auth resolves the variant when unambiguous. */
export function catalogIdForConnector(c:{url:string;auth:string}):string|null {
  const matches=CATALOG.filter(a=>originOf(a.url)&&originOf(a.url)===originOf(c.url));
  const exact=matches.filter(a=>a.auth===c.auth);
  // A custom/unknown endpoint remains in My apps; don't guess a marketplace connection by its name.
  return (exact.length===1?exact[0]:matches.length===1?matches[0]:undefined)?.id??null;
}

/** Every connected app of the account. `withLog`: read the access lines too (one app's page). */
export function appsOf(user: Pick<UserRecord, "id" | "name" | "locale">, withLog: (id: string) => boolean = () => false): AppEntry[] {
  const owner = users.byId(user.id)?.name || user.name || "—";
  const agents = agentsOf(user.id);
  const names = new Map(bots.list(user.id, true).map((b) => [b.id, b.name]));
  const out: AppEntry[] = [];
  const created = new Map(q.all<{ id: string; created_at: number }>("SELECT id, created_at FROM connectors WHERE user_id = ?", user.id).map((r) => [r.id, r.created_at]));
  const ownConnectors = connectors.list(user.id);
  for (const c of ownConnectors) {
    const catalogId = catalogIdForConnector(c);
    const scopes: AppScope[] = c.tools.map((t) => ({ name: t.name, readOnly: t.readOnly }));
    const agentRows: AppAgent[] = agents.map((b) => ({ botId: b.id, name: b.name, allowed: appsOn(b) && connectorAllowedFor(c.id, b.id), detail: null }));
    out.push({
      id: c.id, kind: "tool", name: c.name, app: catalogId, capability: toolCapability(c),
      accounts: [{ label: c.name, identity: hostOf(c.url), connectedBy: owner, connectedAt: created.get(c.id) ?? null, status: c.status }],
      scopes, agents: agentRows, log: withLog(c.id) ? (ownConnectors.filter(x => slug(x.name) === slug(c.name)).length === 1 ? safe(() => journalFor(user.id, [`app_${slug(c.name)}__`], names), null) : null) : [],
    });
  }
  for (const a of nativeAccounts.list(user.id)) {
    out.push({
      id: a.id, kind: "account", name: a.name, app: a.app, capability: appCapability({ id: a.id, name: a.name, status: a.status, app: a.app }),
      accounts: [{ label: a.label || a.name, identity: a.identity, connectedBy: owner, connectedAt: a.createdAt, status: a.status }],
      // OAuth catalogue requests do not prove which scopes were granted by the provider.
      scopes: [],
      agents: agents.map((b) => ({ botId: b.id, name: b.name, allowed: appsOn(b), detail: null })),
      log: withLog(a.id) ? journalFor(user.id, [`${a.app}_${labelKey(a.label) || "main"}__`.replace(/[^a-zA-Z0-9_-]/g, "_")], names) : [],
    });
  }
  out.push(...socialIdentityApps(socialIdentities(social.accounts.list(user.id),socialRemoteNetworkAllowed),owner,
    agents.map(b=>({botId:b.id,name:b.name,allowed:appsOn(b)&&!b.parentId&&!b.listHidden&&!isPrivateBot(b.id),detail:null}))));
  // WhatsApp, iMessage and the telephony channels (Twilio, WhatsApp Business) are bot channels below, never invented accounts.
  // The agents' own channels: one page per kind of channel, the agents connected to it and where they answer.
  const channels: { id: string; name: string; on: (b: BotRecord) => { identity: string | null; ok: boolean } | null; service: string }[] = [
    { id: "channel-telegram", name: "Telegram", service: "telegram", on: (b) => (b.telegram ? { identity: `@${b.telegram}`, ok: true } : null) },
    { id: "channel-slack", name: "Slack", service: "slack", on: (b) => { const s = safe(() => slack.status(b), null); return s?.connected ? { identity: s.team, ok: true } : null; } },
    { id: "channel-discord", name: "Discord", service: "discord", on: (b) => { const s = safe(() => discord.status(b), null); return s?.connected ? { identity: s.botUser, ok: s.online } : null; } },
    { id: "channel-whatsapp", name: "WhatsApp", service: "whatsapp", on: (b) => { const s = safe(() => whatsapp.status(b), null); return s?.connected ? { identity: s.number, ok: s.online } : null; } },
    { id: "channel-imessage", name: "iMessage", service: "imessage", on: (b) => { const s = safe(() => imessage.status(b), null); return s?.connected ? { identity: s.service, ok: s.online } : null; } },
    { id: "channel-twilio", name: "Twilio", service: "twilio", on: (b) => { const s = safe(() => twilioLink.status(b), null); return s?.connected ? { identity: s.number, ok: s.webhooksSet } : null; } },
    { id: "channel-whatsapp-cloud", name: "WhatsApp Business", service: "whatsapp_cloud", on: (b) => { const s = safe(() => whatsappCloud.status(b), null); return s?.connected ? { identity: s.displayNumber ?? s.phoneNumberId, ok: s.verified } : null; } },
    { id: "channel-email", name: "E-mail", service: "email", on: (b) => { const s = safe(() => imap.status(b), null); return s?.connected ? { identity: s.username, ok: true } : null; } },
  ];
  for (const ch of channels) {
    const linked = agents.map((b) => ({ b, s: ch.on(b) })).filter((x) => x.s);
    if (!linked.length) continue;
    const anyOk = linked.some((x) => x.s!.ok);
    out.push({
      id: ch.id, kind: "channel", name: ch.name, app: ch.service,
      capability: cap(anyOk ? { id: `channel:${ch.service}`, state: "available", reason: "channelReady", action: null, params: { name: ch.name } } : { id: `channel:${ch.service}`, state: "temporarily_unavailable", reason: "channelOffline", action: null, params: { name: ch.name } }),
      accounts: linked.map(({ b, s }) => ({ label: b.name, identity: s!.identity, connectedBy: owner, connectedAt: null, status: s!.ok ? "ready" as const : "error" as const })),
      scopes: ch.service === "email" ? [] : linked.flatMap(({ b }) => safe(() => groups.list(b.id), []).filter((g) => g.channel === ch.service).map((g) => ({ name: g.name || g.chatId, readOnly: null, detail: `${b.name} · ${g.status}` }))),
      agents: agents.map((b) => { const s = ch.on(b); return { botId: b.id, name: b.name, allowed: !!s, detail: s?.identity ?? null }; }),
      log: null,
    });
  }
  // « Paiement Stripe » routines (stripetrigger.ts): the agents a payment wakes.
  const stripe = safe(() => q.all<{ id: string; bot_id: string; name: string; enabled: number }>("SELECT r.id, r.bot_id, r.name, r.enabled FROM routines r JOIN hook_stripe h ON h.routine_id = r.id JOIN bots b ON b.id = r.bot_id WHERE b.user_id = ?", user.id), []);
  if (stripe.length) {
    out.push({
      id: "stripe-trigger", kind: "trigger", name: "Stripe", app: "stripe",
      capability: { id: "app:stripe-trigger", state: "available", reason: "triggerReady", action: null, params: { n: stripe.length } },
      accounts: [], scopes: [],
      agents: stripe.map((r) => ({ botId: r.bot_id, name: names.get(r.bot_id) ?? "—", allowed: !!r.enabled, detail: r.name })),
      log: null,
    });
  }
  return out;
}

/** The apps the account has not connected: built-in apps, the tool catalogue, channels and telephony. */
export function catalogOf(user: Pick<UserRecord, "id" | "locale">, connected: AppEntry[]): AppCatalogEntry[] {
  const out: AppCatalogEntry[] = [];
  const nativeOn = new Set(connected.filter((a) => a.kind === "account").map((a) => a.app));
  for (const a of appsFor(user.locale)) {
    if (nativeOn.has(a.id)) continue;
    out.push({ id: `native-${a.id}`, kind: "native", name: a.name, category: a.category, description: a.description, capability: { id: `app:native-${a.id}`, state: "needs_setup", reason: "appNotConnected", action: { kind: "connectors", catalogId: `native-${a.id}` }, params: { name: a.name } } });
  }
  const toolOn = new Set(connected.filter((a) => a.kind === "tool").map((a) => a.app));
  for (const a of CATALOG) {
    if (toolOn.has(a.id)) continue;
    out.push({ id: a.id, kind: "catalog", name: a.name, category: a.category, description: a.description, capability: { id: `tool:${a.id}`, state: "needs_setup", reason: "appNotConnected", action: { kind: "connectors", catalogId: a.id }, params: { name: a.name } } });
  }
  const chOn = new Set(connected.filter((a) => a.kind === "channel").map((a) => a.id));
  for (const [id, name] of [["channel-telegram", "Telegram"], ["channel-slack", "Slack"], ["channel-discord", "Discord"], ["channel-email", "E-mail"]] as const) {
    if (chOn.has(id)) continue;
    out.push({ id, kind: "channel", name, category: "channel", description: "", capability: { id: `channel:${id.slice(8)}`, state: "needs_setup", reason: "channelNoAgent", action: { kind: "agentSettings", tab: id === "channel-telegram" ? "telegram" : "channels" }, params: { name } } });
  }
  if (!connected.some((a) => a.kind === "telephony")) {
    out.push({ id: "telephony", kind: "telephony", name: "Telephony", category: "telephony", description: "", capability: { id: "telephony", state: "not_delivered", reason: "optNotDelivered", action: null } });
  }
  return out;
}

/** All public cards from the same authoritative connect catalogue. A configured record is not a successful connection. */
export function marketplaceOf(user: Pick<UserRecord, "locale">, connected: AppEntry[]): MarketplaceEntry[] {
  return catalogFor(user.locale).map(a=>{
    const current=connected.filter(c=>a.native?c.kind==="account"&&c.app===a.native:c.kind==="tool"&&c.app===a.id);
    const best=current.find(c=>c.capability.state==="available")??current.find(c=>c.capability.state==="needs_setup")??current[0];
    const capability:Capability=best?{...best.capability,action:{kind:"connectors",catalogId:a.id}}:{id:a.native?`app:${a.id}`:`tool:${a.id}`,state:"needs_setup",reason:"appNotConnected",action:{kind:"connectors",catalogId:a.id},params:{name:a.name}};
    return { id:a.id, kind:a.native?"native":"catalog", name:a.name, category:a.category, description:a.description, capability,
      method:a.native?"native":a.instanceUrl?"instance":a.auth==="oauth"&&a.oauthClient==="manual"?"manual_oauth":a.auth,
      connectionIds:current.map(c=>c.id) };
  });
}
export function registerAppsRoutes(api: Hono<Env>): void {
  const user = (c: Context<Env>) => c.get("user");
  api.get("/apps", (c) => {
    c.header("Cache-Control", "no-store");
    const apps = appsOf(user(c));
    return c.json({ apps, catalog: catalogOf(user(c), apps), marketplace: marketplaceOf(user(c),apps) } satisfies AppsView);
  });
  api.get("/apps/:appId", (c) => {
    c.header("Cache-Control", "no-store");
    const id = c.req.param("appId");
    const app = appsOf(user(c), (x) => x === id).find((a) => a.id === id);
    return app ? c.json({ app }) : c.json({ error: tr(user(c).locale, "That app is not connected.") }, 404);
  });
}
