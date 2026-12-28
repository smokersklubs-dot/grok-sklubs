/**
 * SAMPLE DATA — dev gallery only (never shipped): the lot D answers of the « Centre de commandement » team, so the
 * Applications pages, the Connaissances sources and the agents' capabilities can be looked at and photographed without
 * a server. The capability states are computed with the server's own rules (clientshared/capabilities.ts) on sample
 * facts; every text says it is a sample and ids start with `demo_` where they are made up.
 *
 *   ?dev=gallery&section=app&view=apps                       the catalogue
 *   ?dev=gallery&section=app&view=apps&app=demo_nac_gmail    one app's page
 *   ?dev=gallery&section=app&view=knowledge                  the sources
 *   ?dev=gallery&section=app&view=knowledge&source=memory-cmd_juno   a source with the provenance of its notes
 */
import {
  agentCapabilities, appCapability, computerCapability, devicesCapability, imagesCapability, modelsCapability, optionCapability, pushServerCapability, telephonyCapability, toolCapability, videoCapability, voiceCapability,
  type AgentFacts, type Capability, type CapabilityProjection,
} from "../../../server/src/clientshared/capabilities";
import { OPTION_ROWS } from "../../../server/src/clientshared/optionscatalog";
import type { AppEntry, AppsView } from "../../../server/src/apptypes";
import type { KnowledgeHit, KnowledgeSource, KnowledgeSourcePage } from "../../../server/src/knowledgetypes";
import { NOW, type FixtureOptions } from "./fixtures";

const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const TEAM = [["cmd_juno", "Juno"], ["cmd_atlas", "Atlas"], ["cmd_nova", "Nova"], ["cmd_rio", "Rio"]] as const; // the account's own agents (Mira is shared with Léa)

function account(): Capability[] {
  return [
    modelsCapability({ ok: true, value: [{ ref: "claude-code:sonnet" }, { ref: "openrouter:google/gemini-2.5-flash" }] }),
    computerCapability({ kind: "linux", desktops: [{ open: true }, { open: true }] }),
    devicesCapability({ ok: true, value: [{ status: "online" }] }),
    voiceCapability({ ok: true, value: { mode: "server" } }, false),
    telephonyCapability({ ok: true, value: { twilio: { connected: true }, numbers: [{}], whatsapp: { connected: false } } }),
    pushServerCapability({ publicKey: "gallery", devices: 1 }),
    imagesCapability(true),
    videoCapability({ provider: null, higgsfield: false }),
    toolCapability({ id: "c_github", name: "GitHub", status: "ready" }),
    toolCapability({ id: "c_notion", name: "Notion", status: "needs_auth" }),
    appCapability({ id: "demo_nac_gmail", name: "Gmail — lea@example.com", status: "ready", app: "gmail" }),
  ];
}

const facts = (botId: string, extra: Partial<AgentFacts> = {}): AgentFacts => ({
  model: "claude-code:sonnet", models: ["claude-code:sonnet", "openrouter:google/gemini-2.5-flash"], computerMode: botId === "cmd_juno" ? "own" : "shared", disabledTools: [], families: 15,
  telephony: { connected: true, number: botId === "cmd_juno" ? "+33 1 84 80 00 00" : null },
  channels: { telegram: botId === "cmd_juno" ? "juno_exemple_bot" : null, slack: botId === "cmd_juno", discord: { connected: false, online: false }, email: false },
  tools: account().filter((c) => c.id.startsWith("tool:")).map((c) => ({ capability: c, allowed: botId !== "cmd_rio" })),
  apps: account().filter((c) => c.id.startsWith("app:")), ...extra,
});

export function capabilitiesFixture(): CapabilityProjection {
  const caps = account();
  return {
    scope: "account", botId: null, viewer: "owner", computedAt: NOW, capabilities: caps,
    options: OPTION_ROWS.map((r) => optionCapability(r, caps, true)),
    agents: TEAM.map(([id]) => ({ botId: id, capabilities: agentCapabilities(caps, facts(id, id === "cmd_nova" ? { disabledTools: ["video", "computer"] } : {})) })),
  };
}

export function agentCapabilitiesFixture(botId: string): CapabilityProjection {
  return { scope: "agent", botId, viewer: "owner", computedAt: NOW, capabilities: agentCapabilities(account(), facts(botId)), options: [], agents: [] };
}

const agents = (allowed: (id: string) => boolean, detail: (id: string) => string | null = () => null) => TEAM.map(([botId, name]) => ({ botId, name, allowed: allowed(botId), detail: detail(botId) }));

export function appsFixture(o: FixtureOptions): AppsView {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const caps = account();
  const by = (id: string) => caps.find((c) => c.id === id)!;
  const apps: AppEntry[] = [
    {
      id: "demo_nac_gmail", kind: "account", name: "Gmail — lea@example.com", app: "gmail", capability: by("app:demo_nac_gmail"),
      accounts: [{ label: "lea@example.com", identity: "lea@example.com", connectedBy: "Léa", connectedAt: NOW - 30 * D, status: "ready" }],
      scopes: ["https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/gmail.send", "openid", "email"].map((name) => ({ name, readOnly: null })),
      agents: agents(() => true), log: [
        { at: NOW - 12 * MIN, botId: "cmd_juno", botName: "Juno", code: "journal", what: L("Recherche « facture emballages » (exemple)", "Search “packaging invoice” (sample)"), status: "done" },
        { at: NOW - 3 * H, botId: "cmd_atlas", botName: "Atlas", code: "journal", what: L("Brouillon de réponse au fournisseur (exemple)", "Draft reply to the supplier (sample)"), status: "done" },
        { at: NOW - D, botId: "cmd_juno", botName: "Juno", code: "journal", what: L("Envoi refusé : en attente de ton accord (exemple)", "Send refused: waiting for your OK (sample)"), status: "denied" },
      ],
    },
    {
      id: "c_github", kind: "tool", name: "GitHub", app: "github", capability: by("tool:c_github"),
      accounts: [{ label: "GitHub", identity: "api.githubcopilot.com", connectedBy: "Léa", connectedAt: NOW - 12 * D, status: "ready" }],
      scopes: [{ name: "search_repositories", readOnly: true }, { name: "get_file_contents", readOnly: true }, { name: "create_issue", readOnly: false }, { name: "create_pull_request", readOnly: false }],
      agents: agents((id) => id !== "cmd_rio"), log: [],
    },
    {
      id: "c_notion", kind: "tool", name: "Notion", app: "notion", capability: by("tool:c_notion"),
      accounts: [{ label: "Notion", identity: "mcp.notion.com", connectedBy: "Léa", connectedAt: NOW - 2 * D, status: "needs_auth" }],
      scopes: [], agents: agents((id) => id !== "cmd_rio"), log: [],
    },
    {
      id: "telephony", kind: "telephony", name: "Telephony", app: "telephony", capability: by("telephony"),
      accounts: [{ label: "Twilio", identity: "…a1b2", connectedBy: "Léa", connectedAt: null, status: "ready" }],
      scopes: [{ name: "+33 1 84 80 00 00", readOnly: null, detail: "voice,sms" }],
      agents: agents((id) => id === "cmd_juno", (id) => (id === "cmd_juno" ? "+33 1 84 80 00 00" : null)), log: [
        { at: NOW - 40 * MIN, botId: "cmd_juno", botName: "Juno", code: "sms.out", what: "+33 6 00 00 00 00", status: "delivered" },
        { at: NOW - 5 * H, botId: "cmd_juno", botName: "Juno", code: "call.in", what: "+33 6 00 00 00 01", status: "completed" },
      ],
    },
    {
      id: "channel-telegram", kind: "channel", name: "Telegram", app: "telegram", capability: { id: "channel:telegram", state: "available", reason: "channelReady", action: null, params: { name: "Telegram" } },
      accounts: [{ label: "Juno", identity: "@juno_exemple_bot", connectedBy: "Léa", connectedAt: null, status: "ready" }],
      scopes: [{ name: L("Équipe ventes (exemple)", "Sales team (sample)"), readOnly: null, detail: "Juno · allowed" }],
      agents: agents((id) => id === "cmd_juno", (id) => (id === "cmd_juno" ? "@juno_exemple_bot" : null)), log: null,
    },
  ];
  const need = (id: string, name: string, category: string, description: string, kind: "native" | "catalog" = "catalog") =>
    ({ id, kind, name, category, description, capability: { id: `tool:${id}` as const, state: "needs_setup" as const, reason: "appNotConnected" as const, action: { kind: "connectors" as const, catalogId: id }, params: { name } } });
  const catalog: AppsView["catalog"] = [
      need("native-gcalendar", "Google Calendar", L("Agenda", "Calendar"), L("Lire et créer des événements, trouver des créneaux.", "Read and create events, find free slots."), "native"),
      need("native-gdrive", "Google Drive", L("Fichiers", "Files"), L("Chercher, lire et déposer des fichiers.", "Search, read and upload files."), "native"),
      need("native-outlook", "Outlook", L("E-mail", "Email"), L("Lire, chercher et envoyer des e-mails.", "Read, search and send email."), "native"),
      need("native-searchconsole", "Search Console", "SEO", L("Requêtes, pages et indexation de ton site.", "Queries, pages and indexing of your site."), "native"),
      need("stripe", "Stripe", "Business", L("Paiements, clients et factures.", "Payments, customers and invoices.")),
      need("composio-connect", "Composio Connect", "Tools", L("Des actions dans tes applications via Composio.", "Actions across your apps through Composio.")),
      { id: "channel-discord", kind: "channel", name: "Discord", category: "channel", description: "", capability: { id: "channel:discord", state: "needs_setup", reason: "channelNoAgent", action: { kind: "agentSettings", tab: "channels" }, params: { name: "Discord" } } },
      { id: "channel-email", kind: "channel", name: "E-mail", category: "channel", description: "", capability: { id: "channel:email", state: "needs_setup", reason: "channelNoAgent", action: { kind: "agentSettings", tab: "channels" }, params: { name: "E-mail" } } },
    ];
  const marketplace:NonNullable<AppsView["marketplace"]>=catalog.filter(c=>c.kind==="native"||c.kind==="catalog").map(c=>({...c,kind:c.kind as "native"|"catalog",method:c.kind==="native"?"native":c.id==="stripe"?"token":"oauth",connectionIds:[]}));
  for(const a of apps.filter(a=>a.kind==="account"||a.kind==="tool")){
    if(!a.app)continue;
    const id=a.kind==="account"?`native-${a.app}`:a.app;
    if(marketplace.some(m=>m.id===id))continue;
    marketplace.push({...need(id,a.name.split(" — ")[0]??a.name,L("Connecteurs","Connectors"),"",a.kind==="account"?"native":"catalog"),kind:a.kind==="account"?"native":"catalog",method:a.kind==="account"?"native":"oauth",capability:a.capability,connectionIds:[a.id]});
  }
  return {apps,catalog,marketplace};
}

const ok = (id: string): Capability => ({ id: `app:${id}`, state: "available", reason: "ready", action: null });
const reads = (map: Partial<Record<string, "always" | "onRequest" | "off" | "no">>) => TEAM.map(([botId, name]) => ({ botId, name, reads: map[botId] ?? "no" }));

export function knowledgeFixture(o: FixtureOptions): KnowledgeSource[] {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  return [
    { id: "memory-cmd_juno", kind: "memory", name: "Juno", botId: "cmd_juno", count: 42, updatedAt: NOW - 20 * MIN, capability: ok("memory"), readers: reads({ cmd_juno: "always" }).filter((r) => r.botId === "cmd_juno") },
    { id: "memory-cmd_atlas", kind: "memory", name: "Atlas", botId: "cmd_atlas", count: 17, updatedAt: NOW - 3 * H, capability: ok("memory"), readers: reads({ cmd_atlas: "always" }).filter((r) => r.botId === "cmd_atlas") },
    { id: "docs-section-demo_sec", kind: "docs", name: L("Boutique (exemple)", "Shop (sample)"), botId: null, count: 6, updatedAt: NOW - 2 * D, capability: ok("docs"), readers: reads({ cmd_juno: "always", cmd_atlas: "always" }).filter((r) => r.reads !== "no") },
    { id: "team-workspace-demo_ws", kind: "team", name: L("Studio (exemple)", "Studio (sample)"), botId: null, count: 12, updatedAt: NOW - 5 * H, capability: ok("team"), readers: reads({ cmd_juno: "always", cmd_nova: "always" }) },
    { id: "archives-cmd_juno", kind: "archives", name: "Juno", botId: "cmd_juno", count: 128, updatedAt: null, capability: ok("archives"), readers: reads({ cmd_juno: "onRequest" }).filter((r) => r.botId === "cmd_juno") },
    { id: "files-cmd_juno", kind: "files", name: "Juno", botId: "cmd_juno", count: 9, updatedAt: null, capability: ok("files"), readers: reads({ cmd_juno: "always" }).filter((r) => r.botId === "cmd_juno") },
    { id: "files-cmd_nova", kind: "files", name: "Nova", botId: "cmd_nova", count: 4, updatedAt: null, capability: ok("files"), readers: reads({ cmd_nova: "off" }).filter((r) => r.botId === "cmd_nova") },
    { id: "team-folder", kind: "teamFolder", name: "~/team", botId: null, count: null, updatedAt: NOW - 9 * D, capability: ok("teamFolder"), readers: reads({ cmd_juno: "always", cmd_atlas: "always", cmd_nova: "off" }) },
  ];
}

export function knowledgePageFixture(o: FixtureOptions, id: string): KnowledgeSourcePage | null {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const source = knowledgeFixture(o).find((s) => s.id === id);
  if (!source) return null;
  if (source.kind === "memory") {
    const items = [
      { id: "demo_mem1", title: "", text: L("Préfère recevoir le point du matin avant 8 h (exemple).", "Prefers the morning summary before 8 am (sample)."), at: NOW - 20 * MIN, tag: "chat",
        provenance: { kind: "message" as const, ref: "message:cmd_juno:1:3", at: NOW - 21 * MIN, quote: L("Envoie-moi le point avant 8 h, s’il te plaît", "Send me the summary before 8 am, please") } },
      { id: "demo_mem2", title: "", text: L("Le fournisseur d’emballages principal est Cartonix (exemple).", "The main packaging supplier is Cartonix (sample)."), at: NOW - 2 * D, tag: "chat",
        provenance: { kind: "unknown" as const, ref: null, at: null, quote: L("on travaille surtout avec Cartonix", "we mostly work with Cartonix") } },
      { id: "demo_mem3", title: "", text: L("Pour les devis, toujours joindre les conditions de livraison (exemple).", "For quotes, always attach the delivery terms (sample)."), at: NOW - 6 * D, tag: "learned", provenance: { kind: "learned" as const, ref: null, at: null, quote: "" } },
      { id: "demo_mem4", title: "", text: L("Notes importées de dot (exemple).", "Notes imported from dot (sample)."), at: NOW - 30 * D, tag: "import", provenance: { kind: "import" as const, ref: null, at: null, quote: "" } },
    ];
    return { source, items, total: source.count ?? items.length, offset: 0, limit: 50 };
  }
  if (source.kind === "files" || source.kind === "teamFolder") {
    const items = [
      { id: "/rapports", title: "rapports", text: "", at: NOW - D, tag: "dir", path: "rapports", bytes: 0 },
      { id: "/devis-cartonix.pdf", title: L("devis-cartonix-exemple.pdf", "cartonix-quote-sample.pdf"), text: "", at: NOW - 2 * D, tag: "file", path: "devis-cartonix.pdf", bytes: 184_000 },
      { id: "/notes.md", title: "notes.md", text: "", at: NOW - 3 * H, tag: "file", path: "notes.md", bytes: 2_400 },
    ];
    return { source, items, total: items.length, offset: 0, limit: 50 };
  }
  const items = [
    { id: "demo_k1", title: L("Léa", "Léa"), text: L("Les remises de fin d’année s’arrêtent le 31 décembre (exemple).", "Year-end discounts stop on 31 December (sample)."), at: NOW - 5 * H, tag: source.kind === "team" ? "active" : source.kind === "archives" ? "chatgpt" : "doc" },
  ];
  return { source, items, total: items.length, offset: 0, limit: 50 };
}

export function knowledgeSearchFixture(o: FixtureOptions, q: string): KnowledgeHit[] {
  const page = knowledgePageFixture(o, "memory-cmd_juno")!;
  const needle = q.toLowerCase();
  return page.items.filter((i) => i.text.toLowerCase().includes(needle) || needle.length < 3).map((i) => ({ sourceId: "memory-cmd_juno", kind: "memory", sourceName: "Juno", title: "", excerpt: i.text, at: i.at, ...(i.provenance?.ref ? { provenance: i.provenance } : {}) }));
}

/** The gallery's answers for lot D (null: not one of these paths). */
export function appsKnowledgeGet(o: FixtureOptions, path: string, params: URLSearchParams): unknown | undefined {
  if (path === "/capabilities") return capabilitiesFixture();
  const agent = /^\/bots\/([^/]+)\/capabilities$/.exec(path);
  if (agent) return agentCapabilitiesFixture(decodeURIComponent(agent[1]));
  if (path === "/apps") return appsFixture(o);
  const app = /^\/apps\/([^/]+)$/.exec(path);
  if (app) { const a = appsFixture(o).apps.find((x) => x.id === decodeURIComponent(app[1])); return a ? { app: a } : null; }
  if (path === "/knowledge") return { sources: knowledgeFixture(o) };
  if (path === "/knowledge/search") return { hits: knowledgeSearchFixture(o, params.get("q") ?? "") };
  const source = /^\/knowledge\/sources\/([^/]+)$/.exec(path);
  if (source) return knowledgePageFixture(o, decodeURIComponent(source[1]));
  return undefined;
}
