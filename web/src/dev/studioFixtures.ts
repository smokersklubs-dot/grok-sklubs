/**
 * The gallery's sample answers for the screens of the « app » section that read their own data (dev/GalleryApp.tsx):
 * the task follow-up and the agenda (`/continuity…`, Continuity.tsx and AgendaView.tsx), Social Studio (`/social/…`)
 * and Automatisations (`/workflow-…`). Without them the shared fake server answers `{}` and those screens stop with a
 * display error. Fictitious data only (Léa's recycled-cardboard box shop, the « Centre de commandement » team of
 * commandFixtures.ts): no real account, company or person. Development only.
 */
import type { FixtureOptions } from "./fixtures";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const mondayOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
/** A time of the current week: `day` 0 = Monday, `h` in local hours (14.5 = 14 h 30). */
const at = (day: number, h: number) => { const d = new Date(mondayOf(Date.now())); d.setDate(d.getDate() + day); return d.getTime() + h * HOUR; };
/** A round time `days` from today (negative: before), `h` in local hours: stable screenshots whatever the hour. */
const fromToday = (days: number, h: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime() + h * HOUR; };

/** `/continuity`: the tracked tasks (follow-up on Aujourd'hui, the week of the agenda) and the conversation queues. */
function continuity(o: FixtureOptions) {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const now = Date.now();
  const task = (id: string, bot: string, title: string, extra: Record<string, unknown>) => ({
    id, bot, thread: 0, title, note: "", updated: now - 2 * HOUR, rev: 3, state: "working", next: "", reason: "", proof: "",
    due: null, draft: null, resume: null, checked: null, queue: null, stale: false, start: null, end: null, ownerPlanned: false, ...extra,
  });
  return {
    scheduler: true,
    queues: [],
    items: [
      task("ct_devis", "cmd_juno", L("Comparer les devis reçus", "Compare the quotes received"), { start: at(0, 9), end: at(0, 11), next: L("Classer les trois devis par prix livré", "Rank the three quotes by delivered price") }),
      task("ct_posts", "cmd_nova", L("Calendrier des posts", "Post calendar"), { start: at(1, 14), end: at(1, 16) }),
      task("ct_guide", "cmd_atlas", L("Guide des tailles : relecture", "Size guide: review"), { start: at(2, 10), end: at(2, 12.5), due: at(2, 17), state: "needs_input", note: L("Attend ton accord sur le tableau des tailles", "Waiting for your OK on the size table") }),
      task("ct_janvier", "cmd_juno", L("Préparer la commande de janvier", "Prepare the January order"), { start: at(3, 18), end: at(3, 20), ownerPlanned: true }),
      task("ct_relance", "cmd_juno", L("Relancer l'imprimeur", "Chase the printer"), { start: at(4, 15), end: at(4, 17), due: at(4, 12) }),
      task("ct_tickets", "cmd_orbit", L("Import des tickets", "Ticket import"), { start: at(4, 9), end: at(4, 10.5), due: at(5, 10) }),
    ],
  };
}

/** `/continuity/availability`: « Mes disponibilités » (minutes from midnight; the weekend off) and the last replanning. */
function availability(o: FixtureOptions) {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const now = Date.now();
  const day: [number, number] = [9 * 60, 19 * 60];
  return {
    days: [day, day, day, [9 * 60, 21 * 60], [9 * 60, 17 * 60], "off", "off"], tz: "Europe/Paris", updatedAt: now - 3 * DAY,
    recent: [
      { task: "ct_relance", title: L("Relancer l'imprimeur", "Chase the printer"), bot: "cmd_juno", at: now - 2 * HOUR, start: at(4, 15) },
      { task: "ct_devis", title: L("Comparer les devis reçus", "Compare the quotes received"), bot: "cmd_juno", at: now - 2 * HOUR - 2 * MIN, start: at(0, 9) },
      { task: "ct_janvier", title: L("Préparer la commande de janvier", "Prepare the January order"), bot: "cmd_juno", at: now - 2 * HOUR - 4 * MIN, start: at(3, 18) },
    ],
  };
}

/** Social Studio: three sample accounts, four posts around today, one campaign. */
function social(o: FixtureOptions, path: string) {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const now = Date.now();
  const iso = (t: number) => new Date(t).toISOString();
  const acc = (id: string, network: string, handle: string, displayName: string, status = "connected") => ({ id, network, externalId: id, handle, displayName, scopes: [], meta: {}, status, lastError: null, expiresAt: null });
  const accounts = [acc("sa_ig", "instagram", "@atelier.lea", "Atelier Léa"), acc("sa_li", "linkedin", "Atelier Léa", "Atelier Léa"), acc("sa_tt", "tiktok", "@atelierlea", "Atelier Léa", "needs_reauth")];
  const delivery = (a: (typeof accounts)[number], status: string) => ({ accountId: a.id, network: a.network, handle: a.handle, variant: {}, contentHash: "gallery", status, externalId: null, externalUrl: null, remoteStatus: null, attempts: 0, nextTryAt: null, lastError: null, publishedAt: status === "published" ? now - DAY : null, verifiedAt: null, approval: null, issues: [], metrics: null });
  const post = (id: string, title: string, when: number | null, status: string, a: (typeof accounts)[number] | null, createdBy = "user") => ({
    id, campaignId: id === "sp_3" ? "sc_noel" : null, title, text: `${title} — ${L("boîtes en carton recyclé, pliées à l'atelier.", "recycled cardboard boxes, folded in the workshop.")}`, link: "", firstComment: "", media: [],
    scheduledAt: when === null ? null : iso(when), createdBy, revision: 1, createdAt: now - 3 * DAY, updatedAt: now - DAY, status, deliveries: a ? [delivery(a, status)] : [],
  });
  if (path === "/social/overview") return { remoteEnabled: true, agentToolsEnabled: true, stats: { scheduled: 12, awaiting: 1, accounts: 3, needsReauth: 1, publishedWeek: 5, failed: 0 }, networks: [], accounts, telegramBots: [], sandbox: true, redirectUri: "" };
  if (path === "/social/posts") return { posts: [
    post("sp_1", L("Trois tailles, zéro plastique", "Three sizes, zero plastic"), fromToday(0, 14), "awaiting_approval", accounts[0], "agent:cmd_nova"),
    post("sp_2", L("Coulisses : pliage à la main", "Behind the scenes: folding by hand"), fromToday(-1, 10), "published", accounts[0]),
    post("sp_3", L("Pourquoi le carton recyclé", "Why recycled cardboard"), fromToday(1, 10), "scheduled", accounts[1]),
    post("sp_4", L("Bilan de l'année", "Year in review"), null, "draft", null),
  ] };
  if (path === "/social/campaigns") return { campaigns: [{ id: "sc_noel", name: L("Noël", "Christmas"), goal: L("Ventes de décembre", "December sales"), color: "lavender", startsAt: now - 5 * DAY, endsAt: now + 5 * DAY, posts: 4 }] };
  if (path === "/social/signatures") return { signatures: [] };
  if (path === "/social/feeds") return { feeds: [] };
  if (path === "/social/library") return { files: [] };
  return undefined;
}

/** Automatisations: two drafts (one with four blocks), no keys, no run yet, no approval waiting. */
function workflows(o: FixtureOptions, path: string) {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const now = Date.now();
  const stock = { id: "wf_stock", ownerId: "gallery-user", version: 4, status: "draft", nodes: [
    { id: "start", kind: "trigger", label: L("Chaque jour, 8 h", "Every day, 8 am"), position: { x: 40, y: 120 } },
    { id: "read", kind: "action", label: L("Lire le stock", "Read the stock"), position: { x: 280, y: 120 } },
    { id: "cond", kind: "condition", label: L("Au moins un article ?", "At least one item?"), position: { x: 520, y: 120 } },
    { id: "rep", kind: "report", label: L("Stock suffisant", "Enough stock"), position: { x: 760, y: 220 } },
  ], edges: [{ id: "e1", source: "start", target: "read" }, { id: "e2", source: "read", target: "cond" }, { id: "e3", source: "cond", target: "rep" }] };
  const quotes = { id: "wf_devis", ownerId: "gallery-user", version: 2, status: "draft", nodes: [{ id: "start", kind: "trigger", label: L("Relance des devis", "Quote follow-up"), position: { x: 40, y: 120 } }], edges: [] };
  if (path === "/workflow-drafts") return { drafts: [
    { draft: stock, revision: 4, createdAt: now - 5 * DAY, updatedAt: now - HOUR },
    { draft: quotes, revision: 2, createdAt: now - 9 * DAY, updatedAt: now - 2 * DAY },
  ] };
  if (path === "/workflow-draft-agents") return { ids: [] };
  if (path === "/workflow-credentials") return { credentials: [] };
  if (path === "/workflow-templates") return { templates: [] };
  if (path === "/workflow-approvals") return { approvals: [] };
  if (/^\/workflow-drafts\/[^/]+\/runs$/.test(path)) return { runs: [] };
  if (/^\/workflow-drafts\/[^/]+\/history$/.test(path)) return { history: [] };
  return undefined;
}

/** The answer for a GET of the gallery's « app » section, or undefined when this file has none. */
export function studioGet(o: FixtureOptions, path: string): unknown {
  if (path === "/continuity") return continuity(o);
  if (path === "/continuity/availability") return availability(o);
  if (/^\/continuity\/tasks\/[^/]+$/.test(path)) return { decisions: [], entries: [], files: [] };
  if (path.startsWith("/social/")) return social(o, path);
  if (path.startsWith("/workflow-")) return workflows(o, path);
  return undefined;
}
