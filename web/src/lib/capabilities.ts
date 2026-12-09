import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../api";
import { useStore } from "../store";
import type { ModelOption, PushState, RelayDevice, VoiceStatus } from "../types";
import {
  appCapability, computerCapability, devicesCapability, imagesCapability, modelsCapability, offline, pushCapability, telephonyCapability, toolCapability, videoCapability, voiceCapability,
  type Capability, type Loaded,
} from "../../../server/src/clientshared/capabilities";
import { pushActiveHere, pushSupport } from "./push";

/**
 * The capability contract in the web app (server/src/clientshared/capabilities.ts): the facts it needs, loaded once and
 * shared by every screen that shows them (Accueil, Applications, Connaissances, the shell), then turned into
 * `Capability` values. A fact that could not be loaded makes its capability « temporairement indisponible » with a
 * « Réessayer » — never « disponible » by default.
 */
interface Facts {
  models: Loaded<ModelOption[]>;
  voice: Loaded<VoiceStatus>;
  telephony: Loaded<{ twilio: { connected: boolean }; numbers: unknown[]; whatsapp?: { connected?: boolean } }> | { forbidden: true };
  push: Loaded<PushState>;
  devices: Loaded<RelayDevice[]>;
}
let facts: Facts = { models: null, voice: null, telephony: null, push: null, devices: null };
let loading: Promise<void> | null = null;
let loadedAt = 0;
const listeners = new Set<() => void>();

const shaped = <T,>(value: T, valid: boolean): T => { if (!valid) throw new Error("unexpected answer"); return value; };
const attempt = async <T,>(call: () => Promise<T>): Promise<Loaded<T>> => {
  try { return { ok: true, value: await call() }; } catch { return { ok: false }; }
};

/** Load (or reload) every fact; concurrent callers share one round of requests. */
export function loadCapabilityFacts(force = false): Promise<void> {
  if (loading) return loading;
  if (!force && Date.now() - loadedAt < 30_000 && facts.models) return Promise.resolve();
  loading = (async () => {
    const [models, voice, push, devices, telephony] = await Promise.all([
      // An answer without the expected shape counts as a failed one (never as « available »).
      attempt(() => api<{ models: ModelOption[] }>("GET", "/models").then((r) => shaped(r?.models, Array.isArray(r?.models)))),
      attempt(() => api<{ status: VoiceStatus }>("GET", "/voice").then((r) => shaped(r?.status, typeof r?.status?.mode === "string"))),
      attempt(() => api<PushState>("GET", "/push").then((r) => shaped(r, typeof r?.publicKey === "string"))),
      attempt(() => api<{ devices: RelayDevice[] }>("GET", "/relay/devices").then((r) => shaped(r?.devices, Array.isArray(r?.devices)))),
      api<{ twilio: { connected: boolean }; numbers: unknown[]; whatsapp?: { connected?: boolean } }>("GET", "/telephony").then(
        (value) => shaped(value, typeof value?.twilio?.connected === "boolean" && Array.isArray(value?.numbers)),
      ).then(
        (value) => ({ ok: true as const, value }),
        (e: unknown) => (e instanceof ApiError && e.status === 403 ? { forbidden: true as const } : { ok: false as const }),
      ),
    ]);
    facts = { models, voice, push, devices, telephony };
    loadedAt = Date.now();
    void useStore.getState().loadNative();
    for (const l of listeners) l();
  })().finally(() => { loading = null; });
  return loading;
}

const browserSpeech = (): boolean => typeof window !== "undefined" && "speechSynthesis" in window && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

/** The capabilities of the account and this device, as the shell and the destinations show them. */
export function useCapabilities(): { list: Capability[]; byId: (id: Capability["id"]) => Capability | undefined; reload: () => void; ready: boolean } {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((n) => n + 1);
    listeners.add(l);
    void loadCapabilityFacts();
    return () => { listeners.delete(l); };
  }, []);
  const online = useStore((s) => s.online);
  const computer = useStore((s) => s.computer);
  const connectors = useStore((s) => s.connectors);
  const native = useStore((s) => s.native);
  const images = useStore((s) => s.imageGeneration);
  const video = useStore((s) => s.video);
  const f = facts;
  const list = useMemo(() => {
    const base: Capability[] = [
      modelsCapability(f.models),
      computerCapability(computer),
      devicesCapability(f.devices),
      voiceCapability(f.voice, browserSpeech()),
      telephonyCapability(f.telephony),
      pushCapability(pushSupport(), f.push, pushActiveHere()),
      imagesCapability(images),
      videoCapability(video),
      ...(connectors ?? []).map(toolCapability),
      ...(native?.accounts ?? []).map(appCapability),
    ];
    // The browser lost the server: what needs it waits (this device's own limits stay what they are).
    return online ? base : base.map((c) => (c.state === "not_supported" ? c : offline(c.id)));
  }, [f, online, computer, connectors, native, images, video]);
  return {
    list,
    byId: (id) => list.find((c) => c.id === id),
    reload: () => void loadCapabilityFacts(true),
    ready: !!f.models,
  };
}
