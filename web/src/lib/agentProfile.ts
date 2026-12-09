/**
 * An agent's profile (refonte lot C, docs/experience/BRIEF-REALISATION.md « Personnages »: « séparer nom, apparence,
 * rôle, voix, fournisseur et statut ; un changement de modèle ne modifie pas l'identité »). The rules the page follows,
 * kept pure so they can be tested (web/scripts/agent-profile.test.mjs):
 *  - each section saves only its own fields: the Cerveau section can never send a name, a look or a role;
 *  - the operational state (working, waiting, error, paused, idle) comes from the work, never from the companion's mood;
 *  - the state of each capability of this agent (computer, tools, telephone number, channels) in the capability
 *    contract's words, with the action that fixes it;
 *  - whether the night shift holds this agent's heavy work.
 */
import type { CapabilityState } from "../../../server/src/clientshared/capabilities";
import type { Bot, CommandState, Live } from "../types";

export const PROFILE_SECTIONS = ["identity", "voice", "brain", "capabilities", "limits", "activity", "memory"] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

/** The fields each editable section owns. Identity: who the agent is. Brain: what it thinks with. Limits: how far it may go. */
export const SECTION_FIELDS = {
  identity: ["name", "label", "description", "instructions", "shape", "color", "character"],
  brain: ["model", "effort"],
  limits: ["autonomy"],
} as const satisfies Record<string, readonly (keyof Bot)[]>;
export type EditableSection = keyof typeof SECTION_FIELDS;

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (a && b && typeof a === "object" && typeof b === "object") {
    const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => x[k] === y[k]);
  }
  return false;
};

/**
 * The PATCH body of one section: only its own fields, and only those that changed. A draft that also holds other fields
 * (a name typed in Identité, then the model changed in Cerveau) sends nothing of them from another section.
 */
export function sectionPatch(section: EditableSection, draft: Partial<Bot>, bot: Bot): Partial<Bot> {
  const out: Record<string, unknown> = {};
  for (const k of SECTION_FIELDS[section]) {
    if (!(k in draft)) continue;
    const v = draft[k as keyof Bot];
    if (!same(v, bot[k as keyof Bot])) out[k] = typeof v === "string" && k !== "instructions" ? v.trim() : v;
  }
  return out as Partial<Bot>;
}

/** The identity of an agent as the profile shows it — what a model change must leave as it is. */
export const identityOf = (b: Pick<Bot, "name" | "label" | "description" | "shape" | "color" | "character">) =>
  ({ name: b.name, label: b.label, description: b.description, shape: b.shape, color: b.color, character: b.character });

// ── Operational state ────────────────────────────────────────────────────────────────────────────────────────────────
export const OPERATIONAL: Record<CommandState, { icon: "bolt" | "hand" | "alert" | "pause" | "moon"; tone: "ok" | "warn" | "danger" | "info" | "neutral" }> = {
  working: { icon: "bolt", tone: "info" }, waiting: { icon: "hand", tone: "warn" }, error: { icon: "alert", tone: "danger" }, paused: { icon: "pause", tone: "neutral" }, idle: { icon: "moon", tone: "neutral" },
};
/**
 * Where the agent's work is: the command card's state when it was read, else from the bot itself — paused, waiting for
 * an answer, working, or idle. Never from the expression of its companion.
 */
export function operationalState(o: { cardState?: CommandState | null; pause?: Bot["pause"]; live?: Pick<Live, "running" | "awaiting"> | null }): CommandState {
  if (o.cardState) return o.cardState;
  if (o.pause) return "paused";
  if (o.live?.awaiting) return "waiting";
  if (o.live?.running) return "working";
  return "idle";
}

// ── Capabilities of this agent ───────────────────────────────────────────────────────────────────────────────────────
export type ProfileAction = { kind: "settings"; tab: "general" | "channels" | "telegram" | "localTools" | "reach" } | { kind: "app"; section: "telephony" | "computer" | "voice" } | null;
export interface AgentCapability { id: "computer" | "tools" | "telephony" | "channels"; state: CapabilityState; reason: string; params?: Record<string, string | number>; action: ProfileAction }

export interface CapabilityFacts {
  /** The account's computer capability (the shared contract), or null while unknown. */
  computer: CapabilityState | null;
  toolGroups: number;
  /** GET /telephony: null while not read, "failed" when it could not be. */
  telephony: { connected: boolean; numbers: { botId: string | null; number: string }[] } | null | "failed" | "forbidden";
  channels: { telegram: string | null; others: number };
}

export function agentCapabilities(bot: Pick<Bot, "id" | "computerMode" | "disabledTools">, f: CapabilityFacts): AgentCapability[] {
  const tools = f.toolGroups - (bot.disabledTools?.length ?? 0);
  const out: AgentCapability[] = [];
  out.push(f.computer === null ? { id: "computer", state: "temporarily_unavailable", reason: "agentp.cap.unknown", action: null }
    : { id: "computer", state: f.computer, reason: f.computer === "available" ? (bot.computerMode === "shared" ? "agentp.cap.computerShared" : "agentp.cap.computerOwn") : "agentp.cap.computerSetup", action: f.computer === "available" ? { kind: "settings", tab: "general" } : { kind: "app", section: "computer" } });
  out.push({ id: "tools", state: tools > 0 ? "available" : "not_allowed", reason: "agentp.cap.toolsAllowed", params: { n: tools, total: f.toolGroups }, action: { kind: "settings", tab: "general" } });
  const tel = f.telephony;
  if (tel === "forbidden") out.push({ id: "telephony", state: "not_allowed", reason: "agentp.cap.telForbidden", action: null });
  else if (tel === null || tel === "failed") out.push({ id: "telephony", state: "temporarily_unavailable", reason: "agentp.cap.unknown", action: null });
  else {
    const mine = tel.numbers.find((n) => n.botId === bot.id);
    out.push(mine ? { id: "telephony", state: "available", reason: "agentp.cap.telNumber", params: { number: mine.number }, action: { kind: "app", section: "telephony" } }
      : { id: "telephony", state: "needs_setup", reason: tel.connected ? "agentp.cap.telAssign" : "agentp.cap.telConnect", action: { kind: "app", section: "telephony" } });
  }
  const n = (f.channels.telegram ? 1 : 0) + f.channels.others;
  out.push(n ? { id: "channels", state: "available", reason: f.channels.telegram ? "agentp.cap.channelsTelegram" : "agentp.cap.channelsCount", params: { name: f.channels.telegram ?? "" }, action: { kind: "settings", tab: "channels" } }
    : { id: "channels", state: "needs_setup", reason: "agentp.cap.channelsNone", action: { kind: "settings", tab: "channels" } });
  return out;
}

// ── Night shift ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Whether the night shift is on and holds this agent's heavy work (no bot chosen: the whole team). */
export function nightFor(botId: string, n: { enabled: boolean; heavy: boolean; botIds: string[]; start: string; end: string } | null): { on: boolean; heavy: boolean; window: string } | null {
  if (!n) return null;
  return { on: n.enabled, heavy: n.enabled && n.heavy && (n.botIds.length === 0 || n.botIds.includes(botId)), window: `${n.start}–${n.end}` };
}
