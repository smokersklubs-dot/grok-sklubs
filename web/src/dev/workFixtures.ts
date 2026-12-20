/**
 * SAMPLE DATA — dev gallery only (never shipped): missions and créations of the « Centre de commandement » team
 * (commandFixtures.ts), so the lot B screens (Missions, a mission's page, Créations, a création's page, the
 * conversation's chip and the phone's Discussion / Travail / Résultat) can be looked at and photographed without a
 * server. Every title says what it is; ids start with `demo_`. Answered by GalleryApp.tsx's fake API.
 */
import type { CreationDetail, CreationSummary, CreationVersion, MissionDetail, MissionSummary, WorkEvent } from "../types";
import { NOW, type FixtureOptions } from "./fixtures";
import samplePage from "./sample-page.html?url";
import { atelierFixture } from "./atelierFixtures"; // lot C: the Atelier's sample website

const MIN = 60_000;
const H = 60 * MIN;
const JUNO = "cmd_juno", ATLAS = "cmd_atlas", NOVA = "cmd_nova", ORBIT = "cmd_orbit";

export interface WorkFixture { missions: MissionDetail[]; creations: CreationDetail[]; texts: Record<string, string>; versionTexts: Record<string, string> }

export function workFixture(o: FixtureOptions): WorkFixture {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const ev = (id: number, at: number, actor: WorkEvent["actor"], text: string): WorkEvent => ({ id, rev: id, at, actor, kind: "status", text, data: {} });
  const juno = { kind: "bot" as const, id: JUNO, name: "Juno" };
  const you = { kind: "user" as const, id: "gallery-user", name: "Léa" };
  const base = (id: string, p: Partial<MissionSummary>): MissionSummary => ({
    id, title: "", goal: "", status: "running", state: "running", statusSource: "own", progress: null, progressNote: "", ownerId: "gallery-user", createdBy: "gallery-user",
    botId: JUNO, helperIds: [], constraints: { budgetUsd: null, deadline: null, approvals: "default" }, origin: { kind: "manual", target: null, ref: "" },
    pendingDecisions: 0, creationCount: 0, rev: 4, createdAt: NOW - 30 * H, updatedAt: NOW - H, endedAt: null, ...p,
  });
  const version = (id: string, creationId: string, n: number, author: CreationVersion["author"], summary: string, at: number, files: CreationVersion["files"]): CreationVersion =>
    ({ id, creationId, n, baseVersionId: null, author, summary, files, sources: [], missionId: null, origin: { botId: JUNO, generation: 1, thread: 0, seq: 3 }, createdAt: at });
  const crSum = (id: string, p: Partial<CreationSummary>): CreationSummary => ({ id, title: "", kind: "document", status: "draft", botId: JUNO, missionId: null, currentVersionId: null, versionCount: 0, stage: "", rev: 3, createdAt: NOW - 20 * H, updatedAt: NOW - 2 * H, cover: null, ...p });

  const packVersions = [
    version("demo_crv_pack3", "demo_cre_pack", 3, juno, L("Ajout du fournisseur de Lyon et des délais", "Added the Lyon supplier and lead times"), NOW - 40 * MIN, [{ kind: "library", path: "rapports/fournisseurs.md", name: "fournisseurs.md", bytes: 2380, digest: "demo", available: true }]),
    version("demo_crv_pack2", "demo_cre_pack", 2, you, L("Corrigé les prix unitaires", "Fixed the unit prices"), NOW - 3 * H, [{ kind: "library", path: "rapports/fournisseurs.md", name: "fournisseurs.md", bytes: 2210, digest: "demo", available: true }]),
    version("demo_crv_pack1", "demo_cre_pack", 1, juno, L("Premier relevé de huit fournisseurs", "First survey of eight suppliers"), NOW - 6 * H, [{ kind: "library", path: "rapports/ancien.md", name: "ancien.md", bytes: 1900, digest: "demo", available: false }]),
  ];
  const creations: CreationDetail[] = [
    { ...crSum("demo_cre_pack", { title: L("Comparatif des fournisseurs d’emballages", "Packaging suppliers comparison"), kind: "report", status: "review", missionId: "demo_mis_pack", currentVersionId: "demo_crv_pack3", versionCount: 3, updatedAt: NOW - 40 * MIN }),
      versions: packVersions, sources: [{ kind: "url", ref: "https://www.example.com/catalogue-emballages", title: L("Catalogue d’exemple", "Sample catalogue") }], links: [], activity: [], access: { canEdit: true, owner: true } },
    { ...crSum("demo_cre_landing", { title: L("Page « Offre de Noël »", "“Christmas offer” page"), kind: "page", status: "published", botId: ATLAS, missionId: "demo_mis_blog", currentVersionId: "demo_crv_landing2", versionCount: 2, updatedAt: NOW - 3 * H,
      cover: { kind: "page", path: "pages/noel.html", name: "noel.html", bytes: 8100, digest: null, pageToken: "demo_token", pageVersion: 2, media: "page" } }),
      versions: [version("demo_crv_landing2", "demo_cre_landing", 2, { kind: "bot", id: ATLAS, name: "Atlas" }, L("Bandeau et prix mis à jour", "Banner and prices updated"), NOW - 3 * H, [{ kind: "page", path: "pages/noel.html", name: "noel.html", bytes: 8100, digest: null, pageToken: "demo_token", pageVersion: 2, available: true }]),
        version("demo_crv_landing1", "demo_cre_landing", 1, { kind: "bot", id: ATLAS, name: "Atlas" }, L("Première mise en page", "First layout"), NOW - 9 * H, [{ kind: "page", path: "pages/noel.html", name: "noel.html", bytes: 7400, digest: null, pageToken: "demo_token", pageVersion: 1, available: true }])],
      sources: [], links: [], activity: [], access: { canEdit: true, owner: true } },
    { ...crSum("demo_cre_visual", { title: L("Visuel Instagram — semaine 50", "Instagram visual — week 50"), kind: "image", status: "approved", botId: NOVA, currentVersionId: "demo_crv_visual1", versionCount: 1, updatedAt: NOW - 5 * H,
      cover: { kind: "render", path: "visuels/semaine-50.jpg", name: "semaine-50.jpg", bytes: 182000, digest: null, renderId: 9, media: "image" } }),
      versions: [version("demo_crv_visual1", "demo_cre_visual", 1, { kind: "bot", id: NOVA, name: "Nova" }, L("Rendu final", "Final render"), NOW - 5 * H, [{ kind: "render", path: "visuels/semaine-50.jpg", name: "semaine-50.jpg", bytes: 182000, digest: null, renderId: 9, available: true }])],
      sources: [], links: [], activity: [], access: { canEdit: true, owner: true } },
    { ...crSum("demo_cre_faq", { title: L("FAQ du support, version hiver", "Support FAQ, winter edition"), kind: "document", status: "draft", botId: ORBIT, updatedAt: NOW - 26 * H, currentVersionId: "demo_crv_faq1", versionCount: 1 }),
      versions: [version("demo_crv_faq1", "demo_cre_faq", 1, { kind: "bot", id: ORBIT, name: "Orbit" }, L("Brouillon des 20 questions", "Draft of the 20 questions"), NOW - 26 * H, [{ kind: "library", path: "faq/hiver.md", name: "hiver.md", bytes: 3100, digest: "demo", available: true }])],
      sources: [], links: [], activity: [], access: { canEdit: true, owner: true } },
  ];
  const summaries = (missionId: string) => creations.filter((c) => c.missionId === missionId).map(({ versions: _v, sources: _s, links: _l, activity: _a, access: _x, ...s }) => s);

  const pack = base("demo_mis_pack", {
    title: L("Trouver trois fournisseurs d’emballages moins chers", "Find three cheaper packaging suppliers"),
    goal: L("Trois devis comparables (prix unitaire, délai, minimum de commande) pour nos boîtes de 30 × 20 cm, au moins 15 % moins chers qu’aujourd’hui. Rien n’est commandé sans mon accord.", "Three comparable quotes (unit price, lead time, minimum order) for our 30 × 20 cm boxes, at least 15% cheaper than today. Nothing is ordered without my OK."),
    status: "running", state: "decision", pendingDecisions: 1, progress: 65, progressNote: L("Deux devis reçus, un troisième demandé", "Two quotes in, a third asked for"),
    helperIds: [ATLAS], constraints: { budgetUsd: 25, deadline: NOW + 3 * 24 * H, approvals: "ask_first" }, origin: { kind: "conversation", target: { botId: JUNO, generation: 1, thread: 0, seq: 1 }, ref: "" },
    creationCount: 1, rev: 9, updatedAt: NOW - 6 * MIN,
  });
  const blog = base("demo_mis_blog", { title: L("Article de blog : guide des tailles", "Blog post: size guide"), botId: ATLAS, status: "blocked", state: "blocked", progress: 80, progressNote: L("Attend les mesures du produit 12", "Waiting for product 12’s measurements"), creationCount: 1, origin: { kind: "board", target: null, ref: "board:demo" }, statusSource: "board", updatedAt: NOW - 25 * MIN });
  const posts = base("demo_mis_posts", { title: L("Calendrier des posts de décembre", "December post calendar"), botId: NOVA, status: "running", state: "running", progress: 30, constraints: { budgetUsd: null, deadline: NOW - 5 * H, approvals: "default" }, origin: { kind: "routine", target: null, ref: "routine:demo" }, updatedAt: NOW - 50 * MIN });
  const tickets = base("demo_mis_tickets", { title: L("Répondre aux tickets du matin", "Answer the morning tickets"), botId: ORBIT, status: "done", state: "done", progress: 100, updatedAt: NOW - 2 * H, endedAt: NOW - 2 * H });
  const draft = base("demo_mis_draft", { title: L("Préparer les soldes de janvier", "Prepare the January sale"), status: "draft", state: "draft", updatedAt: NOW - 30 * H });

  const detail = (m: MissionSummary, extra: Partial<MissionDetail> = {}): MissionDetail => ({ ...m, links: [], decisions: [], creations: summaries(m.id), activity: [], access: { canEdit: true, owner: true }, ...extra, launch: extra.launch ?? null, promises: extra.promises ?? [] });
  const missions: MissionDetail[] = [
    detail(pack, {
      promises: [
        { id: 1, text: L("Trois devis PDF sont dans la bibliothèque", "Three quote PDFs are in the library"), author: "user", kept: false, proof: null, createdAt: NOW - 30 * H },
        { id: 2, text: L("Le tableau compare prix, délai et minimum", "The table compares price, lead time and minimum"), author: "bot", kept: true, proof: { kind: "file", ref: "emballages/comparatif.csv", label: "comparatif.csv", at: NOW - 2 * H }, createdAt: NOW - 29 * H },
      ],
      decisions: [
        { approvalId: "demo_apr_1", tool: "send_email", status: "pending", title: L("Envoyer la demande de devis à Cartonnages du Rhône", "Send the quote request to Cartonnages du Rhône"), askedAt: NOW - 6 * MIN, resolvedAt: null, target: { botId: JUNO, generation: 1, thread: 0, seq: 5 } },
        { approvalId: "demo_apr_0", tool: "web_form", status: "allowed", title: L("Remplir le formulaire de PackPro", "Fill in PackPro’s form"), askedAt: NOW - 3 * H, resolvedAt: NOW - 3 * H + 4 * MIN, target: { botId: JUNO, generation: 1, thread: 0, seq: 3 } },
      ],
      links: [
        { id: 1, kind: "conversation", ref: `${JUNO}:1:0`, label: L("Discussion avec Juno", "Chat with Juno"), target: { botId: JUNO, generation: 1, thread: 0, seq: null }, createdAt: NOW - 30 * H },
        { id: 2, kind: "execution", ref: "goal:demo", label: "", target: null, createdAt: NOW - 29 * H },
        { id: 3, kind: "source", ref: "https://www.example.com/catalogue-emballages", label: L("Catalogue d’exemple", "Sample catalogue"), target: null, createdAt: NOW - 20 * H },
      ],
      activity: [
        ev(9, NOW - 6 * MIN, juno, L("Décision demandée : envoyer la demande de devis à Cartonnages du Rhône", "Decision asked: send the quote request to Cartonnages du Rhône")),
        ev(8, NOW - 40 * MIN, juno, L("Version 3 de « Comparatif des fournisseurs d’emballages » enregistrée.", "Version 3 of “Packaging suppliers comparison” saved.")),
        ev(7, NOW - 2 * H, juno, L("Avancement : 65 — deux devis reçus", "Progress: 65 — two quotes in")),
        ev(6, NOW - 3 * H, you, L("Version 2 de « Comparatif des fournisseurs d’emballages » enregistrée.", "Version 2 of “Packaging suppliers comparison” saved.")),
        ev(2, NOW - 29 * H, juno, L("État changé en en cours.", "State changed to running.")),
        ev(1, NOW - 30 * H, you, L("Mission créée : « Trouver trois fournisseurs d’emballages moins chers ».", "Mission created: “Find three cheaper packaging suppliers”.")),
      ],
    }),
    detail(blog), detail(posts), detail(tickets), detail(draft),
  ];
  for (const c of creations) {
    const m = missions.find((x) => x.id === c.missionId);
    if (m) c.versions = c.versions.map((v) => ({ ...v, missionId: m.id }));
  }
  const texts: Record<string, string> = {
    "rapports/fournisseurs.md": L(
      "# Comparatif des fournisseurs (données d’exemple)\n\n| Fournisseur | Prix unitaire | Délai | Minimum |\n|---|---|---|---|\n| PackPro | 0,42 € | 6 jours | 500 |\n| Cartonnages du Rhône | 0,39 € | 9 jours | 1 000 |\n| Boîtes & Co | 0,47 € | 4 jours | 250 |\n\n**Recommandation** : Cartonnages du Rhône, 18 % moins cher qu’aujourd’hui.",
      "# Supplier comparison (sample data)\n\n| Supplier | Unit price | Lead time | Minimum |\n|---|---|---|---|\n| PackPro | €0.42 | 6 days | 500 |\n| Cartonnages du Rhône | €0.39 | 9 days | 1,000 |\n| Boîtes & Co | €0.47 | 4 days | 250 |\n\n**Recommendation**: Cartonnages du Rhône, 18% cheaper than today."),
    "faq/hiver.md": L("# FAQ hiver (exemple)\n\n1. **Livrez-vous avant Noël ?** Oui, jusqu’au 20 décembre.", "# Winter FAQ (sample)\n\n1. **Do you deliver before Christmas?** Yes, until 20 December."),
  };
  const site = atelierFixture(o);
  creations.unshift(site.creation);
  return { missions, creations, texts, versionTexts: site.texts };
}

/** The sample files of a version, from web/public and the gallery's sample page. */
export function galleryFile(f: { kind: string; path: string }): string | null {
  if (f.kind === "page") return samplePage;
  if (/\.(png|jpe?g|webp)$/i.test(f.path)) return "/promo/poster.jpg";
  return null;
}

/** The fake API for these screens: null when the request is not theirs. */
export function workGet(w: WorkFixture, path: string, search: URLSearchParams): unknown | null {
  const summary = ({ links: _l, decisions: _d, creations: _c, activity: _a, access: _x, ...s }: MissionDetail) => s;
  const crSummary = ({ versions: _v, sources: _s, links: _l, activity: _a, access: _x, ...s }: CreationDetail) => s;
  if (path === "/missions") {
    const conv = search.get("conversation");
    let list = w.missions;
    if (conv) list = conv === "cmd_juno:1" ? list.filter((m) => m.id === "demo_mis_pack") : [];
    if (search.get("open") === "1") list = list.filter((m) => ["draft", "waiting", "running", "decision", "paused", "blocked"].includes(m.status));
    return { missions: list.map(summary) };
  }
  let m = /^\/missions\/([^/]+)$/.exec(path);
  if (m) { const x = w.missions.find((y) => y.id === decodeURIComponent(m![1])); return x ? { mission: x } : null; }
  m = /^\/missions\/([^/]+)\/activity$/.exec(path);
  if (m) return { events: [] };
  if (path === "/creations") {
    const q = (search.get("q") ?? "").toLowerCase();
    const list = w.creations.filter((c) => !q || c.title.toLowerCase().includes(q)).slice(0, Number(search.get("limit") ?? 200));
    return { creations: list.map(crSummary) };
  }
  m = /^\/creations\/([^/]+)$/.exec(path);
  if (m) { const x = w.creations.find((y) => y.id === decodeURIComponent(m![1])); return x ? { creation: x } : null; }
  m = /^\/creations\/([^/]+)\/versions\/([^/]+)$/.exec(path);
  if (m) { const v = w.creations.flatMap((c) => c.versions).find((y) => y.id === decodeURIComponent(m![2])); return v ? { version: v } : null; }
  m = /^\/creations\/([^/]+)\/versions\/([^/]+)\/text$/.exec(path);
  if (m) {
    const vid = decodeURIComponent(m[2]), p = search.get("path") ?? "";
    const text = w.versionTexts[`${vid}:${p}`] ?? w.texts[p];
    return text != null ? { path: p, text, exact: true, libraryVersion: "demo" } : null;
  }
  m = /^\/bots\/[^/]+\/files\/text$/.exec(path);
  if (m) { const p = search.get("path") ?? ""; return w.texts[p] ? { path: p, text: w.texts[p], version: "demo", size: w.texts[p].length } : null; }
  return null;
}
