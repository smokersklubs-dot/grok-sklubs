/**
 * Refonte, lot D — the rules of the Applications and Connaissances pages, kept pure (no React, no store) so
 * web/scripts/apps-knowledge.test.mjs runs them in Node: reading the server's answers (a wrong shape is a failed read,
 * never an empty page that looks fine), grouping the catalogue and the sources, the access log's words, who reads what.
 */
import type { AppCatalogEntry, AppEntry, AppsView, MarketplaceEntry } from "../../../server/src/apptypes.ts";
import type { KnowledgeHit, KnowledgeKind, KnowledgeSource, KnowledgeSourcePage } from "../../../server/src/knowledgetypes.ts";
import type { Capability } from "../../../server/src/clientshared/capabilities.ts";
import { parseCapability } from "./capabilityClient.ts";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const capOf = (v: unknown, id: string): Capability => parseCapability(v) ?? { id: id as Capability["id"], state: "temporarily_unavailable", reason: "loadFailed", action: { kind: "retry" } };

// ── Applications ─────────────────────────────────────────────────────────────────────────────────────────────────────
const APP_KINDS = new Set(["tool", "account", "channel", "telephony", "trigger"]);
const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** One connected app as the server sent it, or null (a wrong entry is left out, it never shows half-read). */
export function parseApp(v: unknown): AppEntry | null {
  if (!isObj(v) || typeof v.id !== "string" || !ID.test(v.id) || !APP_KINDS.has(str(v.kind)) || typeof v.name !== "string") return null;
  return {
    id: v.id, kind: v.kind as AppEntry["kind"], name: v.name, app: typeof v.app === "string" ? v.app : null, capability: capOf(v.capability, `app:${v.id}`),
    accounts: arr(v.accounts).filter(isObj).map((a) => ({ label: str(a.label), identity: typeof a.identity === "string" ? a.identity : null, connectedBy: str(a.connectedBy, "—"), connectedAt: num(a.connectedAt), status: (["ready", "needs_auth", "error", "connecting"].includes(str(a.status)) ? a.status : "error") as AppEntry["accounts"][number]["status"] })),
    scopes: arr(v.scopes).filter(isObj).map((s) => ({ name: str(s.name), readOnly: typeof s.readOnly === "boolean" ? s.readOnly : null, ...(typeof s.detail === "string" ? { detail: s.detail } : {}) })),
    agents: arr(v.agents).filter(isObj).filter((a) => typeof a.botId === "string").map((a) => ({ botId: a.botId as string, name: str(a.name), allowed: a.allowed === true, detail: typeof a.detail === "string" ? a.detail : null })),
    log: v.log === null ? null : arr(v.log).filter(isObj).map((l) => ({ at: num(l.at) ?? 0, botId: typeof l.botId === "string" ? l.botId : null, botName: str(l.botName, "—"), code: str(l.code), what: str(l.what), status: str(l.status) })),
  };
}

/** GET /api/apps, or null when its shape is wrong (the page then says it could not be read). */
export function parseAppsView(raw: unknown): AppsView | null {
  if (!isObj(raw) || !Array.isArray(raw.apps) || !Array.isArray(raw.catalog)) return null;
  const catalog = raw.catalog.filter(isObj).filter((c) => typeof c.id === "string" && ID.test(c.id) && typeof c.name === "string")
    .map((c): AppCatalogEntry => ({ id: c.id as string, kind: (["native", "catalog", "channel", "telephony"].includes(str(c.kind)) ? c.kind : "catalog") as AppCatalogEntry["kind"], name: c.name as string, category: str(c.category), description: str(c.description), capability: capOf(c.capability, `app:${c.id}`) }));
  const apps=raw.apps.map(parseApp).filter((a):a is AppEntry=>!!a);
  // An absent/malformed catalogue is not an empty or connected marketplace. Keep existing account data available.
  let marketplace:MarketplaceEntry[]|undefined;
  if(Array.isArray(raw.marketplace)&&raw.marketplace.length>0){
    const seen=new Set<string>(), methods=["native","oauth","manual_oauth","token","none","instance"];
    const checked:MarketplaceEntry[]=[];
    for(const c of raw.marketplace){
      if(!isObj(c)||typeof c.id!=="string"||!ID.test(c.id)||seen.has(c.id)||typeof c.name!=="string"||!c.name.trim()||
        !["native","catalog"].includes(str(c.kind))||!methods.includes(str(c.method))||typeof c.category!=="string"||typeof c.description!=="string"||
        !Array.isArray(c.connectionIds)||c.connectionIds.some(id=>typeof id!=="string"||!apps.some(a=>a.id===id&&(c.kind==="native"?a.kind==="account"&&`native-${a.app}`===c.id:a.kind==="tool"&&a.app===c.id))))break;
      const capability=capOf(c.capability,`app:${c.id}`);
      if(capability.state==="available"&&!c.connectionIds.some(id=>apps.some(a=>a.id===id&&a.capability.state==="available")))break;
      seen.add(c.id);
      checked.push({id:c.id,name:c.name,category:c.category,description:c.description,kind:c.kind as MarketplaceEntry["kind"],method:c.method as MarketplaceEntry["method"],capability,connectionIds:[...new Set(c.connectionIds as string[])]});
    }
    if(checked.length===raw.marketplace.length)marketplace=checked;
  }
  return { apps, catalog, marketplace };
}

/** The catalogue by group: channels and telephony first (they belong to the team), then the built-in apps, then the tools by category. */
export function catalogGroups(list: AppCatalogEntry[]): { key: string; entries: AppCatalogEntry[] }[] {
  const order = (c: AppCatalogEntry) => (c.kind === "channel" || c.kind === "telephony" ? "0:channels" : c.kind === "native" ? "1:native" : `2:${c.category || "other"}`);
  const groups = new Map<string, AppCatalogEntry[]>();
  for (const c of list) { const k = order(c); groups.set(k, [...(groups.get(k) ?? []), c]); }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, entries]) => ({ key: k.slice(2), entries: entries.sort((x, y) => x.name.localeCompare(y.name)) }));
}

/** « Utilisée par 2 agents sur 3 »: how many of the account's agents may use it. */
export const agentsUsing = (a: AppEntry): { n: number; total: number } => ({ n: a.agents.filter((x) => x.allowed).length, total: a.agents.length });

/** The i18n key of an access line (`journal`, `call.in`, `sms.out`, `whatsapp.in`…); anything else is shown as it came. */
export function logKey(code: string): string | null {
  if (code === "journal") return null;
  return /^(call|sms|whatsapp)\.(in|out)$/.test(code) ? `apps.log.${code}` : null;
}

/** The account's events after which the Applications pages read again. */
export const APP_EVENTS = ["capabilities", "connectors", "native", "relay", "computer"] as const;

/** A connected app's name in the reader's language when it is one of ours (telephony, a Stripe payment, an e-mail box). */
export function appName(app: Pick<AppEntry, "kind" | "name" | "app">, t: (k: never) => string): string {
  const say = t as (k: string) => string;
  if (app.kind === "telephony") return say("cap.name.telephony");
  if (app.kind === "trigger" && app.app === "stripe") return say("apps.stripeTrigger");
  if (app.kind === "channel" && app.app === "email") return say("cap.name.email");
  return app.name;
}

/** The icon of an app by its kind and what it is. */
export function appIcon(a: Pick<AppEntry, "kind" | "app">): string {
  if (a.kind === "telephony") return "phone";
  if (a.kind === "channel") return a.app === "email" ? "mail" : "chat";
  if (a.kind === "trigger") return "bolt";
  if (a.app === "gcalendar") return "calendar";
  if (a.app === "gdrive") return "folder";
  if (a.app === "searchconsole") return "chart";
  if (a.kind === "account") return "mail";
  return "plug";
}

// ── Connaissances ────────────────────────────────────────────────────────────────────────────────────────────────────
const KINDS = new Set<KnowledgeKind>(["memory", "archives", "files", "docs", "team", "teamFolder"]);
const READS = new Set(["always", "onRequest", "off", "no"]);

export function parseSource(v: unknown): KnowledgeSource | null {
  if (!isObj(v) || typeof v.id !== "string" || !ID.test(v.id) || !KINDS.has(v.kind as KnowledgeKind)) return null;
  return {
    id: v.id, kind: v.kind as KnowledgeKind, name: str(v.name), botId: typeof v.botId === "string" ? v.botId : null, count: num(v.count), updatedAt: num(v.updatedAt),
    capability: capOf(v.capability, `app:${v.id}`),
    readers: arr(v.readers).filter(isObj).filter((r) => typeof r.botId === "string" && READS.has(str(r.reads))).map((r) => ({ botId: r.botId as string, name: str(r.name), reads: r.reads as "always" })),
  };
}

export function parseSources(raw: unknown): KnowledgeSource[] | null {
  if (!isObj(raw) || !Array.isArray(raw.sources)) return null;
  return raw.sources.map(parseSource).filter((s): s is KnowledgeSource => !!s);
}

export function parseSourcePage(raw: unknown): KnowledgeSourcePage | null {
  if (!isObj(raw) || !Array.isArray(raw.items)) return null;
  const source = parseSource(raw.source);
  if (!source) return null;
  const items = raw.items.filter(isObj).filter((i) => typeof i.id === "string").map((i) => ({
    id: i.id as string, title: str(i.title), text: str(i.text), at: num(i.at), tag: str(i.tag),
    ...(typeof i.path === "string" ? { path: i.path } : {}), ...(num(i.bytes) !== null ? { bytes: num(i.bytes)! } : {}),
    ...(isObj(i.provenance) ? { provenance: { kind: (["message", "import", "learned", "unknown"].includes(str(i.provenance.kind)) ? i.provenance.kind : "unknown") as "message", ref: typeof i.provenance.ref === "string" && /^message:/.test(i.provenance.ref) ? i.provenance.ref : null, at: num(i.provenance.at), quote: str(i.provenance.quote) } } : {}),
  }));
  return { source, items, total: num(raw.total) ?? items.length, offset: num(raw.offset) ?? 0, limit: num(raw.limit) ?? 50 };
}

export function parseHits(raw: unknown): KnowledgeHit[] | null {
  if (!isObj(raw) || !Array.isArray(raw.hits)) return null;
  return raw.hits.filter(isObj).filter((h) => typeof h.sourceId === "string" && KINDS.has(h.kind as KnowledgeKind)).map((h) => ({
    sourceId: h.sourceId as string, kind: h.kind as KnowledgeKind, sourceName: str(h.sourceName), title: str(h.title), excerpt: str(h.excerpt), at: num(h.at),
    ...(isObj(h.provenance) && typeof h.provenance.ref === "string" ? { provenance: { kind: "message" as const, ref: h.provenance.ref, at: num(h.provenance.at), quote: str(h.provenance.quote) } } : {}),
    ...(typeof h.path === "string" ? { path: h.path } : {}),
  }));
}

/** The sources by kind, in the page's order: memory, document bases (collections), team notes, archives, files. */
export const SOURCE_ORDER: KnowledgeKind[] = ["memory", "docs", "team", "archives", "files", "teamFolder"];
/**
 * The agents' memories the Connaissances screen shows: those holding notes (the reference lists « 2 sources » for a
 * team of eight); every memory while none holds a note yet, so a new team still sees where notes will go.
 */
export function shownMemories(list: KnowledgeSource[]): KnowledgeSource[] {
  const all = list.filter((s) => s.kind === "memory");
  const kept = all.filter((s) => (s.count ?? 0) > 0);
  return kept.length ? kept : all;
}

/** A group's sources without the empty ones (a library with no file), all of them while every one is empty. */
export function nonEmpty(list: KnowledgeSource[]): KnowledgeSource[] {
  const kept = list.filter((s) => s.count !== 0);
  return kept.length ? kept : list;
}

export function sourceGroups(list: KnowledgeSource[]): { kind: KnowledgeKind; sources: KnowledgeSource[] }[] {
  return SOURCE_ORDER.map((kind) => ({ kind, sources: list.filter((s) => s.kind === kind || (kind === "files" && s.kind === "teamFolder")) }))
    .filter((g) => g.kind !== "teamFolder" && g.sources.length > 0);
}

/**
 * Who reads what: one row per agent, one cell per kind of source — `always` when it reads at least one source of that
 * kind, `onRequest` when only when asked, `off` when its tool family is switched off, `no` otherwise.
 */
export function readMatrix(list: KnowledgeSource[]): { botId: string; name: string; cells: Record<string, "always" | "onRequest" | "off" | "no"> }[] {
  const rank = { always: 3, onRequest: 2, off: 1, no: 0 } as const;
  const rows = new Map<string, { botId: string; name: string; cells: Record<string, "always" | "onRequest" | "off" | "no"> }>();
  for (const s of list) for (const r of s.readers) {
    const kind = s.kind === "teamFolder" ? "files" : s.kind;
    const row = rows.get(r.botId) ?? { botId: r.botId, name: r.name, cells: {} };
    if (rank[r.reads] > rank[row.cells[kind] ?? "no"]) row.cells[kind] = r.reads;
    rows.set(r.botId, row);
  }
  return [...rows.values()];
}

/** A download address for a file of a source (an agent's library or the team folder), or null. */
export function fileHref(source: Pick<KnowledgeSource, "kind" | "botId">, path: string): string | null {
  if (source.kind === "files" && source.botId) return `/api/bots/${encodeURIComponent(source.botId)}/files/download?path=${encodeURIComponent(path)}`;
  if (source.kind === "teamFolder") return `/api/team-folder/files/download?path=${encodeURIComponent(path)}`;
  return null;
}
