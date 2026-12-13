/**
 * Refonte, lot D — the typed client of the server's capability projection (server/src/capabilityprojection.ts):
 * GET /api/capabilities (the account) and GET /api/bots/:id/capabilities (one agent). Pure (no React, no store): the
 * fetcher is injected, so web/scripts/capability-client.test.mjs runs it in Node.
 *
 * Rules:
 *  - an answer is checked before it is believed: a projection whose shape is wrong is a failed one, and a capability
 *    whose state, reason or action is not one the contract knows is replaced by « temporairement indisponible » —
 *    never shown as « disponible »;
 *  - a failed read gives every capability the screens expect « temporairement indisponible » with « Réessayer »;
 *  - answers are kept a few seconds (concurrent screens share one request) and dropped when the server says something
 *    changed (`capabilities` event), when the connection comes back (`hello`), or on « Réessayer ».
 */
import { CAPABILITY_STATES, type Capability, type CapabilityAction, type CapabilityProjection } from "../../../server/src/clientshared/capabilities.ts";

export const CLIENT_CACHE_MS = 10_000;
/** What the account's screens expect to find (a failed read shows each of them as temporarily unavailable). */
export const ACCOUNT_IDS = ["models", "computer", "devices", "voice", "telephony", "push", "images", "video"] as const;
/** What an agent's profile expects to find. */
export const AGENT_IDS = ["models", "computer", "tools", "telephony", "channel:telegram", "channel:slack", "channel:discord", "channel:email", "voice", "images", "video"] as const;

const STATES = new Set<string>(CAPABILITY_STATES);
const ACTION_KINDS = new Set(["settings", "connectors", "retry", "agentSettings", "app"]);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export const unavailable = (id: Capability["id"]): Capability => ({ id, state: "temporarily_unavailable", reason: "loadFailed", action: { kind: "retry" } });

function parseAction(v: unknown): CapabilityAction | null | undefined {
  if (v === null) return null;
  if (!isObj(v) || typeof v.kind !== "string" || !ACTION_KINDS.has(v.kind)) return undefined;
  return v as unknown as CapabilityAction;
}

/** One capability as the server sent it, or a safe replacement: never « available » unless the whole entry is sound. */
export function parseCapability(v: unknown): Capability | null {
  if (!isObj(v) || typeof v.id !== "string" || !v.id || v.id.length > 200) return null;
  const id = v.id as Capability["id"];
  const action = parseAction(v.action);
  if (typeof v.state !== "string" || !STATES.has(v.state) || typeof v.reason !== "string" || action === undefined) return unavailable(id);
  const params = isObj(v.params) ? Object.fromEntries(Object.entries(v.params).filter(([, x]) => typeof x === "string" || typeof x === "number")) as Record<string, string | number> : undefined;
  return params ? { id, state: v.state as Capability["state"], reason: v.reason as Capability["reason"], action, params } : { id, state: v.state as Capability["state"], reason: v.reason as Capability["reason"], action };
}

const list = (v: unknown): Capability[] => (Array.isArray(v) ? v.map(parseCapability).filter((c): c is Capability => !!c) : []);

/** A projection as the server sent it, or null when its shape is not one (then the screens say it could not be read). */
export function parseProjection(raw: unknown, scope: "account" | "agent"): CapabilityProjection | null {
  if (!isObj(raw) || raw.scope !== scope || !Array.isArray(raw.capabilities)) return null;
  return {
    scope, botId: typeof raw.botId === "string" ? raw.botId : null, viewer: raw.viewer === "member" ? "member" : "owner",
    computedAt: typeof raw.computedAt === "number" ? raw.computedAt : 0,
    capabilities: list(raw.capabilities), options: list(raw.options),
    agents: Array.isArray(raw.agents) ? raw.agents.filter((a): a is { botId: string; capabilities: unknown } => isObj(a) && typeof a.botId === "string").map((a) => ({ botId: a.botId, capabilities: list(a.capabilities) })) : [],
  };
}

/** The capabilities to show: the projection's, completed by `expected` ids it lacks (as temporarily unavailable). */
export function withExpected(p: CapabilityProjection | null, expected: readonly string[]): Capability[] {
  if (!p) return expected.map((id) => unavailable(id as Capability["id"]));
  const have = new Set(p.capabilities.map((c) => c.id));
  return [...p.capabilities, ...expected.filter((id) => !have.has(id as Capability["id"])).map((id) => unavailable(id as Capability["id"]))];
}

export type Fetcher = (path: string, expectedAccount?: string) => Promise<unknown>;
export interface Slot { value: CapabilityProjection | null; failed: boolean; at: number; loading: Promise<void> | null }

/** A small cache of projections by path, with listeners. One instance in the app (lib/capabilities.ts). */
export function createCapabilityClient(fetcher: Fetcher, now: () => number = Date.now, accountOf?: () => string | null) {
  const slots = new Map<string, Slot>();
  let owner = accountOf?.() ?? null;
  // In-memory projections must never survive a change of signed-in account.
  const syncOwner = () => { const current = accountOf?.() ?? null; if (current !== owner) { owner = current; slots.clear(); } return current; };
  const listeners = new Set<() => void>();
  const tell = () => { for (const l of listeners) { try { l(); } catch { /* a screen never breaks the others */ } } };
  const slot = (path: string): Slot => { syncOwner(); let s = slots.get(path); if (!s) slots.set(path, (s = { value: null, failed: false, at: 0, loading: null })); return s; };
  function load(path: string, scope: "account" | "agent", force = false): Promise<void> {
    const requestOwner = syncOwner();
    if (accountOf && !requestOwner) return Promise.resolve();
    const s = slot(path);
    if (s.loading) return s.loading;
    if (!force && s.at && now() - s.at < CLIENT_CACHE_MS) return Promise.resolve();
    const current = () => syncOwner() === requestOwner && slots.get(path) === s;
    s.loading = fetcher(path, requestOwner ?? undefined).then(
      (raw) => {
        if (!current()) return;
        const p = parseProjection(raw, scope);
        // An agent response must actually identify the requested agent.
        const expected = scope === "agent" ? decodeURIComponent(path.split("/")[2] ?? "") : null;
        s.value = p && p.botId === expected ? p : null;
        s.failed = !s.value;
      },
      () => { if (current()) { s.value = null; s.failed = true; } },
    ).finally(() => { if (current()) { s.at = now(); s.loading = null; tell(); } });
    return s.loading;
  }
  return {
    account: (force = false) => load("/capabilities", "account", force),
    agent: (botId: string, force = false) => load(`/bots/${encodeURIComponent(botId)}/capabilities`, "agent", force),
    read: (path: string): Slot => slot(path),
    /** Forget every answer (the server said something changed, the connection came back): screens read again. */
    invalidate: () => { syncOwner(); for (const s of slots.values()) s.at = 0; tell(); },
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
export type CapabilityClient = ReturnType<typeof createCapabilityClient>;
