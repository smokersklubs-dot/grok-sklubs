/**
 * Voice calls in the app, like the web (web/src/lib/call.ts): through the server's voice services when the bot's owner
 * has them (GET /bots/:id/voice → mode "server"), otherwise with the phone's own speech recognition and text-to-speech.
 * The native side (modules/sklubot-voice) captures, plays and routes audio. Android has a foreground microphone
 * service. The gated iOS qualification adapter is server-only and ends the call when the app enters the background.
 */
import { AppState, Linking, PermissionsAndroid, Platform } from "react-native";
import { create } from "zustand";
import type { Row } from "../api/types";
import { errText, getLocale, t } from "../i18n";
import { useStore } from "../state/store";
import { DeviceCall } from "./deviceCall";
import { voiceCallAvailable } from "./availability";
import { voiceNative } from "./native";
import { cancelActiveDictation, dictationActive } from "./dictation";
import { playbackMotion } from "./playbackMotion";
import { ServerCall, type CallPatch, type CallStatus, type WsLike } from "./serverCall";
import { recognitionLang, type CallLine } from "./text";

export interface CallState {
  botId: string;
  status: CallStatus;
  error: string | null;
  /** The microphone is blocked for good: the error offers the phone's settings. */
  blocked: boolean;
  muted: boolean;
  speaker: boolean;
  speaking: boolean;
  /** Null = legacy native/device TTS without a playback meter. */
  outputAudible?: boolean | null;
  listening: boolean;
  hearing: boolean;
  lines: CallLine[];
  pipeline: "server" | "device" | null;
  providers: string;
  startedAt: number | null;
  bargedAt: number | null;
  /** Shown under the controls (focus lost to a phone call…). */
  note: string | null;
}

export const useCall = create<{ call: CallState | null }>(() => ({ call: null }));

export const callsAvailable = voiceCallAvailable(Platform.OS, voiceNative);

export { currentNativeViseme } from "./playbackMotion";
let session: ServerCall | DeviceCall | null = null;
let subs: { remove(): void }[] = [];
let callAttempt = 0;

const get = () => useCall.getState().call;
function patch(p: Partial<CallState>) { useCall.setState((s) => (s.call ? { call: { ...s.call, ...p } } : {})); }
function lines(fn: (l: CallLine[]) => CallLine[]) { useCall.setState((s) => (s.call ? { call: { ...s.call, lines: fn(s.call.lines) } } : {})); }
const fromSession = (p: CallPatch) => patch(p as Partial<CallState>);

function fail(message: string, blocked = false) {
  callAttempt++;
  stopSession();
  try { voiceNative?.end(); } catch { /* already ended */ }
  patch({ status: "error", error: message, blocked, listening: false, speaking: false, hearing: false, lines: [] });
}

function stopSession() {
  playbackMotion.clear();
  const s = session;
  session = null;
  for (const sub of subs) sub.remove();
  subs = [];
  s?.stop();
}

/** RECORD_AUDIO at the first call (https://reactnative.dev/docs/permissionsandroid). */
async function micPermission(beforeAndroidPrompt: () => boolean): Promise<"granted" | "denied" | "blocked"> {
  if (Platform.OS === "ios") return voiceNative?.requestMicrophonePermission?.() ?? "denied";
  const perm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(perm)) return "granted";
  if (!beforeAndroidPrompt()) return "denied";
  const r = await PermissionsAndroid.request(perm);
  return r === PermissionsAndroid.RESULTS.GRANTED ? "granted" : r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? "blocked" : "denied";
}

function wsUrl(origin: string, botId: string): string {
  return `${origin.replace(/^http/, "ws")}/api/voice/${encodeURIComponent(botId)}`;
}

interface CallScope {
  botId: string;
  active(): boolean;
  authorized(): boolean;
}

export async function startCall(botId: string): Promise<void> {
  const store = useStore.getState();
  const bot = store.bots[botId];
  // A stale control from an unmounted conversation must not request or replace a microphone.
  if (!bot || store.openBotId !== botId || AppState.currentState !== "active") return;
  cancelActiveDictation();
  endCall();
  const attempt = callAttempt;
  const { client, origin } = store;
  const userId = store.user?.id;
  // Bind even a pending permission prompt to its original account, server and bot.
  const authorized = () => {
    const s = useStore.getState(), current = s.bots[botId];
    return s.boot === "ready" && !!userId && s.user?.id === userId && !!origin && s.origin === origin
      && !!client?.hasSession && s.client === client && current?.kind === "agent" && (!current.access || current.access.canTalk);
  };
  const active = () => {
    if (attempt !== callAttempt || get()?.botId !== botId) return false;
    const open = useStore.getState().openBotId;
    // The controls live in Chat; leaving it must never leave a hidden microphone.
    if (authorized() && open === botId && (Platform.OS !== "ios" || AppState.currentState !== "background")) return true;
    endCall();
    return false;
  };
  const scope = { botId, active, authorized };
  useCall.setState({ call: { botId, status: "connecting", error: null, blocked: false, muted: false, speaker: true, speaking: false, listening: false, hearing: false, lines: [], pipeline: null, providers: "", startedAt: null, bargedAt: null, note: null } });
  if (!active()) return;
  subs.push({ remove: useStore.subscribe(active) });
  // The iOS native observer only exists after begin(). Also fence the pending permission/status
  // phase, but do not invalidate the transient inactive state caused by the OS permission sheet.
  if (Platform.OS === "ios") subs.push(AppState.addEventListener("change", state => {
    if (state === "background" && attempt === callAttempt && get()?.botId === botId) endCall();
  }));
  const native = voiceNative;
  if (!native || !callsAvailable) { fail(t("call.unavailable")); return; }
  // The native background observer/service only exists after begin(). Cover the
  // permission prompt and voice lookup too, even if the app comes back before they resolve.
  let starting = true;
  let androidPrompt = false;
  let foregroundOnly = Platform.OS === "ios";
  subs.push(AppState.addEventListener("change", (state) => {
    // ReactActivityDelegate may pause for Android's permission dialog and
    // returns its result on resume. iOS goes inactive, not into the background.
    if (androidPrompt) return;
    const left = state === "background" || (Platform.OS === "android" && foregroundOnly && state !== "active");
    if (left && (starting || foregroundOnly) && active()) endCall();
  }));
  const mic = await micPermission(() => {
    // The user can hang up while PermissionsAndroid.check is still pending.
    androidPrompt = active() && AppState.currentState === "active";
    return androidPrompt;
  }).catch(() => "denied" as const);
  androidPrompt = false;
  if (!active()) return;
  if (Platform.OS === "android" && AppState.currentState !== "active") { endCall(); return; }
  if (mic !== "granted") { fail(t(mic === "blocked" ? "call.micBlocked" : "call.micDenied"), mic === "blocked"); return; }
  void store.loadRows(botId);
  let mode: "server" | "browser";
  try { mode = (await store.call<{ status: { mode: "server" | "browser" } }>("GET", `/bots/${encodeURIComponent(botId)}/voice`)).status.mode; }
  catch { if (active()) fail(t("call.serverUnavailable")); return; }
  if (!active()) return;
  if (mode !== "server" && !(Platform.OS === "android" && mode === "browser")) { fail(t("call.serverUnavailable")); return; }
  if (AppState.currentState !== "active") { endCall(); return; }
  subs.push(native.addListener("onHangUp", () => { if (active()) endCall(); }));
  subs.push(native.addListener("onFocus", ({ state }) => {
    // A phone call (or another app) took the audio: the microphone is muted until the user unmutes.
    // Interrupt the server too, so chunks in transit cannot restart the interrupted answer after focus returns.
    if (state !== "gain" && active()) { setMuted(true); session?.bargeIn(true); patch({ note: t("call.focusLost") }); }
  }));
  subs.push(native.addListener("onError", ({ where }) => {
    if (!active()) return;
    if (where === "service" && Platform.OS === "android") {
      // Without the microphone service/notification Android permits this call only in the foreground.
      if (AppState.currentState !== "active") { endCall(); return; }
      foregroundOnly = true;
    }
    if (where === "capture" || (Platform.OS === "ios" && where === "playback")) fail(t("call.ended"));
  }));
  try {
    native.begin(true, t("call.title", { name: bot.name }), t("call.connecting"), t("call.hangUp"));
  } catch (e) { if (active()) fail(errText(e)); return; }
  if (!active()) return;
  starting = false;
  if (mode === "server") startServer(scope);
  else startDevice(scope);
}

function startServer(scope: CallScope) {
  const { botId, active } = scope;
  const native = voiceNative!;
  const { client, origin, bots } = useStore.getState();
  if (!client || !origin) { fail(t("api.unreachable")); return; }
  patch({ pipeline: "server" });
  const outputLevel = native.playbackLevelAvailable === true ? playbackMotion.begin(botId) : undefined;
  const s = new ServerCall({
    active,
    outputLevel,
    outputViseme: native.playbackLevelAvailable === true ? playbackMotion.visemes.begin(botId) : undefined,
    // React Native's WebSocket: (url, protocols, { headers }) — the session cookie goes in the headers.
    connect: () => new (WebSocket as unknown as new (u: string, p: undefined, o: { headers: Record<string, string> }) => WsLike)(wsUrl(origin, botId), undefined, { headers: client.authHeaders() }),
    audio: {
      startCapture: () => native.startCapture(),
      stopCapture: () => native.stopCapture(),
      play: (id, b64) => native.play(id, b64),
      stopPlayback: () => native.stopPlayback(),
      setVolume: (v) => native.setVolume(v),
      onPcm: (fn) => { const sub = native.addListener("onPcm", (e) => fn(e.data, e.level)); return () => sub.remove(); },
      onPlayed: (fn) => { const sub = native.addListener("onPlayed", (e) => fn(e.id)); return () => sub.remove(); },
      onPlaybackFailed: native.playbackFailureAvailable === true
        ? (fn) => { const sub = native.addListener("onPlaybackFailed", (e) => fn(e.id)); return () => sub.remove(); } : undefined,
      onPlaybackLevel: native.playbackLevelAvailable === true
        ? (fn) => { const sub = native.addListener("onPlaybackLevel", (e) => fn(e.id, e.level, e.positionMs)); return () => sub.remove(); }
        : undefined,
    },
    lang: recognitionLang(bots[botId]?.voice, getLocale()),
    patch: (p) => { fromSession(p); if (p.status === "live" && !get()?.startedAt) patch({ startedAt: Date.now() }); },
    lines,
    toast: (m) => patch({ note: m }),
    muted: () => !!get()?.muted,
    failed: (reason) => {
      if (!active() || session !== s) return;
      session = null;
      playbackMotion.clear();
      if (reason === "unavailable" && Platform.OS === "android" && voiceNative?.recognitionAvailable()) { startDevice(scope); return; }
      if (reason === "session") { fail(t("api.unreachable")); return; }
      fail(t(reason === "playback" ? "call.playbackFailed" : reason === "unavailable" ? "call.serverUnavailable" : "call.ended"));
    },
  });
  session = s;
  try { if (!s.start()) fail(t("call.ended")); }
  catch { if (active()) fail(t("call.ended")); }
}

function startDevice({ botId, active, authorized }: CallScope) {
  if (!active()) return;
  const native = voiceNative!;
  const { client, bots } = useStore.getState();
  if (Platform.OS !== "android" || !client || !native.recognitionAvailable()) { fail(t("call.noSpeech")); return; }
  const bot = bots[botId];
  patch({ pipeline: "device", status: "connecting", outputAudible: null });
  const enc = encodeURIComponent(botId);
  let revoked = false;
  const d = new DeviceCall({
    speech: {
      listen: (lang) => native.listen(lang),
      stopListening: () => native.stopListening(),
      speak: (id, text, lang, rate) => native.speak(id, text, lang, rate),
      stopSpeaking: () => native.stopSpeaking(),
      onSpeech: (fn) => { const sub = native.addListener("onSpeech", (e) => fn(e.type, e.text, e.code)); return () => sub.remove(); },
      onTts: (fn) => { const sub = native.addListener("onTts", (e) => fn(e.type, e.id)); return () => sub.remove(); },
    },
    lang: recognitionLang(bot?.voice, getLocale()),
    rate: bot?.voice?.rate && bot.voice.rate > 0 ? bot.voice.rate : 1,
    patch: fromSession,
    lines,
    getLines: () => get()?.lines ?? [],
    toast: (m) => patch({ note: m }),
    failed: (reason) => { if (active()) fail(t(reason === "micBlocked" ? "call.micBlocked" : "call.noSpeech"), reason === "micBlocked"); },
    muted: () => !!get()?.muted,
    sendMessage: async (text) => {
      if (!active()) throw new Error("Call ended");
      const r = await client.post<{ row: Row }>(`/bots/${enc}/messages`, { text, origin: "voice" });
      if (active()) void useStore.getState().loadRows(botId, true);
      return r.row;
    },
    thread: () => useStore.getState().threads[botId],
    subscribe: (fn) => useStore.subscribe(fn),
    startRecord: async () => (await client.post<{ callId: string }>(`/bots/${enc}/calls`)).callId,
    // The creation response may arrive after hang-up. Never upload via a replacement account.
    endRecord: async (callId, transcript) => {
      if (!revoked && authorized()) await client.post(`/bots/${enc}/calls/${encodeURIComponent(callId)}/end`, { transcript });
    },
    sendFailed: (e) => {
      if (!active()) return;
      if (e && typeof e === "object" && "status" in e && [401, 403, 404].includes(Number(e.status))) {
        revoked = true;
        endCall();
        return;
      }
      patch({ note: t("call.sendFailed", { error: errText(e) }) });
    },
  });
  session = d;
  try { d.start(); } catch { if (active()) fail(t("call.ended")); }
}

export function setMuted(muted: boolean) {
  if (!get()) return;
  if (!muted && Platform.OS === "ios") {
    try { voiceNative?.resumeAudio?.(); } catch { fail(t("call.ended")); return; }
  }
  patch({ muted, note: muted ? get()!.note : null });
  session?.mute(muted);
}

export function setSpeaker(on: boolean) {
  if (!get()) return;
  try { voiceNative?.setSpeaker(on); patch({ speaker: on }); } catch { /* routing unavailable */ }
}

export function bargeIn() {
  session?.bargeIn();
  patch({ bargedAt: Date.now() });
}

export function endCall() {
  callAttempt++; // Invalidate a pending permission/status request, including a new call to the same bot.
  stopSession();
  if (!dictationActive()) { try { voiceNative?.end(); } catch { /* not started */ } }
  if (get()) useCall.setState({ call: null });
}

/** The microphone was refused for good: only the phone's settings can allow it again. */
export function openMicSettings() { void Linking.openSettings(); }
