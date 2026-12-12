/**
 * Refonte, lot D — the capability projection computed by the server (docs/experience/ARCHITECTURE-ET-PARCOURS.md §7 « À
 * terme, l'interface doit recevoir une projection des capacités effectivement autorisées pour le compte et l'agent »;
 * docs/experience/MISE-EN-OEUVRE.md « Lot D »). One answer per account and one per agent, in the shared contract's words
 * (clientshared/capabilities.ts): every capability with its state, reason, params and action.
 *
 *   GET /api/capabilities             { scope: "account", capabilities, options (the 142 rows of the CSV), agents }
 *   GET /api/bots/:id/capabilities    { scope: "agent", viewer: "owner" | "member", capabilities }
 *                                     404 for someone who may not see the agent (its existence is never confirmed)
 *
 * Facts are read here, on the server, from the account's own records (models, computers, linked devices, voice, push,
 * telephony, tools, app accounts, channels…): nothing is guessed. A fact that fails to be read is « temporarily
 * unavailable », never « available ». A suspended hosted account sees every capability « not allowed » with the way out.
 * A workspace member looking at someone else's agent gets the agent's general capabilities, never the owner's accounts,
 * numbers or channels. The answer explains: every action stays checked by its own route.
 *
 * Cache: 15 seconds per account (and per agent and viewer), dropped at once when something relevant changes — an event
 * that says so on the account's stream (tools, app accounts, computers, linked devices, health, the roster, workspaces…),
 * or a request that changes keys, telephony, push, voice, channels, an agent's settings… (`capabilityInvalidation`). Each
 * drop tells the web app with a `{ type: "capabilities" }` event (debounced), and it reads the projection again.
 */
import type { Context, Hono, Next } from "hono";
import { emit, tapEvents } from "./bus.js";
import { tr } from "./i18n.js";
import {
  agentCapabilities, appCapability, computerCapability, devicesCapability, imagesCapability, memberAgentCapabilities, modelsCapability, optionCapability,
  pushServerCapability, suspendedCapability, telephonyCapability, toolCapability, videoCapability, voiceCapability,
  type AgentFacts, type Capability, type CapabilityProjection, type Loaded,
} from "./clientshared/capabilities.js";
import { OPTION_ROWS } from "./clientshared/optionscatalog.js";
import { computerState } from "./computer.js";
import { connectorAllowedFor } from "./connectorbots.js";
import { connectors } from "./connectors.js";
import { discord } from "./discord.js";
import { isOperator, suspended } from "./hosted.js";
import { imap } from "./imapwatch.js";
import { imageServiceFor } from "./mediakeys.js";
import { accounts as nativeAccounts } from "./native/accounts.js";
import { push } from "./push.js";
import { listDevices } from "./relay.js";
import { TOOL_GROUPS, type ServerEvent } from "./shared.js";
import { slack } from "./slack.js";
import { bots, type BotRecord, type UserRecord } from "./store.js";
import { phoneNumbers } from "./telephony/phonestore.js";
import { twilioView } from "./telephony/twilio.js";
import { whatsappView } from "./telephony/whatsapp.js";
import { videoService } from "./video.js";
import { voiceStatus } from "./voice/providers.js";
import { botAccess } from "./workspaces.js";
import { higgsfieldFor } from "./agent/tools-media.js";

type Env = { Variables: { user: UserRecord } };
/** The models this account may use (routes.ts availableModels): injected, it lives with the /models route. */
export type ModelsOf = (userId: string) => Promise<{ ref: string }[]>;

type Got<T> = Exclude<Loaded<T>, null>;
const read = <T>(fn: () => T): Got<T> => { try { return { ok: true, value: fn() }; } catch (e) { console.error("[capabilities]", (e as Error).message); return { ok: false }; } };
const readAsync = async <T>(fn: () => Promise<T>): Promise<Got<T>> => { try { return { ok: true, value: await fn() }; } catch (e) { console.error("[capabilities]", (e as Error).message); return { ok: false }; } };
const failed = (id: Capability["id"]): Capability => ({ id, state: "temporarily_unavailable", reason: "loadFailed", action: { kind: "retry" } });

interface AccountFacts { capabilities: Capability[]; models: string[] | null; telephonyConnected: boolean; numbers: { botId: string | null; number: string }[] }

/** Every capability of the account, from its own records. */
export async function accountFacts(userId: string, modelsOf: ModelsOf): Promise<AccountFacts> {
  const models = await readAsync(() => modelsOf(userId));
  const computer = read(() => computerState(userId));
  const devices = read(() => listDevices(userId));
  const voice = read(() => voiceStatus(userId));
  const pushState = read(() => ({ publicKey: push.state(userId).publicKey, devices: push.devices(userId).filter((d) => d.enabled).length }));
  const tel = read(() => ({ twilio: twilioView(userId), numbers: phoneNumbers.list(userId), whatsapp: whatsappView(userId) }));
  const tools = read(() => connectors.list(userId));
  const apps = read(() => nativeAccounts.list(userId));
  const images = read(() => !!imageServiceFor(userId));
  const video = read(() => ({ provider: videoService()?.id ?? null, higgsfield: !!higgsfieldFor(userId) }));
  const capabilities: Capability[] = [
    modelsCapability(models),
    computer.ok ? computerCapability(computer.value) : failed("computer"),
    devicesCapability(devices),
    voiceCapability(voice, false),
    telephonyCapability(tel),
    pushState.ok ? pushServerCapability(pushState.value) : failed("push"),
    images.ok ? imagesCapability(images.value) : failed("images"),
    video.ok ? videoCapability(video.value) : failed("video"),
    ...(tools.ok ? tools.value.map(toolCapability) : []),
    ...(apps.ok ? apps.value.map((a) => appCapability({ id: a.id, name: a.name, status: a.status, app: a.app })) : []),
  ];
  return {
    capabilities: suspended(userId) ? capabilities.map(suspendedCapability) : capabilities,
    models: models.ok ? models.value.map((m) => m.ref) : null,
    telephonyConnected: tel.ok && (tel.value.twilio.connected || tel.value.whatsapp.connected),
    numbers: tel.ok ? tel.value.numbers.map((n) => ({ botId: n.botId, number: n.number })) : [],
  };
}

/** What one agent gets from its account (its owner's view). */
export function agentFactsOf(bot: BotRecord, account: AccountFacts): AgentFacts {
  const status = <T>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
  const tools = account.capabilities.filter((c) => c.id.startsWith("tool:"));
  return {
    model: bot.model ?? "",
    models: account.models,
    computerMode: bot.computerMode ?? "own",
    disabledTools: bot.disabledTools ?? [],
    families: TOOL_GROUPS.length,
    telephony: { connected: account.telephonyConnected, number: account.numbers.find((n) => n.botId === bot.id)?.number ?? null },
    channels: {
      telegram: bot.telegram ?? null,
      slack: status(() => slack.status(bot).connected, false),
      discord: status(() => { const d = discord.status(bot); return { connected: d.connected, online: d.online }; }, { connected: false, online: false }),
      email: status(() => imap.status(bot).connected, false),
    },
    tools: tools.map((c) => ({ capability: c, allowed: connectorAllowedFor(c.id.slice(5), bot.id) })),
    apps: account.capabilities.filter((c) => c.id.startsWith("app:")),
  };
}

const ownAgents = (userId: string) => bots.list(userId).filter((b) => b.kind === "agent" && !b.hidden);
const serverOwner = (userId: string) => isOperator(userId);

export async function accountProjection(user: Pick<UserRecord, "id">, modelsOf: ModelsOf): Promise<CapabilityProjection> {
  const facts = await accountFacts(user.id, modelsOf);
  const owner = serverOwner(user.id);
  return {
    scope: "account", botId: null, viewer: "owner", computedAt: Date.now(),
    capabilities: facts.capabilities,
    options: OPTION_ROWS.map((row) => optionCapability(row, facts.capabilities, owner)),
    agents: ownAgents(user.id).map((b) => ({ botId: b.id, capabilities: agentCapabilities(facts.capabilities, agentFactsOf(b, facts)) })),
  };
}

/** null: this person may not see the agent (the route answers 404). */
export async function agentProjection(user: Pick<UserRecord, "id">, botId: string, modelsOf: ModelsOf): Promise<CapabilityProjection | null> {
  const access = botAccess(user.id, botId);
  if (!access || !access.canView || access.bot.kind !== "agent" || access.bot.hidden) return null;
  // The agent's capabilities come from its OWNER's account (their models, tools, numbers), whoever looks.
  const facts = await accountFacts(access.bot.userId, modelsOf);
  const own = agentCapabilities(facts.capabilities, agentFactsOf(access.bot, facts));
  return {
    scope: "agent", botId, viewer: access.owner ? "owner" : "member", computedAt: Date.now(),
    capabilities: access.owner ? own : memberAgentCapabilities(own), options: [], agents: [],
  };
}

// ── Cache and invalidation ───────────────────────────────────────────────────────────────────────────────────────────
export const CACHE_MS = 15_000;
interface Entry { at: number; owner: string; value: Promise<CapabilityProjection | null> }
const cache = new Map<string, Entry>();
const notifyTimers = new Map<string, ReturnType<typeof setTimeout>>();
let computedCount = 0;
/** How many projections were computed (not served from the cache) since the start: for the tests. */
export const projectionsComputed = () => computedCount;

function cached(key: string, owner: string, make: () => Promise<CapabilityProjection | null>): Promise<CapabilityProjection | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  computedCount++;
  const value = make();
  cache.set(key, { at: Date.now(), owner, value });
  value.catch(() => cache.delete(key));
  if (cache.size > 2000) for (const [k, e] of cache) if (Date.now() - e.at >= CACHE_MS) cache.delete(k);
  return value;
}

/**
 * Something about this account changed: its projections (and those of its agents seen by workspace members) are read
 * again on the next request, and the web app is told — once, a moment later, however many changes came together.
 */
export function invalidateCapabilities(userId: string): void {
  for (const [k, e] of cache) if (e.owner === userId || k.startsWith(`${userId}|`)) cache.delete(k);
  if (notifyTimers.has(userId)) return;
  const timer = setTimeout(() => { notifyTimers.delete(userId); emit(userId, { type: "capabilities" }); }, 250);
  timer.unref?.();
  notifyTimers.set(userId, timer);
}

/** The account's events that change what it can use (never the frequent ones: messages, live state, usage). */
export const INVALIDATING_EVENTS = new Set<ServerEvent["type"]>(["connectors", "native", "computer", "relay", "health", "roster", "workspaces", "apiConnectors", "pauses", "localtools", "reach"]);

/**
 * Requests that change something a capability reads: keys and providers, telephony, push, voice, app accounts and tools,
 * linked devices, computers, subscriptions, workspaces, an agent's settings and channels. Matched on the path without /api.
 */
export const INVALIDATING_PATH = /^\/(telephony|push|workspaces|native|connectors|api-providers|voice|relay|openrouter|computer|monservice|media-keys|local-tools|connect-subscription|billing|model-groups|freellmapi|phone|bots\/?$|bots\/[^/]+(\/(channels|telegram|provider-keys|network|engine|voice|reach|local-tools|computer)(\/.*)?)?$)/;

export function isInvalidating(method: string, path: string): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  return INVALIDATING_PATH.test(path.replace(/^\/api(?=\/)/, ""));
}

export function registerCapabilityRoutes(api: Hono<Env>, modelsOf: ModelsOf): void {
  tapEvents((userId, e) => { if (INVALIDATING_EVENTS.has(e.type)) invalidateCapabilities(userId); });
  // After a change that succeeded, the account's projection is read again (registered before the routes it watches).
  // Only the requests that change something wait for their answer here; every other one goes straight on (no extra step).
  api.use("*", (c: Context<Env>, next: Next) => {
    if (!isInvalidating(c.req.method, c.req.path)) return next();
    return next().then(() => {
      const user = c.get("user");
      if (user && c.res.status < 400) invalidateCapabilities(user.id);
    });
  });
  api.get("/capabilities", async (c) => {
    const user = c.get("user");
    c.header("Cache-Control", "no-store");
    return c.json(await cached(`${user.id}|`, user.id, () => accountProjection(user, modelsOf)));
  });
  api.get("/bots/:id/capabilities", async (c) => {
    const user = c.get("user");
    c.header("Cache-Control", "no-store");
    const botId = c.req.param("id");
    const owner = bots.byId(botId)?.userId ?? user.id;
    const p = await cached(`${user.id}|${botId}`, owner, () => agentProjection(user, botId, modelsOf));
    return p ? c.json(p) : c.json({ error: tr(user.locale, "That bot does not exist.") }, 404);
  });
}
