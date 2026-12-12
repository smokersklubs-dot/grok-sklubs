/**
 * The capability availability contract (docs/experience/ARCHITECTURE-ET-PARCOURS.md §7, BRIEF-REALISATION.md
 * « Disponibilité des capacités », docs/experience/MISE-EN-OEUVRE.md). One shape for « can I use this here, and if not,
 * why and what do I do? », shared by the server and the web app so every surface says the same thing.
 *
 * Six states, never collapsed into a grey button:
 *   available               it works now for this account.
 *   needs_setup             it exists, but something must be set up first (a key, an account, a sign-in, a device).
 *   not_allowed             it exists and is set up, but this person may not use it (role, owner-only, policy).
 *   temporarily_unavailable it should work, but does not right now (network lost, service down, quota reached, error).
 *   not_delivered           the product does not do it yet (work left to build) — never shown as an active command.
 *   not_supported           a limit of this device, browser, server configuration or provider; no setting fixes it here.
 *
 * Every non-available state carries a concrete `reason` (a code the interface words in the reader's language, with
 * `params` for names) and, when one exists, the `action` that resolves it (open the right settings section, the tool
 * catalogue, retry…). The functions below only read facts the app already has (the server's answers); they never guess
 * availability: an answer that could not be loaded is `temporarily_unavailable`, not `available`. The server stays the
 * judge of every permission — this contract explains, it does not grant.
 *
 * Self-contained (no imports): the web app's tests load it directly with Node's type stripping.
 */

export const CAPABILITY_STATES = ["available", "needs_setup", "not_allowed", "temporarily_unavailable", "not_delivered", "not_supported"] as const;
export type CapabilityState = (typeof CAPABILITY_STATES)[number];

/** The capabilities the shell, Accueil and Applications show. A connected tool is `tool:<id>`, a built-in app account `app:<id>`. */
export type CapabilityId =
  | "models" | "computer" | "devices" | "voice" | "telephony" | "push" | "images" | "video" | "network"
  | "tools" | `channel:${string}` | `tool:${string}` | `app:${string}` | `opt:${string}`;

/** Why it is not available (or how it is available), as a code: the web app words it (`cap.reason.<code>`). */
export type CapabilityReason =
  | "ready" | "offline" | "loadFailed"
  | "noModel" | "modelsDemoOnly"
  | "computerNone" | "computerReady" | "computerAsleep"
  | "devicesNone" | "devicesOffline" | "devicesReady"
  | "voiceServer" | "voiceBrowser" | "voiceNone"
  | "telephonyNotConnected" | "telephonyNoNumber" | "telephonyReady"
  | "pushUnsupported" | "pushHomeScreen" | "pushDenied" | "pushNoKey" | "pushOff" | "pushOn"
  | "imagesOff" | "imagesOn" | "videoOff" | "videoOn"
  | "toolSignIn" | "toolError" | "toolConnecting" | "toolReady" | "toolKey"
  | "appSignIn" | "appReady"
  | "ownerOnly"
  // Lot D: the server's projection (account, agent, options of the catalogue).
  | "suspended" | "serverOwnerOnly" | "sharedHidden"
  | "agentModelMissing" | "agentModelReady"
  | "agentComputerOwn" | "agentComputerShared" | "agentFamilyOff"
  | "agentToolsAllowed" | "agentToolsNone"
  | "agentTelNumber" | "agentTelAssign" | "agentTelConnect"
  | "channelReady" | "channelNone" | "channelOffline"
  | "agentToolUnticked"
  | "optReady" | "optPartial" | "optNotDelivered" | "optExternal" | "optDepends"
  | "appNotConnected" | "channelNoAgent" | "triggerReady";

/**
 * What resolves it. `settings`: a section of Réglages; `connectors`: the tool catalogue (one tool when `catalogId`);
 * `retry`: load again; `agentSettings`: a tab of the agent's advanced settings; `app`: an app's page in Applications.
 */
export type CapabilityAction =
  | { kind: "settings"; section: "models" | "computer" | "devices" | "voice" | "telephony" | "notifications" | "connectors" | "keys" | "subscription" }
  | { kind: "connectors"; catalogId?: string }
  | { kind: "retry" }
  | { kind: "agentSettings"; tab: "general" | "channels" | "telegram" | "localTools" | "reach" }
  | { kind: "app"; app: string };

export interface Capability {
  id: CapabilityId;
  state: CapabilityState;
  reason: CapabilityReason;
  /** Names to put in the reason's words (a tool's name, a count). Data, not translated. */
  params?: Record<string, string | number>;
  action: CapabilityAction | null;
}

const cap = (id: CapabilityId, state: CapabilityState, reason: CapabilityReason, action: CapabilityAction | null = null, params?: Capability["params"]): Capability =>
  params ? { id, state, reason, action, params } : { id, state, reason, action };

/** A loaded answer, an answer that failed, or not asked yet. */
export type Loaded<T> = { ok: true; value: T } | { ok: false } | null;

/** Any capability while the browser has lost the server: it may come back by itself. */
export function offline(id: CapabilityId): Capability {
  return cap(id, "temporarily_unavailable", "offline", null);
}

/** Models (GET /api/models): at least one model that is not the demo one. */
export function modelsCapability(models: Loaded<{ ref: string }[]>): Capability {
  if (!models) return cap("models", "temporarily_unavailable", "loadFailed", { kind: "retry" });
  if (!models.ok) return cap("models", "temporarily_unavailable", "loadFailed", { kind: "retry" });
  const real = models.value.filter((m) => !m.ref.startsWith("demo:"));
  if (real.length) return cap("models", "available", "ready", { kind: "settings", section: "models" }, { n: real.length });
  return cap("models", "needs_setup", models.value.length ? "modelsDemoOnly" : "noModel", { kind: "settings", section: "models" });
}

/** The bots' computers (ComputerState): none installed on this server is a server limit, not a setting. */
export function computerCapability(computer: { kind: "linux" | "browser" | "none"; desktops: { open: boolean }[] } | null): Capability {
  if (!computer) return cap("computer", "temporarily_unavailable", "loadFailed", { kind: "retry" });
  if (computer.kind === "none") return cap("computer", "not_supported", "computerNone", null);
  const on = computer.desktops.filter((d) => d.open).length;
  return on > 0
    ? cap("computer", "available", "computerReady", { kind: "settings", section: "computer" }, { n: on })
    : cap("computer", "available", "computerAsleep", { kind: "settings", section: "computer" });
}

/** The user's own computers linked with the desktop app (RelayDevice[]). */
export function devicesCapability(devices: Loaded<{ status: "online" | "offline" | "paused" }[]>): Capability {
  if (!devices || !devices.ok) return cap("devices", "temporarily_unavailable", "loadFailed", { kind: "retry" });
  if (!devices.value.length) return cap("devices", "needs_setup", "devicesNone", { kind: "settings", section: "devices" });
  const online = devices.value.filter((d) => d.status === "online").length;
  return online
    ? cap("devices", "available", "devicesReady", { kind: "settings", section: "devices" }, { n: online })
    : cap("devices", "temporarily_unavailable", "devicesOffline", { kind: "settings", section: "devices" }, { n: devices.value.length });
}

/** Voice and calls (GET /api/voice status): the server's speech services, else the browser's own speech, else nothing. */
export function voiceCapability(status: Loaded<{ mode: "server" | "browser" }>, browserSpeech: boolean): Capability {
  if (!status || !status.ok) return cap("voice", "temporarily_unavailable", "loadFailed", { kind: "retry" });
  if (status.value.mode === "server") return cap("voice", "available", "voiceServer", { kind: "settings", section: "voice" });
  if (browserSpeech) return cap("voice", "available", "voiceBrowser", { kind: "settings", section: "voice" });
  return cap("voice", "needs_setup", "voiceNone", { kind: "settings", section: "voice" });
}

/** Telephony (GET /api/telephony): a Twilio account, then a number given to a bot. 403: not this person's to use. */
export function telephonyCapability(view: Loaded<{ twilio: { connected: boolean }; numbers: unknown[]; whatsapp?: { connected?: boolean } }> | { forbidden: true }): Capability {
  if (view && "forbidden" in view) return cap("telephony", "not_allowed", "ownerOnly", null);
  if (!view || !view.ok) return cap("telephony", "temporarily_unavailable", "loadFailed", { kind: "retry" });
  const v = view.value;
  if (!v.twilio.connected && !v.whatsapp?.connected) return cap("telephony", "needs_setup", "telephonyNotConnected", { kind: "settings", section: "telephony" });
  if (v.twilio.connected && !v.numbers.length && !v.whatsapp?.connected) return cap("telephony", "needs_setup", "telephonyNoNumber", { kind: "settings", section: "telephony" });
  return cap("telephony", "available", "telephonyReady", { kind: "settings", section: "telephony" }, { n: v.numbers.length });
}

/**
 * Push notifications on this device: the browser's support first (a device limit), then the server's key, then
 * whether this device is subscribed. `support` is lib/push.ts pushSupport().
 */
export function pushCapability(support: "ok" | "unsupported" | "ios-home-screen" | "denied", server: Loaded<{ publicKey: string }>, subscribedHere: boolean): Capability {
  if (support === "unsupported") return cap("push", "not_supported", "pushUnsupported", null);
  if (support === "ios-home-screen") return cap("push", "needs_setup", "pushHomeScreen", null);
  if (support === "denied") return cap("push", "not_allowed", "pushDenied", null);
  if (!server || !server.ok) return cap("push", "temporarily_unavailable", "loadFailed", { kind: "retry" });
  if (!server.value.publicKey) return cap("push", "not_supported", "pushNoKey", null);
  return subscribedHere
    ? cap("push", "available", "pushOn", { kind: "settings", section: "notifications" })
    : cap("push", "needs_setup", "pushOff", { kind: "settings", section: "notifications" });
}

/** Images and video (the server's boot answer): off means no provider set up on this server. */
export function imagesCapability(on: boolean): Capability {
  return on ? cap("images", "available", "imagesOn", null) : cap("images", "needs_setup", "imagesOff", { kind: "settings", section: "keys" });
}
export function videoCapability(video: { provider: string | null; higgsfield: boolean }): Capability {
  return video.provider || video.higgsfield ? cap("video", "available", "videoOn", null) : cap("video", "needs_setup", "videoOff", { kind: "connectors" });
}

/** A connected tool (Connector): its own status, worded; the catalogue opens on it. */
export function toolCapability(c: { id: string; name: string; status: "ready" | "error" | "connecting" | "needs_auth"; errorStatus?: number }): Capability {
  const id = `tool:${c.id}` as const;
  const params = { name: c.name };
  if (c.status === "ready") return cap(id, "available", "toolReady", { kind: "connectors" }, params);
  if (c.status === "needs_auth") return cap(id, "needs_setup", "toolSignIn", { kind: "connectors" }, params);
  if (c.status === "connecting") return cap(id, "temporarily_unavailable", "toolConnecting", null, params);
  // 401 / 403: the key or the sign-in was refused — a setting to fix; anything else: the service failed for now.
  if (c.errorStatus === 401 || c.errorStatus === 403) return cap(id, "needs_setup", "toolKey", { kind: "connectors" }, params);
  return cap(id, "temporarily_unavailable", "toolError", { kind: "connectors" }, params);
}

/** A signed-in built-in app account (NativeAccount: Gmail, Outlook, Slack…). */
export function appCapability(a: { id: string; name: string; status: "ready" | "needs_auth"; app?: string }): Capability {
  const id = `app:${a.id}` as const;
  const params: Record<string, string> = a.app ? { name: a.name, app: a.app } : { name: a.name };
  return a.status === "ready"
    ? cap(id, "available", "appReady", { kind: "connectors" }, params)
    : cap(id, "needs_setup", "appSignIn", { kind: "connectors" }, params);
}

/** The order to list capabilities by: what needs the person first, what works last. */
export const STATE_ORDER: Record<CapabilityState, number> = { needs_setup: 0, temporarily_unavailable: 1, not_allowed: 2, not_supported: 3, not_delivered: 4, available: 5 };
export function sortCapabilities<T extends Capability>(list: T[]): T[] {
  return [...list].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
}
/** Whether a capability asks something of the person (a setup to do, a failure to look at). */
export const needsAttention = (c: Capability): boolean => c.state === "needs_setup" || c.state === "temporarily_unavailable";

// ── Lot D: the projection computed by the server ─────────────────────────────────────────────────────────────────────
// GET /api/capabilities (the account) and GET /api/bots/:id/capabilities (one agent) answer a CapabilityProjection
// (server/src/capabilityprojection.ts). The functions below are the rules it applies, kept pure so both the server's
// tests and the web app's tests read them. The web app adds only what the server cannot know: this device's limits
// (push support, the browser's own speech) and a lost connection.

export interface CapabilityProjection {
  scope: "account" | "agent";
  /** The agent, for `scope: "agent"`. */
  botId: string | null;
  /** "member": a workspace member looking at someone else's shared agent — only what their role lets them see. */
  viewer: "owner" | "member";
  computedAt: number;
  capabilities: Capability[];
  /** The 142 rows of docs/experience/OPTIONS-INTERFACE.csv as capabilities `opt:<row id>` (account scope only). */
  options: Capability[];
  /** Account scope: each of the account's own agents, in short (what the Agents page shows on each card). */
  agents: { botId: string; capabilities: Capability[] }[];
}

/** Push on the server's side: its key, then how many devices of this account receive notifications. */
export function pushServerCapability(s: { publicKey: string; devices: number }): Capability {
  if (!s.publicKey) return cap("push", "not_supported", "pushNoKey", null);
  return s.devices > 0
    ? cap("push", "available", "pushOn", { kind: "settings", section: "notifications" }, { n: s.devices })
    : cap("push", "needs_setup", "pushOff", { kind: "settings", section: "notifications" });
}

/** This device's push limits over the server's answer (lib/push.ts pushSupport(), and whether this device is subscribed). */
export function refinePush(server: Capability, support: "ok" | "unsupported" | "ios-home-screen" | "denied", subscribedHere: boolean): Capability {
  if (support === "unsupported") return cap("push", "not_supported", "pushUnsupported", null);
  if (support === "ios-home-screen") return cap("push", "needs_setup", "pushHomeScreen", null);
  if (support === "denied") return cap("push", "not_allowed", "pushDenied", null);
  if (server.state !== "available" && server.reason !== "pushOff") return server;
  return subscribedHere
    ? cap("push", "available", "pushOn", { kind: "settings", section: "notifications" })
    : cap("push", "needs_setup", "pushOff", { kind: "settings", section: "notifications" });
}

/** The server has no speech services: this browser's own speech, when it has it, still makes voice available. */
export function refineVoice(server: Capability, browserSpeech: boolean): Capability {
  return server.reason === "voiceNone" && browserSpeech ? cap("voice", "available", "voiceBrowser", { kind: "settings", section: "voice" }) : server;
}

/** A suspended hosted account (hosted.ts): nothing runs until the subscription is settled — its own words, never « available ». */
export function suspendedCapability(c: Capability): Capability {
  return cap(c.id, "not_allowed", "suspended", { kind: "settings", section: "subscription" }, c.params);
}

// ── One agent ────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface AgentFacts {
  /** The agent's model ref ("" = the account's default). */
  model: string;
  /** The refs of the models this account may use (null: the list could not be read). */
  models: string[] | null;
  computerMode: string;
  disabledTools: string[];
  /** How many tool families exist (server shared.ts TOOL_GROUPS). */
  families: number;
  telephony: { connected: boolean; number: string | null };
  channels: { telegram: string | null; slack: boolean; discord: { connected: boolean; online: boolean }; email: boolean };
  /** Connected tools (MCP) with whether this agent may use them (connectorbots.ts). */
  tools: { capability: Capability; allowed: boolean }[];
  /** Signed-in app accounts (Gmail, Outlook, Slack…): every agent of the account may use them, unless its « apps » family is off. */
  apps: Capability[];
}

/** A capability the account has, as this agent gets it: switched off when its tool family is off for this agent. */
function forAgent(c: Capability | undefined, id: CapabilityId, family: string | null, f: AgentFacts): Capability {
  const base = c ?? cap(id, "temporarily_unavailable", "loadFailed", { kind: "retry" });
  if (family && f.disabledTools.includes(family) && base.state !== "not_supported") return cap(base.id, "not_allowed", "agentFamilyOff", { kind: "agentSettings", tab: "general" }, { ...base.params, family });
  return base;
}

/**
 * Everything one agent can use, for its owner: its model, its computer, its tool families, its phone number, its channels,
 * the connected tools and app accounts it may use, voice, images and video. `account` is the account's own projection.
 */
export function agentCapabilities(account: Capability[], f: AgentFacts): Capability[] {
  const by = (id: CapabilityId) => account.find((c) => c.id === id);
  const out: Capability[] = [];
  // Model: the agent's own when the account can use it; else the account's state (no model at all, or not read).
  const models = by("models");
  if (f.models === null || !models || models.state !== "available") out.push(models ?? cap("models", "temporarily_unavailable", "loadFailed", { kind: "retry" }));
  else if (f.model && !f.models.includes(f.model)) out.push(cap("models", "needs_setup", "agentModelMissing", { kind: "agentSettings", tab: "general" }, { model: f.model }));
  else out.push(cap("models", "available", "agentModelReady", { kind: "agentSettings", tab: "general" }, { model: f.model }));
  const computer = forAgent(by("computer"), "computer", "computer", f);
  out.push(computer.state === "available" ? cap("computer", "available", f.computerMode === "shared" ? "agentComputerShared" : "agentComputerOwn", { kind: "agentSettings", tab: "general" }) : computer);
  const allowed = Math.max(0, f.families - f.disabledTools.length);
  out.push(allowed > 0
    ? cap("tools", "available", "agentToolsAllowed", { kind: "agentSettings", tab: "general" }, { n: allowed, total: f.families })
    : cap("tools", "not_allowed", "agentToolsNone", { kind: "agentSettings", tab: "general" }, { n: 0, total: f.families }));
  const tel = by("telephony");
  if (tel && (tel.state === "not_allowed" || tel.state === "temporarily_unavailable" || tel.state === "not_delivered" || tel.state === "not_supported")) out.push(tel);
  else if (f.telephony.number) out.push(cap("telephony", "available", "agentTelNumber", { kind: "settings", section: "telephony" }, { number: f.telephony.number }));
  else out.push(cap("telephony", "needs_setup", f.telephony.connected ? "agentTelAssign" : "agentTelConnect", { kind: "settings", section: "telephony" }));
  const ch = f.channels;
  const channel = (name: string, tab: "telegram" | "channels", on: boolean, online = true, handle?: string): Capability => {
    const id = `channel:${name.toLowerCase().replace(/[^a-z]/g, "")}` as const;
    const params: Record<string, string> = handle ? { name, handle } : { name };
    if (!on) return cap(id, "needs_setup", "channelNone", { kind: "agentSettings", tab }, params);
    return online ? cap(id, "available", "channelReady", { kind: "agentSettings", tab }, params) : cap(id, "temporarily_unavailable", "channelOffline", { kind: "agentSettings", tab }, params);
  };
  out.push(channel("Telegram", "telegram", !!ch.telegram, true, ch.telegram ? `@${ch.telegram}` : undefined), channel("Slack", "channels", ch.slack),
    channel("Discord", "channels", ch.discord.connected, ch.discord.online), channel("E-mail", "channels", ch.email));
  for (const t of f.tools) {
    const c = forAgent(t.capability, t.capability.id, "apps", f);
    out.push(c.state !== "not_allowed" && !t.allowed ? cap(c.id, "not_allowed", "agentToolUnticked", { kind: "connectors" }, c.params) : c);
  }
  for (const a of f.apps) out.push(forAgent(a, a.id, "apps", f));
  out.push(forAgent(by("voice"), "voice", null, f), forAgent(by("images"), "images", "images", f), forAgent(by("video"), "video", "video", f));
  return out;
}

/**
 * Someone else's agent shared with a workspace member: what it can do in general (model, computer, tool families), never
 * the owner's accounts, numbers or channels — those say so (« réservé au propriétaire »), with no action to run.
 */
export function memberAgentCapabilities(own: Capability[]): Capability[] {
  const keep = new Set<CapabilityId>(["models", "computer", "tools"]);
  return [
    ...own.filter((c) => keep.has(c.id)).map((c) => ({ ...c, action: null })),
    cap("telephony", "not_allowed", "sharedHidden", null),
    cap("channel:telegram", "not_allowed", "sharedHidden", null, { name: "Telegram" }),
  ];
}

// ── The options of the catalogue (docs/experience/OPTIONS-INTERFACE.csv) ────────────────────────────────────────────
/** built: done and checked in the code; partial: done in part (the CSV's limit says what is missing); todo: not built yet; external: a provider's or the deployment's limit. */
export type OptionDelivery = "built" | "partial" | "todo" | "external";
/** What a built option needs from the account before it works (a model, a computer, an app account…). */
export type OptionDependency = "models" | "computer" | "devices" | "voice" | "images" | "video" | "push" | "mail" | "calendar" | "drive" | "slack" | "github";
export type OptionDestination = "home" | "conversations" | "missions" | "creations" | "knowledge" | "agents" | "apps" | "settings";
export interface OptionRow {
  id: string;
  destination: OptionDestination;
  delivery: OptionDelivery;
  dep: OptionDependency | null;
  /** Server administration (backups, migrations, updates…): the server's owner only. */
  admin: boolean;
}

const APP_OF: Partial<Record<OptionDependency, string[]>> = { mail: ["gmail", "outlook"], calendar: ["gcalendar", "outlook"], drive: ["gdrive"], slack: ["slack"] };

/** What a dependency is worth for this account: the capability itself, or an app account / tool of that kind. */
export function dependencyState(dep: OptionDependency, caps: Capability[]): CapabilityState {
  const apps = APP_OF[dep];
  const pick = (mine: Capability[]): CapabilityState => (mine.some((c) => c.state === "available") ? "available" : mine.length ? mine[0].state : "needs_setup");
  if (apps) return pick(caps.filter((c) => c.id.startsWith("app:") && apps.includes(String(c.params?.app ?? ""))));
  if (dep === "github") return pick(caps.filter((c) => c.id.startsWith("tool:") && /github/i.test(String(c.params?.name ?? ""))));
  return caps.find((c) => c.id === dep)?.state ?? "temporarily_unavailable";
}

/**
 * One row of the catalogue for this account. Not built: « non livrée », never an active command. A provider's or the
 * deployment's limit: « non prise en charge ». Server administration for anyone but the server's owner: « non autorisée ».
 * Built: available when what it needs is there, else the state of what it needs (with the place that sets it up).
 */
export function optionCapability(row: OptionRow, caps: Capability[], serverOwner: boolean): Capability {
  const id = `opt:${row.id}` as const;
  const params = { destination: row.destination };
  if (row.delivery === "todo") return cap(id, "not_delivered", "optNotDelivered", null, params);
  if (row.delivery === "external") return cap(id, "not_supported", "optExternal", null, params);
  if (row.admin && !serverOwner) return cap(id, "not_allowed", "serverOwnerOnly", null, params);
  if (row.dep) {
    const state = dependencyState(row.dep, caps);
    if (state !== "available") {
      const base = caps.find((c) => c.id === row.dep);
      const action: CapabilityAction | null = base?.action ?? (APP_OF[row.dep] || row.dep === "github" ? { kind: "connectors" } : null);
      return cap(id, state, "optDepends", action, { ...params, dep: row.dep });
    }
  }
  return cap(id, "available", row.delivery === "partial" ? "optPartial" : "optReady", null, params);
}

/** How many capabilities are in each state (the summary Applications shows). */
export function countStates(list: Capability[]): Record<CapabilityState, number> {
  const out = Object.fromEntries(CAPABILITY_STATES.map((s) => [s, 0])) as Record<CapabilityState, number>;
  for (const c of list) out[c.state]++;
  return out;
}
