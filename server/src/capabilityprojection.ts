/** Restored Lot D capability projection over FIN03 records. No legacy telephony engine or server cache. */
import type { Hono } from "hono";
import { tr } from "./i18n.js";
import {
  agentCapabilities, appCapability, computerCapability, devicesCapability, imagesCapability, memberAgentCapabilities, modelsCapability, optionCapability,
  pushServerCapability, suspendedCapability, toolCapability, videoCapability, voiceCapability,
  type AgentFacts, type Capability, type CapabilityProjection, type Loaded,
} from "./clientshared/capabilities.js";
import { OPTION_ROWS } from "./clientshared/optionscatalog.js";
import { computerState } from "./computer.js";
import { connectorAllowedFor } from "./connectorbots.js";
import { connectors } from "./connectors.js";
import { discord } from "./discord.js";
import { isOperator, suspended } from "./hosted.js";
import { imap } from "./imapwatch.js";
import { imageServiceFor, anyVideoApi } from "./mediakeys.js";
import { accounts as nativeAccounts } from "./native/accounts.js";
import { push } from "./push.js";
import { listDevices } from "./relay.js";
import { TOOL_GROUPS } from "./shared.js";
import { slack } from "./slack.js";
import { bots, type BotRecord, type UserRecord } from "./store.js";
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
  const tools = read(() => connectors.list(userId));
  const apps = read(() => nativeAccounts.list(userId));
  const images = read(() => !!imageServiceFor(userId));
  const video = read(() => ({ provider: anyVideoApi(userId) ? "configured" : null, higgsfield: !!higgsfieldFor(userId) }));
  const capabilities: Capability[] = [
    modelsCapability(models),
    computer.ok ? computerCapability(computer.value) : failed("computer"),
    devicesCapability(devices),
    voiceCapability(voice, false),
    { id: "telephony", state: "not_delivered", reason: "optNotDelivered", action: null },
    pushState.ok ? pushServerCapability(pushState.value) : failed("push"),
    images.ok ? imagesCapability(images.value) : failed("images"),
    video.ok ? videoCapability(video.value) : failed("video"),
    ...(tools.ok ? tools.value.map(toolCapability) : []),
    ...(apps.ok ? apps.value.map((a) => appCapability({ id: a.id, name: a.name, status: a.status, app: a.app })) : []),
  ];
  return {
    capabilities: suspended(userId) ? capabilities.map(suspendedCapability) : capabilities,
    models: models.ok ? models.value.map((m) => m.ref) : null,
    telephonyConnected: false,
    numbers: [],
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
    options: OPTION_ROWS.map((row) => { const cap = optionCapability(row, facts.capabilities, owner); return suspended(user.id) ? suspendedCapability(cap) : cap; }),
    agents: ownAgents(user.id).map((b) => ({ botId: b.id, capabilities: agentCapabilities(facts.capabilities, agentFactsOf(b, facts)).map(cap => suspended(user.id) ? suspendedCapability(cap) : cap) })),
  };
}

/** null: this person may not see the agent (the route answers 404). */
export async function agentProjection(user: Pick<UserRecord, "id">, botId: string, modelsOf: ModelsOf): Promise<CapabilityProjection | null> {
  const access = botAccess(user.id, botId);
  if (!access || !access.canView || access.bot.kind !== "agent" || access.bot.hidden) return null;
  // The agent's capabilities come from its OWNER's account (their models, tools, numbers), whoever looks.
  const facts = await accountFacts(access.bot.userId, modelsOf);
  const own = agentCapabilities(facts.capabilities, agentFactsOf(access.bot, facts)).map(cap => suspended(access.bot.userId) ? suspendedCapability(cap) : cap);
  return {
    scope: "agent", botId, viewer: access.owner ? "owner" : "member", computedAt: Date.now(),
    capabilities: access.owner ? own : memberAgentCapabilities(own), options: [], agents: [],
  };
}

// Read on every request: FIN03 does not yet expose the historical event tap.
// Authorization, revocation and account switching must not reuse a server-side cached projection.
export function registerCapabilityRoutes(api: Hono<Env>, modelsOf: ModelsOf): void {
  api.get("/capabilities", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await accountProjection(c.get("user"), modelsOf));
  });
  api.get("/bots/:id/capabilities", async (c) => {
    const user = c.get("user");
    c.header("Cache-Control", "no-store");
    const result = await agentProjection(user, c.req.param("id"), modelsOf);
    return result ? c.json(result) : c.json({ error: tr(user.locale, "That bot does not exist.") }, 404);
  });
}
