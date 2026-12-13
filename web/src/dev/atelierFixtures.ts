/**
 * SAMPLE DATA — dev gallery only (never shipped): a small website made by the « Centre de commandement » team, in three
 * versions (Juno, then Léa, then Atlas), so the lot C Atelier (Aperçu / Code / Versions, the comparison, the banner of a
 * version that arrived while editing, the conflict) can be looked at and photographed without a server. Every text says
 * it is a sample; ids start with `demo_`. `&draft=1` in the gallery's address puts a draft (on v2) in this browser.
 */
import type { CreationDetail, CreationVersion, VersionFile } from "../types";
import { NOW, type FixtureOptions } from "./fixtures";

const MIN = 60_000;
const H = 60 * MIN;
export const SITE_ID = "demo_cre_site";

const page = (title: string, lead: string, extra = "") => `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <link rel="stylesheet" href="style.css">
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; min-height: 100vh; color: #1d1a22; background: linear-gradient(160deg, #fbf8fd 0%, #f1e7f8 45%, #e9e3f7 70%, #f7f0fa 100%); }
    nav { display: flex; align-items: center; gap: 28px; padding: 18px 32px; font-size: 13px; }
    nav b { font-size: 15px; margin-right: auto; }
    header { padding: 36px 24px 64px; text-align: center; }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #e2f4e9; color: #0d7a45; font-size: 12px; font-weight: 600; }
    h1 { font-size: 40px; margin: 14px 0 8px; }
    .cta { display: inline-block; margin-top: 16px; padding: 12px 24px; border-radius: 999px; background: #2a2350; color: #fff; text-decoration: none; }
  </style>
</head>
<body>
  <nav><b>Cartonnages du Rhône</b><span>Produits</span><span>Engagements</span><span>À propos</span></nav>
  <header>
    <span class="badge">Écoresponsable</span>
    <h1>${title}</h1>
    <p>${lead}</p>
${extra}    <a class="cta" href="#offre">Voir l’offre</a>
  </header>
</body>
</html>
`;

export function atelierFixture(o: FixtureOptions): { creation: CreationDetail; texts: Record<string, string> } {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const files = (n: number): VersionFile[] => [
    { kind: "library", path: "site/index.html", name: "index.html", bytes: 900 + n * 40, digest: `demo${n}`, available: true },
    { kind: "library", path: "site/style.css", name: "style.css", bytes: 120, digest: "democss", available: true },
  ];
  const v = (n: number, author: CreationVersion["author"], summary: string, at: number): CreationVersion =>
    ({ id: `demo_crv_site${n}`, creationId: SITE_ID, n, baseVersionId: n > 1 ? `demo_crv_site${n - 1}` : null, author, summary, files: files(n), sources: [], missionId: null, origin: { botId: "cmd_juno", generation: 1, thread: 0, seq: 3 }, createdAt: at });
  const versions = [
    v(3, { kind: "bot", id: "cmd_atlas", name: "Atlas" }, L("Bandeau des soldes ajouté", "Sale banner added"), NOW - 8 * MIN),
    v(2, { kind: "user", id: "gallery-user", name: "Léa" }, L("Titre raccourci", "Shorter title"), NOW - 2 * H),
    v(1, { kind: "bot", id: "cmd_juno", name: "Juno" }, L("Première page d’accueil (exemple)", "First home page (sample)"), NOW - 5 * H),
  ];
  const t1 = page(L("Boutique d’exemple — nos boîtes en carton recyclé", "Sample shop — our recycled cardboard boxes"), L("Données d’exemple pour la galerie.", "Sample data for the gallery."));
  const t2 = page(L("Boîtes en carton recyclé", "Recycled cardboard boxes"), L("Données d’exemple pour la galerie.", "Sample data for the gallery."));
  const t3 = page(L("Boîtes en carton recyclé", "Recycled cardboard boxes"), L("Données d’exemple pour la galerie.", "Sample data for the gallery."), `    <p class="sale">${L("−20 % jusqu’au 31 décembre", "−20% until 31 December")}</p>\n`);
  const css = "header .sale { font-weight: 700; color: #b4233a; }\n";
  const texts: Record<string, string> = {
    "demo_crv_site1:site/index.html": t1, "demo_crv_site2:site/index.html": t2, "demo_crv_site3:site/index.html": t3,
    "demo_crv_site1:site/style.css": css, "demo_crv_site2:site/style.css": css, "demo_crv_site3:site/style.css": css,
  };
  const creation: CreationDetail = {
    id: SITE_ID, title: L("Page d’accueil de la boutique (exemple)", "Shop home page (sample)"), kind: "code", status: "draft", botId: "cmd_atlas", missionId: "demo_mis_blog",
    currentVersionId: "demo_crv_site3", versionCount: 3, stage: "", rev: 5, createdAt: NOW - 5 * H, updatedAt: NOW - 8 * MIN, cover: null,
    versions, sources: [], links: [], activity: [], access: { canEdit: true, owner: true },
  };
  return { creation, texts };
}

/** `&draft=1`: Léa's draft on v2 (her title, edited again), kept in this browser as the Atelier keeps it. */
export function seedAtelierDraft(o: FixtureOptions): void {
  const { texts } = atelierFixture(o);
  const original = texts["demo_crv_site2:site/index.html"];
  const text = original.replace("<h1>", "<h1 class=\"big\">").replace("Voir l’offre", o.lang === "fr" ? "Découvrir nos boîtes" : "See our boxes");
  try {
    window.localStorage.setItem(`atelier:${SITE_ID}:demo_crv_site2`, JSON.stringify({ creationId: SITE_ID, baseVersionId: "demo_crv_site2", files: { "site/index.html": { text, original, libraryVersion: "demo2" } }, summary: "", at: NOW }));
  } catch { /* no storage: no draft */ }
}
