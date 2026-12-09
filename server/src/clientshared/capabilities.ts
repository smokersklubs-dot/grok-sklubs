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
  | `tool:${string}` | `app:${string}`;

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
  | "ownerOnly";

/** What resolves it. `settings`: a section of Réglages; `connectors`: the tool catalogue (one tool when `catalogId`); `retry`: load again. */
export type CapabilityAction =
  | { kind: "settings"; section: "models" | "computer" | "devices" | "voice" | "telephony" | "notifications" | "connectors" | "keys" | "subscription" }
  | { kind: "connectors"; catalogId?: string }
  | { kind: "retry" };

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
export function appCapability(a: { id: string; name: string; status: "ready" | "needs_auth" }): Capability {
  const id = `app:${a.id}` as const;
  return a.status === "ready"
    ? cap(id, "available", "appReady", { kind: "connectors" }, { name: a.name })
    : cap(id, "needs_setup", "appSignIn", { kind: "connectors" }, { name: a.name });
}

/** The order to list capabilities by: what needs the person first, what works last. */
export const STATE_ORDER: Record<CapabilityState, number> = { needs_setup: 0, temporarily_unavailable: 1, not_allowed: 2, not_supported: 3, not_delivered: 4, available: 5 };
export function sortCapabilities<T extends Capability>(list: T[]): T[] {
  return [...list].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
}
/** Whether a capability asks something of the person (a setup to do, a failure to look at). */
export const needsAttention = (c: Capability): boolean => c.state === "needs_setup" || c.state === "temporarily_unavailable";
