/**
 * The gallery's « app » page (section=app): the real signed-in shell — destinations sidebar (rail on a tablet, bottom bar
 * and « Plus » on a phone), Accueil and its tabs, Conversations, Missions, Créations, Connaissances, Agents,
 * Applications — on the « Centre de commandement » team (commandFixtures.ts), the Today report and a conversation, so
 * the redesign (docs/experience/MISE-EN-OEUVRE.md) can be looked at and photographed at 390, 768 and 1440 px.
 *
 *   ?dev=gallery&section=app&embed=1               Accueil
 *   &view=conversations|agents|apps|knowledge|missions|creations|decisions|command|today   another screen
 *   &mission=demo_mis_pack, &creation=demo_cre_pack   a mission's or a création's page (sample data, workFixtures.ts)
 *   &settings=general                              Réglages open on a section
 *   &plus=1                                        (phone) the « Plus » sheet open
 *   &offline=1                                     the connection to the server lost
 *   &creation=demo_cre_site [&draft=1]             lot C: the Atelier (with a draft kept on v2: banner, conflict)
 *   &view=agents&agent=cmd_juno                    lot C: an agent's profile
 *   &view=apps[&app=demo_nac_gmail], &view=knowledge[&source=memory-cmd_juno]   lot D (appsKnowledgeFixtures.ts)
 */
import { useEffect, useState } from "react";
import { Shell } from "../App";
import { useStore } from "../store";
import type { AppSection } from "../store";
import type { CheckinSettings, Profile, PushState, ReliabilitySettings, RulesState, UsageCapsView, UsageFigures, UsageKeysView, UsageSummary, VoiceSettings } from "../types";
import type { PerTaskReport } from "../lib/pertask";
import { mediaFixture } from "./GalleryMedia"; // Réglages → Clés → Création, empty
import { chatRows, GALLERY_BOT_ID, NOW, type FixtureOptions } from "./fixtures";
import { commandFixture, commandStoreState } from "./commandFixtures";
import { galleryFile, workFixture, workGet } from "./workFixtures"; // lot B: sample missions and créations
import { setGalleryFileSource } from "../lib/missionView";
import { seedAtelierDraft } from "./atelierFixtures"; // lot C
import { appsKnowledgeGet } from "./appsKnowledgeFixtures"; // lot D
import { xfieldToday } from "./xfieldFixtures"; // X-Field pages

const MIN = 60_000;
const JUNO = "cmd_juno";
/** A month without any use (usagefigures.ts). */
const NO_USE: UsageFigures = { inputTokens: 0, outputTokens: 0, turns: 0, costUsd: 0, unknownTokens: 0, estimatedUsd: 0, equivalentUsd: 0, savedUsd: 0, reasoningTokens: 0, durationMs: 0, noEquivalentTokens: 0 };

/** The few answers the shell needs that the shared fake server does not give (models, voice, tools…). */
function installAppApi(o: FixtureOptions): void {
  const inner = window.fetch.bind(window);
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const work = workFixture(o);
  setGalleryFileSource(galleryFile);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    const path = url.pathname.slice(4);
    if ((init?.method ?? "GET").toUpperCase() === "GET" && url.pathname.startsWith("/api/")) {
      { const ak = appsKnowledgeGet(o, path, url.searchParams); if (ak !== undefined) return ak === null ? new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: { "Content-Type": "application/json" } }) : json(ak); } // lot D (appsKnowledgeFixtures.ts)
      if (path === "/models") return json({ models: [{ ref: "claude-code:sonnet", provider: "claude-code", model: "sonnet", kind: "subscription", engine: "claude-code" }, { ref: "openrouter:google/gemini-2.5-flash", provider: "openrouter", model: "google/gemini-2.5-flash", kind: "api" }] });
      // /voice and /push in full (voice/providers.ts DEFAULT_VOICE, push.ts DEFAULT_PUSH): Réglages → Voix and
      // Notifications read `settings`, which used to be `{}` here (scripts/gallery-settings-phone.test.mjs).
      if (path === "/voice") return json({ status: { mode: "server", stt: "whisper-cpp", tts: "piper", reason: "" }, settings: { mode: "auto", stt: { provider: "whisper-cpp", url: "", model: "", language: "auto", hasKey: false }, tts: { provider: "piper", url: "", model: "", voice: "", hasKey: false }, bargeIn: { enabled: true, minSpeechMs: 250 }, fish: { hasKey: false }, elevenlabs: { hasKey: false } } satisfies VoiceSettings });
      if (path === "/push") return json({ publicKey: "gallery", devices: [], settings: { kinds: { needs: true, gem: true, reply: true, routine: true, computer: true, nudge: true, announce: true }, quiet: { enabled: false, start: "22:00", end: "07:00", timezone: "Europe/Paris" }, deskIdleSec: 30 }, currentId: null } satisfies PushState & { currentId: string | null });
      // Réglages → Compte and Modèles (&settings=account|models), as the server answers Léa, a member who does not own
      // the server: the shared fake server's catch-all `{}` made TwoFactorSettings, ModelsSection and their neighbours
      // throw (scripts/gallery-settings-phone.test.mjs). Owner-only routes answer 403, as the real ones do.
      if (["/settings/smtp", "/settings/google-login", "/server/update", "/settings/backup"].includes(path)) return new Response(JSON.stringify({ error: L("Réservé au propriétaire du serveur.", "Only the owner of this server can see this.") }), { status: 403, headers: { "Content-Type": "application/json" } });
      if (path === "/account/email") return json({ email: "lea@example.com", pending: null, mail: false, hasPassword: true, twoFactor: false }); // accountmail.ts
      if (path === "/account/2fa") return json({ twoFactor: { enabled: false, enabledAt: null, recoveryLeft: 0, hasPassword: true }, sessions: 2 }); // twofactor.ts
      if (path === "/account/deletion") return json({ needsPassword: true }); // accountdeletion.ts
      if (path === "/auth/google/status") return json({ enabled: false }); // googlelogin.ts: sign-in with Google not set up
      if (path === "/account/google") return json({ enabled: false, linked: false, email: null, hasPassword: true });
      if (path === "/reliability") return json({ fallbackModels: [], maxRetries: 3, maxContinuations: 3, mutualAid: true, freeRelay: true, envFallbacks: [], freeDefaults: ["openrouter:google/gemini-2.5-flash"] } satisfies ReliabilitySettings); // routes.ts reliabilityOf
      if (path === "/openrouter/status") return json({ connected: false, viaSignIn: false, own: null, shared: { eligible: true, available: true, usedToday: 4, cap: 50, poolRemaining: null }, links: { credits: "https://openrouter.ai/settings/credits", keys: "https://openrouter.ai/settings/keys", privacy: "https://openrouter.ai/settings/privacy" } }); // openrouteroauth.ts, not connected
      if (path === "/connect-subscription") return json({ allowed: true, why: null, whyText: null, personalChatGPT: false, personalConnected: false, bots: [{ id: JUNO, name: "Juno", primary: true }], mainBotId: JUNO }); // subscriptionconnect.ts
      if (path === "/freellmapi") return json({ available: false, freeRef: "", dailyLimit: 0, providers: [] }); // freellmapi.ts: not installed
      if (path === "/monservice") return json({ slot: null, server: false }); // monserviceroutes.ts
      if (path === "/model-groups") return json({ editable: true, groups: [] }); // modelgrouproutes.ts
      if (path === "/model-quota") return json({ keys: [] });
      if (path === "/api-providers") return json({ providers: [], presets: {} }); // routes.ts: no provider of one's own
      if (path === "/model-prices") return json({ owner: false, unknownEstimate: { input: 3, output: 15, cached: 0.3 }, checkedOn: "2026-12-01", models: [] }); // routes.ts serverModelPrices
      // The other Réglages sections (&settings=rules|keys|usage|checkins|activity|team|workspaces), empty as for a new
      // account: the catch-all `{}` made each of them throw.
      if (path === "/rules") return json({ rules: [], reviewerModel: "", unattended: "ask", auxModel: "", changes: [] } satisfies RulesState); // routes.ts rulesState
      if (path === "/media-keys") return json(mediaFixture(o, true)); // mediaroutes.ts (GalleryMedia.tsx's empty case)
      if (path === "/health/credentials") return json({ items: [] }); // routes.ts healthList
      if (path === "/checkins") return json({ enabled: false, times: ["09:00"], timezone: "Europe/Paris" } satisfies CheckinSettings); // routes.ts publicCheckins
      if (path === "/journal") return json({ entries: [], totals: { lines: 0, costUsd: 0, byDecision: {} } }); // journal.ts
      if (path === "/mission-boards") return json({ boards: [] }); // mission-board-routes.ts
      if (path === "/workspaces") return json({ workspaces: [] }); // routes.ts workspaces.listFor
      if (path === "/profile") return json({ profile: { name: "Léa", timezone: "Europe/Paris", company: "", preferences: "", updatedAt: null } satisfies Profile }); // routes.ts settings.profile
      if (path === "/rules/lists") return json({ allow: [], block: [] }); // the reviewer's lists (ReviewLists.tsx)
      if (path === "/spend") return json({ settings: { checkpointUsd: 5 } }); // routes.ts settings.spend
      if (path === "/usage/keys") return json({ rows: [], switches: [] } satisfies UsageKeysView); // modelgrouproutes.ts usageKeys
      if (path === "/usage/computer-hours") return json({ month: new Date(NOW).toISOString().slice(0, 7), usedHours: 0, capHours: null, ownCapHours: null, operatorCapHours: null, reached: false }); // computerhoursroutes.ts
      if (path === "/usage/per-task") { const none = { tasks: 0, kinds: { routine: 0, background: 0, board: 0 }, time: { value: null, n: 0 }, cost: { value: null, n: 0 }, tokens: { value: null, n: 0 } }; return json({ windowDays: 7, minTasks: 3, current: none, previous: none, trend: { time: null, cost: null, tokens: null }, days: [] } satisfies PerTaskReport); } // usagepertask.ts
      if (path === "/usage-metrics") return json({ metrics: { bots: Object.keys(useStore.getState().bots).length, rooms: 0, connectors: 3, messages: { user: 0, assistant: 0 }, messages24h: 0, tokens: { input: 0, output: 0, cached: 0 }, costUsd: 0, costUsd30d: 0, tokens24h: 0, approvalsPending: 0, routineRuns: { ok: 0, failed: 0, other: 0 } } }); // chatplusroutes.ts usageMetrics
      if (path === "/voice/bots") return json({ bots: [], piper: { available: true }, fish: { hasKey: false } }); // voice/routes.ts
      if (path === "/voice/realtime") return json({ realtime: { enabled: false, model: "", voice: "", available: false, reason: "no key" }, models: [], voices: [] }); // voice/routes.ts realtimeView
      if (path === "/reminder-call") return json({ configured: false, enabled: false, accountSid: "", username: "", from: "", to: "", hasSecret: false, callsToday: 0 }); // modelplusroutes.ts reminderView
      // Lot C, an agent's profile: its voice, channels and the night shift (sample answers).
      if (/^\/bots\/[^/]+\/voice\/choice$/.test(path)) return json({ choice: null, account: { provider: "piper", voice: "" }, fish: { hasKey: false }, kokoro: { available: false }, piper: { available: true }, current: { auto: true, voiceName: "Siwis", gender: null }, status: { mode: "server", stt: "whisper-cpp", tts: "piper", reason: "" } });
      if (/^\/bots\/[^/]+\/channels$/.test(path)) return json({ slack: { connected: true, team: "Exemple", botUser: "juno" }, discord: { connected: false }, imap: { connected: false }, contacts: [], groups: [] });
      if (/^\/bots\/[^/]+\/engine$/.test(path)) return json({ engines: [] });
      // Developer Studio (DeveloperStudio.tsx): the hosted-service case — terminal off with its reason, no live preview.
      if (/^\/bots\/[^/]+\/developer$/.test(path)) return json({ computer: "linux", shell: true, terminal: { on: false, off: "hosted" }, livePreview: { on: false, off: "origin" }, runningJobs: 0, sshComputers: 0, ssh: true, worktrees: true, export: { maxFiles: 2000, maxBytes: 52428800, maxDepth: 24 } });
      if (/^\/bots\/[^/]+\/no-memory$/.test(path)) return json({ seqs: [] }); // the messages kept out of memory (lib/messageMemory.ts): none
      // Réglages → Consommation: a month of sample figures (fictitious).
      if (path === "/usage") { const f = (costUsd: number, turns: number) => ({ ...NO_USE, costUsd, inputTokens: turns * 5200, outputTokens: turns * 900, turns, equivalentUsd: costUsd * 3.4, savedUsd: costUsd * 2.4 }); return json({ month: "2026-12", totals: f(12.4, 186), byBot: [{ botId: JUNO, name: "Juno", ...f(8.1, 120) }, { botId: "cmd_atlas", name: "Atlas", ...f(4.3, 66) }], unknownModels: [], budgetUsd: 30, subscriptions: [], nearBudget: false } satisfies UsageSummary); }
      // The other spending blocks have no sample here: a 404 shows them empty instead of with a wrong shape.
      if ((path.startsWith("/usage/") && path !== "/usage/caps" && path !== "/usage/daily") || path === "/spend") return new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: { "Content-Type": "application/json" } });
      if (path === "/usage/caps") { const z = { usd: 0, tokens: 0 }; return json({ timezone: "Europe/Paris", dayKey: "2026-12-21", monthKey: "2026-12", dayResetAt: NOW + 6 * 60 * MIN, monthResetAt: NOW + 10 * 24 * 60 * MIN, owner: true, account: { today: { usd: 0.8, tokens: 41000 }, month: { usd: 12.4, tokens: 1134600 }, caps: [] }, bots: Object.values(useStore.getState().bots).map((b) => ({ botId: b.id, name: b.name, today: z, month: z, caps: [] })), budget: { usd: 30, spentUsd: 12.4, resetAt: NOW + 10 * 24 * 60 * MIN } } satisfies UsageCapsView); }
      if (path === "/night-shift") return json({ enabled: true, start: "22:00", end: "07:00", summaryAt: "07:00", heavy: true, botIds: [], who: "lead", push: true, timezone: "Europe/Paris", inNight: false, nextStart: null });
      { const w = workGet(work, path, url.searchParams); if (w) return json(w); } // Missions and Créations (workFixtures.ts)
      if (path === "/tasks") return json({ tasks: [
        { id: "t1", botId: "cmd_atlas", title: L("Article de blog : guide des tailles", "Blog post: size guide"), state: "needs_input", note: L("Attend ton accord pour publier", "Waiting for your OK to publish"), createdAt: NOW - 3 * 60 * MIN, updatedAt: NOW - 6 * MIN },
        { id: "t2", botId: JUNO, title: L("Trouver trois fournisseurs d'emballages moins chers", "Find three cheaper packaging suppliers"), state: "working", note: "", createdAt: NOW - 2 * 60 * MIN, updatedAt: NOW - MIN },
        { id: "t3", botId: "cmd_nova", title: L("12 visuels pour Instagram", "12 visuals for Instagram"), state: "done", note: "", createdAt: NOW - 6 * 60 * MIN, updatedAt: NOW - 5 * 60 * MIN },
      ] });
      if (path === "/livedocs") return json({ docs: [] });
      if (path === "/connectors") return json({ connectors: useStore.getState().connectors ?? [] });
      if (path === "/native") return json(useStore.getState().native ?? { apps: [], vendors: [], accounts: [] });
      // The Today report and « Décisions » name the gallery's own bot: here it is Juno of the command team.
      if (path === "/today" && new URLSearchParams(location.search).get("mock") === "xfield") return json(xfieldToday(o)); // the X-Field mockups (xfieldFixtures.ts)
      if (path === "/today" || path === "/inbox") {
        const text = await (await inner(input, init)).text();
        return new Response(text.split(GALLERY_BOT_ID).join(JUNO), { status: 200, headers: { "Content-Type": "application/json" } });
      }
    }
    return inner(input, init);
  };
}

export function GalleryApp({ o }: { o: FixtureOptions }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    installAppApi(o);
    const p = new URLSearchParams(location.search);
    const team = commandStoreState(commandFixture({ ...o, empty: false }));
    const live = team.live;
    // The command team's bots, completed with what an open conversation reads (voice, tools, generation).
    const bots = Object.fromEntries(Object.entries(team.bots).map(([id, b]) => [id, { ...b, model: b.model ?? "claude-code:sonnet", instructions: b.instructions ?? "", description: b.description ?? "", autonomy: b.autonomy ?? "balanced", disabledTools: b.disabledTools ?? [], fallbackModels: b.fallbackModels ?? null, telegram: b.telegram ?? null, voice: { lang: "auto" } }]));
    const rows = chatRows(o).map((r) => ({ ...r, botId: JUNO }));
    useStore.setState({
      user: { id: "gallery-user", email: "lea@example.com", name: "Léa", locale: o.lang },
      boot: "ready", bots, live, selectedId: JUNO, detailsOpen: false, online: p.get("offline") !== "1", sentinel: true,
      threads: { [JUNO]: { generation: 1, rows, loaded: true, loading: false, loadingEarlier: false, hasMore: false, error: null } },
      computer: { kind: "linux", browser: true, desktops: [{ botId: JUNO, open: true, url: null, lastUsedAt: NOW - MIN }, { botId: "cmd_atlas", open: true, url: null, lastUsedAt: NOW - 6 * MIN }], maxDesktops: 5 },
      connectors: [
        { id: "c_github", name: "GitHub", url: "https://api.githubcopilot.com/mcp/", hasToken: true, auth: "oauth", status: "ready", error: null, tools: [] },
        { id: "c_notion", name: "Notion", url: "https://mcp.notion.com/mcp", hasToken: false, auth: "oauth", status: "needs_auth", error: null, tools: [] },
        { id: "c_linear", name: "Linear", url: "https://mcp.linear.app/sse", hasToken: true, auth: "token", status: "error", error: "502", errorStatus: 502, tools: [] },
      ],
      native: { apps: [], vendors: [], accounts: [{ id: "na_gmail", app: "gmail", label: "", name: "Gmail — lea@example.com", identity: "lea@example.com", status: "ready", error: null, createdAt: NOW - 30 * 24 * 60 * MIN }] },
      imageGeneration: true, video: { provider: null, higgsfield: false },
    } as never);
    if (p.get("draft") === "1") seedAtelierDraft(o); // lot C: a draft on an older version (the banner, the conflict)
    const settings = p.get("settings");
    if (settings) useStore.getState().openAppSettings(settings as AppSection);
    setReady(true);
    if (p.get("plus") === "1") window.setTimeout(() => document.querySelector<HTMLButtonElement>('.phone-bar [data-dest="more"]')?.click(), 300);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return null;
  return <Shell />;
}
