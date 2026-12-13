import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { onServerEvent } from "../events";
import { useStore } from "../store";
import { offline, refinePush, refineVoice, type Capability, type CapabilityProjection } from "../../../server/src/clientshared/capabilities";
import { ACCOUNT_IDS, AGENT_IDS, createCapabilityClient, withExpected } from "./capabilityClient";
import { pushActiveHere, pushSupport } from "./push";

/**
 * The capability contract in the web app, lot D: the server computes it (GET /api/capabilities for the account, GET
 * /api/bots/:id/capabilities for one agent — server/src/capabilityprojection.ts), lib/capabilityClient.ts checks and
 * keeps the answers, and this file adds what only this device knows (its push support, the browser's own speech) and a
 * lost connection. A projection that could not be read makes every capability « temporairement indisponible » with
 * « Réessayer » — never « disponible » by default. The server's `capabilities` event (and the connection coming back)
 * drops the kept answers: the screens read them again.
 */
export const capabilityClient = createCapabilityClient((path, account) => api("GET", path, undefined, undefined, account), Date.now, () => useStore.getState().user?.id ?? null);
let wired = false;
function wire(): void {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const changes = new Set<string>(["hello", "connectors", "native", "computer", "relay", "health", "roster", "workspaces", "apiConnectors", "pauses", "localtools", "reach", "bot"]);
  onServerEvent((ev) => { if (changes.has(ev.type)) capabilityClient.invalidate(); });
}

const browserSpeech = (): boolean => typeof window !== "undefined" && "speechSynthesis" in window && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

/** This device and the connection over the server's answer. */
export function onThisDevice(list: Capability[], online: boolean): Capability[] {
  const here = list.map((c) => (c.id === "push" ? refinePush(c, pushSupport(), pushActiveHere()) : c.id === "voice" ? refineVoice(c, browserSpeech()) : c));
  // The browser lost the server: what needs it waits (this device's own limits stay what they are).
  return online ? here : here.map((c) => (c.state === "not_supported" ? c : offline(c.id)));
}

function useSlot(path: string | null, load: (force?: boolean) => Promise<void>): { value: CapabilityProjection | null; failed: boolean; ready: boolean } {
  const [, setTick] = useState(0);
  const accountId = useStore((s) => s.user?.id ?? null);
  useEffect(() => {
    wire();
    if (!path || !accountId) return;
    const off = capabilityClient.subscribe(() => { setTick((n) => n + 1); void load(); });
    void load();
    return off;
  }, [path, accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = path && accountId ? capabilityClient.read(path) : null;
  return { value: s?.value ?? null, failed: !!s?.failed, ready: !!s && s.at > 0 };
}

export interface CapabilitiesView {
  list: Capability[];
  byId: (id: Capability["id"]) => Capability | undefined;
  /** The catalogue's options (`opt:<row id>`), account scope. */
  options: Capability[];
  /** Each own agent's capabilities, in short (the Agents page). */
  agents: { botId: string; capabilities: Capability[] }[];
  reload: () => void;
  ready: boolean;
  failed: boolean;
}

/** The capabilities of the account and this device, as the shell and the destinations show them. */
export function useCapabilities(): CapabilitiesView {
  const slot = useSlot("/capabilities", (force) => capabilityClient.account(force));
  const online = useStore((s) => s.online);
  const list = useMemo(() => onThisDevice(withExpected(slot.value, ACCOUNT_IDS), online), [slot.value, online]);
  return {
    list, byId: (id) => list.find((c) => c.id === id),
    options: slot.value?.options ?? [], agents: slot.value?.agents ?? [],
    reload: () => void capabilityClient.account(true), ready: slot.ready, failed: slot.failed,
  };
}

/** One agent's capabilities from the server (its owner sees everything; a member only what their role allows). */
export function useAgentCapabilities(botId: string): CapabilitiesView & { viewer: "owner" | "member" } {
  const path = `/bots/${encodeURIComponent(botId)}/capabilities`;
  const slot = useSlot(path, (force) => capabilityClient.agent(botId, force));
  const online = useStore((s) => s.online);
  const list = useMemo(() => onThisDevice(slot.value ? slot.value.capabilities : withExpected(null, AGENT_IDS), online), [slot.value, online]);
  return {
    list, byId: (id) => list.find((c) => c.id === id), options: [], agents: [],
    reload: () => void capabilityClient.agent(botId, true), ready: slot.ready, failed: slot.failed, viewer: slot.value?.viewer ?? "owner",
  };
}
