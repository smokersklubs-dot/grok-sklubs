/**
 * The app's state: the server, the account, the bots and their live state, the open conversations, tasks.
 * Network effects live here; the pure updates are in reducers.ts.
 */
import { AppState } from "react-native";
import { create } from "zustand";
import { ApiClient, checkHealth } from "../api/client";
import { phoneRequestsEvent } from "../lib/phoneRequests";
import { EventStream } from "../api/sse";
import type { Attachment, Bot, BotBundle, Live, MeResponse, Row, ServerEvent, Task, User } from "../api/types";
import { errText, getLocale, setLocale, t } from "../i18n";
import { cardReq } from "../lib/cardActions";
import { jsShouldNotify, liveClearBot, liveDisable, liveInFront, liveResume, liveSession, useLive } from "../live";
import { clearBot, notifyBot, rememberSeen, clearNativeAlerts } from "../notify";
import { relayResume, relaySetServer } from "../relay";
import { usePrefs } from "./prefs";
import { applyEvent, applyRowsPage, emptyThread, firstWords, PAGE, type Thread } from "./reducers";
import { loadOrigin, loadToken, saveOrigin, saveToken } from "./session";

export type Boot = "loading" | "server" | "signedOut" | "ready";

interface State {
  boot: Boot;
  origin: string | null;
  client: ApiClient | null;
  me: MeResponse | null;
  user: User | null;
  online: boolean;
  bots: Record<string, Bot>;
  live: Record<string, Live>;
  threads: Record<string, Thread>;
  bundles: Record<string, BotBundle>;
  tasks: Task[] | null;
  /** A successful GET /bots may legitimately return an empty list. */
  botsLoaded: boolean;
  botsError: string | null;
  /** The chat on screen (no notification for it while the app is in front). */
  openBotId: string | null;
  /** « Bloquer » (server moderation.ts): people whose messages in shared chats are hidden from this account. */
  blocked: string[];
  setBlocked(ids: string[]): void;
  loadBlocked(): Promise<void>;

  init(): Promise<void>;
  setServer(origin: string): Promise<{ ok: true } | { ok: false; reason: "unreachable" | "notSklubot" }>;
  forgetServer(): Promise<void>;
  refreshMe(): Promise<void>;
  /** Resolves with the pending token when the account has two-factor on (no session yet: verifySecondStep next). */
  signIn(email: string, password: string): Promise<{ twoFactor: string } | void>;
  /** The second step of a sign-in with two-factor on (server twofactor.ts): a 6-digit code or a recovery code. */
  verifySecondStep(token: string, code: string): Promise<void>;
  /** Platform item 2: the QR code of the web app (lib/qrSignIn.ts): that server, then its one-time code for a session. */
  qrSignIn(server: string, code: string): Promise<{ ok: true } | { ok: false; reason: "unreachable" | "notSklubot" | "expired" }>;
  signUp(fields: { email: string; password: string; name?: string; setupCode?: string; botName?: string; botLabel?: string; /** Hosted servers: the terms were accepted on the form. */ acceptTerms?: true }): Promise<void>;
  signOut(): Promise<void>;
  /** Apple 5.1.1(v): `password` for an account that has one, else `confirm`, its e-mail typed again (server accountdeletion.ts). */
  deleteAccount(proof: { password?: string; confirm?: string }): Promise<void>;
  loadBots(): Promise<void>;
  loadRows(botId: string, force?: boolean): Promise<void>;
  loadEarlier(botId: string): Promise<void>;
  loadBundle(botId: string): Promise<void>;
  loadTasks(): Promise<void>;
  setOpenBot(botId: string | null): void;
  markRead(botId: string): Promise<void>;
  /** `clientKey`: the send key of this message (shared/sendKey.ts): the same again when the send is retried. */
  send(botId: string, text: string, attachments: Attachment[], clientKey?: string, revision?: { artifact: string; artifactVersion: number; thread?: number }): Promise<void>;
  /** Lanes (server agent/lanes.ts): `thread` stops that task only; without it every task of the bot stops. */
  stop(botId: string, thread?: number): Promise<void>;
  decide(approvalId: string, decision: "allow" | "always" | "conversation" | "deny"): Promise<void>;
  answer(botId: string, seq: number, answer: string): Promise<void>;
  dismissCard(botId: string, seq: number): Promise<void>;
  continueRow(botId: string, seq: number): Promise<void>;
  /** Any other JSON call of the API (the special cards, the bot's screen): same client, same session. */
  call<T = unknown>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T>;
  applyEvent(ev: ServerEvent): void;
}

let stream: EventStream | null = null;
let appActive = AppState.currentState === "active";

function needClient(): ApiClient {
  const c = useStore.getState().client;
  if (!c) throw new Error("not connected");
  return c;
}

function scopeOf(s: State) {
  return { client: s.client, owner: s.user?.id, origin: s.origin, boot: s.boot };
}
function scopeCurrent(scope: ReturnType<typeof scopeOf>) {
  const s = useStore.getState();
  return s.client === scope.client && s.user?.id === scope.owner && s.origin === scope.origin && s.boot === scope.boot;
}

function makeClient(origin: string, token: string | null): ApiClient {
  const client = new ApiClient({
    origin,
    token,
    locale: getLocale,
    onToken: (tok) => { if (useStore.getState().client === client) { void saveToken(origin, tok); liveSession(origin, tok); } },
    onUnauthorized: () => { if (useStore.getState().client === client) void sessionLost(); },
  });
  return client;
}

const emptyRoster = () => ({ bots: {}, botsLoaded: false, botsError: null, openBotId: null });

async function sessionLost() {
  const s = useStore.getState();
  if (s.boot !== "ready") return;
  usePrefs.getState().set({ nativeNotify: false, voiceAnnouncements: false });
  void clearNativeAlerts();
  stopStream();
  liveDisable();
  s.client?.setToken(null);
  useStore.setState({ boot: "signedOut", user: null, ...emptyRoster(), live: {}, threads: {}, bundles: {}, tasks: null, blocked: [] });
  const signedOut = scopeOf(useStore.getState());
  if (s.origin) await saveToken(s.origin, null);
  if (scopeCurrent(signedOut)) void s.refreshMe();
}

function startStream() {
  const scope = scopeOf(useStore.getState());
  const c = scope.client;
  if (!c || scope.boot !== "ready") return;
  stream?.stop();
  const current = (): boolean => stream === next && scopeCurrent(scope);
  const next: EventStream = new EventStream({
    url: () => c.url("/events"),
    headers: () => c.authHeaders(),
    onOpen: (reconnected) => {
      if (!current()) return;
      useStore.setState({ online: true });
      // A cold start offline has no roster even on the first successful stream connection.
      const s = useStore.getState();
      if (reconnected || !s.botsLoaded) void s.loadBots();
      if (reconnected) {
        if (s.openBotId) void s.loadRows(s.openBotId, true);
        void s.loadTasks();
      }
    },
    onDown: () => { if (current()) useStore.setState({ online: false }); },
    onUnauthorized: () => { if (current()) void sessionLost(); },
    onMessage: (data) => {
      if (!current()) return;
      let ev: ServerEvent;
      try { ev = JSON.parse(data) as ServerEvent; } catch { return; }
      if (!ev || typeof ev !== "object") return;
      if (ev.type === "hello") { stream?.resetBackoff(); return; }
      if (ev.type === "ping") return;
      if (phoneRequestsEvent(ev as { type?: unknown })) return; // L177 (lib/phoneRequests.ts)
      useStore.getState().applyEvent(ev);
    },
  });
  stream = next;
  next.start();
}

function stopStream() {
  stream?.stop();
  stream = null;
}

liveInFront(appActive);
AppState.addEventListener("change", (next) => {
  const wasActive = appActive;
  appActive = next === "active";
  liveInFront(appActive);
  const s = useStore.getState();
  if (s.boot !== "ready") return;
  if (appActive && !wasActive) {
    // Back in front: a fresh connection (the old one may have been frozen by the system) and fresh data.
    startStream();
    void s.loadBots();
    if (s.openBotId) { void s.loadRows(s.openBotId, true); void s.markRead(s.openBotId); }
  }
  if (!appActive) void rememberSeen(Object.values(s.bots), s.live);
});

export const useStore = create<State>((set, get) => ({
  boot: "loading",
  origin: null,
  client: null,
  me: null,
  user: null,
  online: true,
  ...emptyRoster(),
  live: {},
  threads: {},
  bundles: {},
  tasks: null,
  blocked: [],
  setBlocked(ids) { set({ blocked: ids }); },
  async loadBlocked() {
    const scope = scopeOf(get());
    try { const r = await needClient().get<{ blocks: { userId: string }[] }>("/blocks"); if (scopeCurrent(scope)) set({ blocked: r.blocks.map((b) => b.userId) }); } catch { /* an older server: nobody blocked */ }
  },

  async init() {
    await usePrefs.getState().load();
    const origin = await loadOrigin();
    if (!origin) { set({ boot: "server" }); return; }
    const token = await loadToken(origin);
    const client = makeClient(origin, token);
    relaySetServer(origin);
    set({ origin, client });
    try {
      const me = await client.get<MeResponse>(`/me?locale=${getLocale()}`);
      set({ me });
      if (me.user) await signedIn(me.user);
      else set({ boot: "signedOut" });
    } catch {
      // Offline at start: with a saved session, open the app anyway (it reconnects); without, the sign-in screen.
      if (token) {
        set({ boot: "ready", online: false });
        liveResume();
        startStream();
      } else set({ boot: "signedOut" });
    }
  },

  async setServer(origin) {
    const health = await checkHealth(origin);
    if (!health.ok) return health;
    if (get().origin !== origin) {
      usePrefs.getState().set({ nativeNotify: false, voiceAnnouncements: false });
      void clearNativeAlerts();
      stopStream();
      await saveOrigin(origin);
      relaySetServer(origin);
      const client = makeClient(origin, await loadToken(origin));
      get().client?.setToken(null);
      set({ origin, client, user: null, me: null, ...emptyRoster(), live: {}, threads: {}, bundles: {}, tasks: null, blocked: [] });
    }
    await get().refreshMe();
    const me = get().me;
    if (me?.user) await signedIn(me.user);
    else set({ boot: "signedOut" });
    return { ok: true };
  },

  async forgetServer() {
    usePrefs.getState().set({ nativeNotify: false, voiceAnnouncements: false });
    void clearNativeAlerts();
    stopStream();
    liveDisable();
    get().client?.setToken(null);
    await saveOrigin(null);
    set({ boot: "server", origin: null, client: null, user: null, me: null, ...emptyRoster(), live: {}, threads: {}, bundles: {}, tasks: null, blocked: [] });
  },

  async refreshMe() {
    const c = get().client;
    if (!c) return;
    const scope = scopeOf(get());
    try { const me = await c.get<MeResponse>(`/me?locale=${getLocale()}`); if (scopeCurrent(scope)) set({ me }); } catch { /* the sign-in screen shows its own errors */ }
  },

  async signIn(email, password) {
    const r = await needClient().post<{ user?: User; twoFactor?: { token: string } }>("/auth/login", { email, password });
    if (r.twoFactor) return { twoFactor: r.twoFactor.token };
    await signedIn(r.user!);
  },

  async verifySecondStep(token, code) {
    const r = await needClient().post<{ user: User }>("/auth/2fa", { token, code });
    await signedIn(r.user);
  },

  async qrSignIn(server, code) {
    const set = await get().setServer(server);
    if (!set.ok) return set;
    try { const r = await needClient().post<{ user: User }>("/auth/qr-sign-in", { code }); await signedIn(r.user); return { ok: true }; }
    catch { return { ok: false, reason: "expired" }; }
  },

  async signUp(fields) {
    const r = await needClient().post<{ user: User }>("/auth/signup", { ...fields, locale: getLocale() });
    await signedIn(r.user);
  },

  async signOut() {
    const scope = scopeOf(get());
    const { client, origin } = scope;
    usePrefs.getState().set({ nativeNotify: false, voiceAnnouncements: false });
    void clearNativeAlerts();
    stopStream();
    liveDisable();
    try { await client?.post("/auth/logout"); } catch { /* signed out locally anyway */ }
    if (!scopeCurrent(scope)) return;
    client?.setToken(null);
    set({ boot: "signedOut", user: null, ...emptyRoster(), live: {}, threads: {}, bundles: {}, tasks: null, blocked: [] });
    const signedOut = scopeOf(get());
    if (origin) await saveToken(origin, null);
    if (scopeCurrent(signedOut)) void get().refreshMe();
  },

  async deleteAccount(proof) {
    const { client, origin } = get();
    await needClient().request("DELETE", "/account", proof);
    usePrefs.getState().set({ nativeNotify: false, voiceAnnouncements: false });
    void clearNativeAlerts();
    stopStream();
    liveDisable();
    if (origin) await saveToken(origin, null);
    client?.setToken(null);
    set({ boot: "signedOut", user: null, ...emptyRoster(), live: {}, threads: {}, bundles: {}, tasks: null, blocked: [] });
    void get().refreshMe();
  },

  async loadBots() {
    const scope = scopeOf(get());
    try {
      const client = needClient();
      const r = await client.get<{ bots: Bot[]; live: Record<string, Live> }>("/bots");
      if (scope.boot !== "ready" || !scopeCurrent(scope)) return;
      const bots: Record<string, Bot> = {};
      for (const b of r.bots) bots[b.id] = b;
      set({ bots, live: r.live ?? {}, botsLoaded: true, botsError: null, online: true });
    } catch (e) {
      if (scope.boot === "ready" && scopeCurrent(scope)) set({ botsError: errText(e) });
    }
  },

  async loadRows(botId, force = false) {
    const scope = scopeOf(get());
    if (scope.boot !== "ready") return;
    const existing = get().threads[botId];
    if (existing && (existing.loading || (existing.loaded && !force))) return;
    set((s) => ({ threads: { ...s.threads, [botId]: { ...(s.threads[botId] ?? emptyThread(s.bots[botId]?.generation ?? 0)), loading: true, error: null } } }));
    try {
      const page = await needClient().get<{ generation: number; rows: Row[] }>(`/bots/${encodeURIComponent(botId)}/rows?limit=${PAGE}`);
      if (!scopeCurrent(scope)) return;
      set((s) => (s.threads[botId] ? { threads: { ...s.threads, [botId]: applyRowsPage(s.threads[botId], page) } } : {}));
    } catch (e) {
      if (!scopeCurrent(scope)) return;
      set((s) => (s.threads[botId] ? { threads: { ...s.threads, [botId]: { ...s.threads[botId], loading: false, error: errText(e) } } } : {}));
    }
  },

  async loadEarlier(botId) {
    const scope = scopeOf(get());
    if (scope.boot !== "ready") return;
    const th = get().threads[botId];
    if (!th || !th.loaded || th.loadingEarlier || !th.hasMore || !th.rows.length) return;
    set((s) => ({ threads: { ...s.threads, [botId]: { ...th, loadingEarlier: true } } }));
    try {
      const page = await needClient().get<{ generation: number; rows: Row[] }>(`/bots/${encodeURIComponent(botId)}/rows?limit=${PAGE}&before=${th.rows[0].seq}`);
      if (!scopeCurrent(scope)) return;
      set((s) => (s.threads[botId] ? { threads: { ...s.threads, [botId]: applyRowsPage(s.threads[botId], page, true) } } : {}));
    } catch {
      if (!scopeCurrent(scope)) return;
      set((s) => (s.threads[botId] ? { threads: { ...s.threads, [botId]: { ...s.threads[botId], loadingEarlier: false } } } : {}));
    }
  },

  async loadBundle(botId) {
    const scope = scopeOf(get());
    if (scope.boot !== "ready") return;
    const b = get().bots[botId];
    // The bundle is the owner's (a bot shared through a workspace has none).
    if (!b || b.access) return;
    try {
      const bundle = await needClient().get<BotBundle>(`/bots/${encodeURIComponent(botId)}/bundle`);
      if (!scopeCurrent(scope) || !get().bots[botId] || get().bots[botId].access) return;
      set((s) => ({ bundles: { ...s.bundles, [botId]: bundle } }));
    } catch { /* the details screen shows its own empty state */ }
  },

  async loadTasks() {
    const scope = scopeOf(get());
    if (scope.boot !== "ready") return;
    try {
      const r = await needClient().get<{ tasks: Task[] }>("/tasks");
      if (scopeCurrent(scope)) set({ tasks: r.tasks });
    } catch {
      if (scopeCurrent(scope) && get().tasks === null) set({ tasks: [] });
    }
  },

  setOpenBot(botId) {
    set({ openBotId: botId });
    if (botId) { void clearBot(botId); liveClearBot(botId); }
  },

  async markRead(botId) {
    set((s) => (s.bots[botId] ? { bots: { ...s.bots, [botId]: { ...s.bots[botId], unread: 0 } } } : {}));
    try { await needClient().post(`/bots/${encodeURIComponent(botId)}/read`); } catch { /* the next bot event restores the count */ }
  },

  async send(botId, text, attachments, clientKey, revision) {
    const r = await needClient().post<{ row: Row }>(`/bots/${encodeURIComponent(botId)}/messages`, { text, attachments: attachments.map((a) => a.path), ...(clientKey ? { clientKey } : {}), ...revision });
    const th = get().threads[botId];
    if (th && r.row && r.row.generation === th.generation) set((s) => ({ threads: { ...s.threads, [botId]: applyRowsPage(s.threads[botId], { generation: th.generation, rows: [r.row] }) } }));
  },

  async stop(botId, thread) {
    await needClient().post(`/bots/${encodeURIComponent(botId)}/stop`, thread === undefined ? {} : { thread });
  },

  async decide(approvalId, decision) {
    const r = cardReq.decide(approvalId, decision);
    await needClient().post(r.path, r.body);
  },

  async answer(botId, seq, answer) {
    const r = cardReq.answer(botId, seq, answer);
    await needClient().post(r.path, r.body);
  },

  async dismissCard(botId, seq) {
    await needClient().post(cardReq.dismiss(botId, seq).path);
  },

  async continueRow(botId, seq) {
    await needClient().post(`/bots/${encodeURIComponent(botId)}/rows/${seq}/continue`);
  },

  call(method, path, body) {
    return needClient().request(method, path, method === "GET" ? undefined : body ?? {});
  },

  applyEvent(ev) {
    const s = get();
    const r = applyEvent({ bots: s.bots, live: s.live, threads: s.threads }, ev);
    if (r.state.bots !== s.bots || r.state.live !== s.live || r.state.threads !== s.threads) set(r.state);
    if (r.reloadBots) void s.loadBots();
    if (r.reloadTasks) void s.loadTasks();
    if (r.bundleOf && (s.bundles[r.bundleOf] || s.openBotId === r.bundleOf)) void s.loadBundle(r.bundleOf);
    // Opened chat in front: it is read as it comes.
    if (ev.type === "bot" && ev.bot.id === s.openBotId && appActive && ev.bot.unread > 0) void s.markRead(ev.bot.id);
    if (!usePrefs.getState().notify || usePrefs.getState().nativeNotify) return;
    // The background connection notifies while the app is not in front: not twice.
    if (!jsShouldNotify(appActive, useLive.getState().enabled)) return;
    for (const a of r.alerts) {
      if (appActive && s.openBotId === a.botId) continue;
      const bot = get().bots[a.botId];
      if (!bot) continue;
      void notifyBot(bot.id, bot.name, a.kind === "waiting" ? a.text || t("notify.waiting") : firstWords(a.text));
    }
  },
}));

async function signedIn(user: User) {
  setLocale(usePrefs.getState().locale ?? user.locale);
  useStore.setState({ user, boot: "ready", online: true });
  // A background connection, or the phone relay, that the system or an app update stopped comes back.
  liveResume();
  relayResume();
  const s = useStore.getState();
  const scope = scopeOf(s);
  await s.loadBots();
  if (!scopeCurrent(scope)) return;
  void s.loadTasks();
  startStream();
}
