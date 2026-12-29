/**
 * Dev-only state gallery: the real components (cards in every status, notices, banners, empty states, the Today and
 * Surveillance pages) rendered with fake data, in light or dark, at full width or in a 390-px phone frame.
 *
 *   npm run dev -w web   →   http://localhost:5173/?dev=gallery
 *
 * Everything is in the address, so a state can be shared or screenshotted:
 *   (tableau: « Tableau de travail », parcours, automatisations, mémoire d'équipe, bilan — GalleryWorkBoard.tsx)
 *   (intelligence: « Intelligence Center », cerveau central et grille des modèles — GalleryIntel.tsx)
 *   (chantier: « Chantier », the article → cards example: running page, plan to approve, list — GalleryChantier.tsx)
 *   section=all|basics|cards|notices|banners|empty|today|command|incidents|recruit|salons|surveillance|announcements|landing|download
 *   (agenda: the agenda of Missions on a sample week; bureau: an Office file open in the file viewer — GalleryApp.tsx)
 *   (confiance: webhooks signés ou non, réponses signalées ; view=report ouvre « Signaler cette réponse » — GalleryTrust.tsx)
 *   (equipe: « Équipe Ollobu (.md) », its windows alone, one per page with view=review|update|choose|share — GalleryTeamMd.tsx)
 *   (studio: the video editor on a sample film with every preset; t=<seconds>, tab=shot|text|layers|film — GalleryStudio.tsx)
 *   (chat: the real chat view on a long conversation, see GalleryChat.tsx;
 *   landing, download: the public landing page or /telecharger alone, as a signed-out visitor sees it; empty=1 = no
 *   templates, plans or files)
 *   os=android (with landing, download): as an Android phone sees them; install=1: the browser offers to install the web app
 *   theme=light|dark   lang=fr|en   frame=390 (phone frame)   long=1 (very long texts)
 *   empty=1 (Today/Surveillance with no data)   fail=1 (buttons answer with an error)
 *   type=<card type>   status=<card status>   (filter the cards)
 *
 * main.tsx loads this file only when `import.meta.env.DEV` is true: production builds never contain it
 * (`npm run check:bundle -w web` checks the built files).
 */
import { DesignStudio as CanvixStudio } from "../components/DesignStudio";
import { GalleryChatUi } from "./GalleryChatUi"; // chat and interface batch
import { GalleryRoutines } from "./GalleryRoutines"; import { GalleryReview } from "./GalleryReview"; import { GalleryChantier } from "./GalleryChantier"; import { GalleryWorkBoard } from "./GalleryWorkBoard"; import { GalleryIntel } from "./GalleryIntel";
import { InboxView } from "../components/InboxView";
import { CreateBotModal } from "../components/Modals";
import { CatalogueModal } from "../components/Catalogue";
import { EvaluationCenter } from "../components/EvaluationCenter";
import { RelayGuardPanel } from "../components/RelayGuardPanel"; import { TelegramVoiceText } from "../components/TelegramVoiceText";
import { RelayEventRow } from "../components/RelayEventRow";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { setLocale, useT, type Locale } from "../i18n";
import { applyTheme, useStore } from "../store";
import type { Bot } from "../types";
import { CardView } from "../components/Cards";
import { ConversationGrantsBlock } from "../components/ConversationGrants";
import { buildItems, RowItems } from "../components/Transcript";
import { PauseAllNotice, PauseBanner } from "../components/Pause";
import { ModelHealthBannerView, ModelHealthLineView, type ModelHealth } from "../components/ModelHealth";
import { TodayView } from "../components/TodayView";
import { SurveillanceView } from "../components/SurveillanceView";
import { AnnouncementsView } from "../components/AnnouncementsView";
import { AnnouncementCard, SiteAnnouncementBanner } from "../components/AnnouncementCard";
import { useAnnouncements } from "../lib/announcements";
import { Empty, ErrorNote, IconButton, Loading, Toggle } from "../components/ui";
import { Icon } from "../components/Icon";
import Landing from "../components/Landing";
import DownloadPage from "../components/DownloadPage";
import { offerInstall } from "../lib/installprompt";
import { announcementsState, cardFixtures, fakeBot, GALLERY_BOT_ID, noticeRows, NOW, type FixtureOptions } from "./fixtures";
import { installFakeApi, type FakeApiState } from "./fakeApi";
import { GalleryLoopPlus } from "./GalleryLoopPlus"; import { GalleryCare } from "./GalleryCare"; import { GalleryFinish } from "./GalleryFinish"; import { GalleryChat } from "./GalleryChat"; import { GalleryComfort6 } from "./GalleryComfort6"; import { GalleryComfort7 } from "./GalleryComfort7"; import { GalleryComfort9 } from "./GalleryComfort9"; import { GalleryComfort10 } from "./GalleryComfort10"; import { GalleryComputerShare } from "./GalleryComputerShare"; import { GalleryAndroidUsb } from "./GalleryAndroidUsb"; import { GalleryExtensions } from "./GalleryExtensions"; import { GalleryMedia } from "./GalleryMedia"; import { GalleryMeetingBot } from "./GalleryMeetingBot"; import { GalleryModelGroups } from "./GalleryModelGroups"; import { GalleryMasking } from "./GalleryMasking";
import { GalleryCommand } from "./GalleryCommand"; import { GalleryApp } from "./GalleryApp"; // section=app: the whole shell (X-Field pages)
import { GalleryConstellation } from "./GalleryConstellation"; import { GalleryClaudeGuide, GalleryRelayLink } from "./GalleryRelayLink";
import { GalleryStudio } from "./GalleryStudio";
import { IncidentsSection } from "../components/Incidents";
import { failureCardFixtures } from "./incidentsFixtures";
import { recruitCardFixtures } from "./recruitFixtures";
import { GalleryRooms } from "./GalleryRooms"; import { GalleryAccess, GalleryPlus } from "./GalleryWave9"; import { GalleryScreen } from "./GalleryScreen";
import { GalleryTeamMd } from "./GalleryTeamMd";
import { GalleryTrust } from "./GalleryTrust"; import { GallerySecurity } from "./GallerySecurity"; import { GalleryChannels } from "./GalleryChannels"; import { GalleryTelephony } from "./GalleryTelephony"; import { GalleryFeatures } from "./GalleryFeatures";
import { SkillsLibrarySection } from "../components/SkillsLibrary";
import { ScanFindings, SkillsCheckSection } from "../components/SkillScan";
import { GallerySkillHealth } from "./GallerySkillHealth";
import { scanDangerFixture } from "./skillsFixtures";
import { PagePreview, setPagePreviewSource } from "../components/PagePreview";
import { PageVersions } from "../components/PageVersions"; import { OpenInWorkshop } from "../components/PageWorkshop";
import { MemoryEdit } from "../components/MemoryEdit"; import { GalleryMemory } from "./GalleryMemory"; import { GalleryRows23 } from "./GalleryRows23";
import samplePage from "./sample-page.html?url";

// Pages published by bots are not served by the dev server: the previews show a sample page instead.
setPagePreviewSource(() => samplePage);
import "./gallery.css";

const SECTIONS = ["all", "basics", "cards", "notices", "inbox", "banners", "empty", "today", "command", "constellation", "incidents", "recruit", "salons", "surveillance", "announcements", "skills", "skillhealth", "skillscan", "pages", "landing", "download", "chat", "equipe", "grants", "confiance", "securite", "canaux", "telephonie", "fonctions", "memoire", "relais", "routines", "createbot", "catalogue", "chantier", "tableau", "intelligence", "confort6", "confort7", "relecture", "ecran", "extensions", "boucle", "lignes23", "creation", "confort9", "confort10", "acces", "plus", "soin", "finitions", "reunion", "chatui", "groupes", "masquage", "studio", "evaluation", "design", "app", "agenda", "bureau"] as const;
type Section = (typeof SECTIONS)[number];

interface GalleryState extends FakeApiState {
  section: Section;
  theme: "light" | "dark";
  frame: "full" | "390";
  type: string;
  status: string;
  embed: boolean;
}

function readState(): GalleryState {
  const p = new URLSearchParams(location.search);
  const section = SECTIONS.find((s) => s === p.get("section")) ?? "all";
  return {
    section,
    theme: p.get("theme") === "dark" ? "dark" : "light",
    frame: p.get("frame") === "390" ? "390" : "full",
    lang: p.get("lang") === "en" ? "en" : "fr",
    long: p.get("long") === "1",
    empty: p.get("empty") === "1",
    fail: p.get("fail") === "1",
    type: p.get("type") ?? "",
    status: p.get("status") ?? "",
    embed: p.get("embed") === "1",
  };
}

function toQuery(s: GalleryState, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams({ dev: "gallery" });
  if (s.section !== "all") p.set("section", s.section);
  if (s.theme !== "light") p.set("theme", s.theme);
  if (s.lang !== "fr") p.set("lang", s.lang);
  if (s.frame !== "full") p.set("frame", s.frame);
  for (const k of ["long", "empty", "fail"] as const) if (s[k]) p.set(k, "1");
  if (s.type) p.set("type", s.type);
  if (s.status) p.set("status", s.status);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return `?${p.toString()}`;
}

/** `?ui=<code>`: show the interface in any language of the list (the fixtures' data stay English). */
const UI_LANG = ((v) => (v && v !== "fr" && v !== "en" && /^[a-z]{2}$/.test(v) ? (v as Locale) : null))(new URLSearchParams(location.search).get("ui"));
let current = readState();
installFakeApi(() => current);
// `?install=1`: the browser has offered to install the web app (a stand-in for beforeinstallprompt, AndroidInstall.tsx).
if (new URLSearchParams(location.search).get("install") === "1") {
  offerInstall(Object.assign(new Event("beforeinstallprompt"), { prompt: () => Promise.resolve(), userChoice: Promise.resolve({ outcome: "dismissed" as const }) }));
}

export async function mountGallery(root: HTMLElement): Promise<void> {
  // The dev gallery must use the requested language from its first frame, even when the dictionary is lazy.
  await setLocale(UI_LANG ?? current.lang);
  document.title = "Ollobu — galerie des états (dev)";
  // The cards read their bot's name from the store.
  useStore.setState({ user: { id: "gallery-user", name: "Camille", email: "gallery@example.test", locale: current.lang }, bots: { [GALLERY_BOT_ID]: fakeBot({ lang: current.lang, long: false }) } });
  // « Annonces »: what a reader sees on Today and in the band, from the fixtures.
  useAnnouncements.setState({ state: announcementsState(current, current.empty) });
  createRoot(root).render(<Gallery />);
}

function Gallery() {
  const [s, setS] = useState<GalleryState>(current);
  current = s;
  const set = (patch: Partial<GalleryState>) => setS((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    applyTheme(s.theme);
    setLocale(UI_LANG ?? s.lang); // ?ui=es: the interface in another language (fixtures stay in English), docs/LANGUES.md
    useAnnouncements.setState({ state: announcementsState(s, s.empty) });
    if (!s.embed) history.replaceState(null, "", toQuery(s));
  }, [s]);

  if (s.frame === "390" && !s.embed) {
    return (
      <div className="gallery" data-gallery="sklubot-dev-gallery">
        <Toolbar s={s} set={set} />
        <div className="gallery-phone">
          <p className="gallery-phone-label">390 × 844</p>
          {/* An iframe, so the phone-width media queries apply as on a real phone. */}
          <iframe key={toQuery(s)} title="390 px" src={toQuery({ ...s, frame: "full" }, { embed: "1" })} width={390} height={844} />
        </div>
      </div>
    );
  }
  return (
    <div className={`gallery ${s.embed ? "is-embed" : ""}`} data-gallery="sklubot-dev-gallery">
      {!s.embed && <Toolbar s={s} set={set} />}
      {s.section === "fonctions" ? <GalleryFeatures key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} view={new URLSearchParams(location.search).get("view") ?? ""} /> : s.section === "telephonie" ? <GalleryTelephony key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} view={new URLSearchParams(location.search).get("view") ?? ""} /> : s.section === "design" ? <CanvixStudio key={`${s.lang}`} onClose={() => undefined} /> : s.section === "app" ? <GalleryApp key={s.lang} o={{ lang: s.lang, long: s.long }} /> : s.section === "agenda" ? <GalleryApp key={s.lang} o={{ lang: s.lang, long: s.long }} screen="agenda" /> : s.section === "bureau" ? <GalleryApp key={s.lang} o={{ lang: s.lang, long: s.long }} screen="office" /> : s.section === "evaluation" ? <div className="gallery-page is-auto"><EvaluationCenter /></div> : s.section === "constellation" ? <GalleryConstellation key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "studio" ? <GalleryStudio key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "masquage" ? <GalleryMasking key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "chatui" ? <GalleryChatUi key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "reunion" ? <GalleryMeetingBot key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "finitions" ? <GalleryFinish key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "soin" ? <GalleryCare key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "creation" ? <GalleryMedia key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "boucle" ? <GalleryLoopPlus key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "chat" ? <GalleryChat key={`${s.lang}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "confort6" ? <GalleryComfort6 key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "confort7" ? <GalleryComfort7 key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "confort9" ? <GalleryComfort9 key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "confort10" ? <GalleryComfort10 key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "extensions" ? <GalleryExtensions key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "equipe" ? <GalleryTeamMd key={`${s.lang}:${s.long}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "routines" ? <GalleryRoutines key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "confiance" ? <GalleryTrust key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "securite" ? <GallerySecurity key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "canaux" ? <GalleryChannels key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} /> : s.section === "relecture" ? <GalleryReview key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} />: s.section === "chantier" ? <GalleryChantier key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "intelligence" ? <GalleryIntel key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} />: s.section === "tableau" ? <GalleryWorkBoard key={`${s.lang}:${s.long}:${s.empty}`} o={{ lang: s.lang, long: s.long }} empty={s.empty} /> : s.section === "createbot" ? <CreateBotModal key={s.lang} onClose={() => undefined} /> : s.section === "catalogue" ? <CatalogueModal key={`${s.lang}:${s.long}:${s.empty}`} onClose={() => undefined} tab={new URLSearchParams(location.search).get("tab") === "skills" ? "skills" : "bots"} /> : s.section === "landing" ? <Landing key={`${s.lang}:${s.empty}`} onAuth={() => undefined} /> : s.section === "download" ? <DownloadPage key={`${s.lang}:${s.empty}`} /> : <Sections key={`${s.lang}:${s.long}:${s.empty}`} s={s} />}
    </div>
  );
}

function Toolbar({ s, set }: { s: GalleryState; set: (p: Partial<GalleryState>) => void }) {
  const seg = <K extends keyof GalleryState>(key: K, options: readonly [GalleryState[K], string][]) => (
    <div className="segmented" role="group" aria-label={String(key)}>
      {options.map(([v, label]) => (
        <button key={String(v)} type="button" className={s[key] === v ? "is-active" : ""} aria-pressed={s[key] === v} onClick={() => set({ [key]: v } as Partial<GalleryState>)}>{label}</button>
      ))}
    </div>
  );
  return (
    <header className="gallery-bar">
      <strong className="gallery-title">Galerie des états <span className="chip">dev</span></strong>
      <label className="gallery-field">
        <span className="sr-only">Section</span>
        <select className="input input-small" value={s.section} onChange={(e) => set({ section: e.target.value as Section })}>
          {SECTIONS.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      {seg("theme", [["light", "Clair"], ["dark", "Sombre"]])}
      {seg("frame", [["full", "Large"], ["390", "390 px"]])}
      {seg("lang", [["fr", "FR"], ["en", "EN"]])}
      <span className="gallery-toggle"><Toggle checked={s.long} onChange={(v) => set({ long: v })} label="Textes longs" /> Textes longs</span>
      <span className="gallery-toggle"><Toggle checked={s.empty} onChange={(v) => set({ empty: v })} label="Données vides" /> Vide</span>
      <span className="gallery-toggle"><Toggle checked={s.fail} onChange={(v) => set({ fail: v })} label="Les boutons échouent" /> Échecs</span>
    </header>
  );
}

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="gallery-section" id={`g-${id}`} aria-labelledby={`g-${id}-h`}>
      <h2 id={`g-${id}-h`} className="gallery-h">{title}</h2>
      {hint && <p className="gallery-hint">{hint}</p>}
      {children}
    </section>
  );
}

function Sections({ s }: { s: GalleryState }) {
  const o: FixtureOptions = { lang: s.lang, long: s.long };
  const show = (x: Section) => s.section === "all" || s.section === x;
  return (
    <main className="gallery-body">
      {show("basics") && <Basics />}
      {show("cards") && <Cards o={o} type={s.type} status={s.status} />}
      {show("notices") && <Notices o={o} />}
      {show("banners") && <Banners o={o} />}
      {show("empty") && <EmptyStates />}
      {show("incidents") && <Section id="incidents" title="Incidents" hint="Coordinateur d'échecs : la section « Incidents » de l'onglet Activité (interrupteur « Vide » : aucun incident), puis les cartes d'échec."><div className="gallery-page is-auto"><IncidentsSection bot={fakeBot(o)} /><div className="gallery-cards">{failureCardFixtures(o).map((c) => <figure key={c.failureId} className="gallery-figure"><figcaption><code>{c.cls} · {c.status}</code></figcaption><CardView card={c} botId={GALLERY_BOT_ID} seq={1} /></figure>)}</div></div></Section>}
      {show("recruit") && <Section id="recruit" title="Bot recruteur" hint="La carte où le bot principal propose un nouveau spécialiste : en attente (« Modifier » édite sur place), limites (offre, quota du jour), créé, refusé."><div className="gallery-cards recruit-gallery">{recruitCardFixtures(o).map((x) => <figure key={x.label} className="gallery-figure"><figcaption><code>recruit · {x.label}</code></figcaption><CardView card={x.card} botId={GALLERY_BOT_ID} seq={1} /></figure>)}</div></Section>}
      {show("salons") && <GalleryRooms o={o} />}
      {show("groupes") && <Section id="groupes" title="Groupes de modèles, quota par clé, clé utilisée" hint="Réglages → Modèles : jauges par clé (crédit, requêtes gratuites, clé refusée, « inconnu ») et groupes nommés (vue opérateur) ; Réglages → Consommation : « Clé utilisée » et « Réponse de X (Y avait atteint sa limite) » (« Vide » : rien)."><GalleryModelGroups key={`${s.lang}:${s.long}:${s.empty}`} o={o} empty={s.empty} /></Section>}
      {show("acces") && <Section id="acces" title="L159 : applis par bot, sites connectés, coordonnées" hint="Réglages → Applis : « pour tous mes bots » (Zoé décochée), les sites vérifiés ; Réglages → Coffre : « Coordonnées » (« Vide » : rien)."><GalleryAccess key={`${s.lang}:${s.long}:${s.empty}`} o={o} empty={s.empty} /></Section>}
      {show("plus") && <Section id="plus" title="L184 : sondage, tableau de bord, aperçu de lien, applis, métriques" hint="Un sondage ouvert (votes et raisons des bots) et fermé, les vues épinglées sur Aujourd'hui, l'aperçu d'un lien, les messages des applis d'un bot, les métriques (« Vide » : rien)."><GalleryPlus key={`${s.lang}:${s.long}:${s.empty}`} o={o} empty={s.empty} /></Section>}
      {show("ecran") && <GalleryScreen o={o} />}
      {show("relais") && <Section id="relais" title="Relais : règles de sécurité" hint="Réglages → Mes appareils reliés → « Règles de sécurité » d'un ordinateur : terminaux (désactivés par défaut, avertissement), listes « garder à l'écart », applis toujours refusées, raccourcis protégés (« Vide » : aucune liste)."><div className="gallery-page is-auto"><RelayGuardPanel deviceId="dev_gallery" /><div className="transcript"><RelayEventRow seq={1} warn={false} text={"$ npm test — ~/projets/site · portable-lea (macOS) · exit 0\n> site@1.0.0 test\n> vitest run\n\n ✓ src/panier.test.ts (12 tests) 41ms\n Test Files  1 passed (1)\n      Tests  12 passed (12)\n API_KEY=[secret]"} /><RelayEventRow seq={2} warn={false} botId="dev_gallery" cmd={{ ref: "gallery", running: true }} text={"$ npm run build -- --watch=false --reporter=verbose-with-a-long-name — ~/projets/site · portable-lea (macOS) · en cours\n> vite build"} /></div><div className="gallery-page is-auto"><TelegramVoiceText botId="dev_gallery" initial={{ enabled: false, provider: "whisper-cpp", cost: "local", maxSeconds: 120 }} /><TelegramVoiceText botId="dev_gallery2" initial={{ enabled: true, provider: "openai", cost: "paid", maxSeconds: 120 }} /></div></div></Section>}
      {show("relais") && <Section id="appareils" title="Mes appareils reliés : relier cet ordinateur" hint="Réglages → Mes appareils reliés. os=windows|mac|linux|android ; desk=unlinked|other|linked|outdated (dans l'appli ordinateur) ; deskanswer=yes|later|unreachable ; fail=1 : code refusé."><GalleryRelayLink /></Section>}
      {show("relais") && <Section id="claude-code" title="Piloter mes bots depuis Claude Code" hint="Réglages → Modèles, juste après « Créer mon accès » : système détecté (os=…), une commande à copier, le jeton en une phrase, « Tester la connexion » (le faux serveur répond « connecté »), « Ça ne marche pas ? »."><GalleryClaudeGuide /></Section>}
      {show("relais") && <Section id="partage-ordi" title="Un ordinateur pour tous mes bots" hint="Carte « Pour tous mes bots », la ligne dans Réglages → Mes appareils reliés, « Ordinateur de ce bot » (2 ordinateurs reliés, dont un pas connecté), la ligne d'un bot qui attend son tour."><GalleryComputerShare o={o} /></Section>}
      {show("relais") && <Section id="android-usb" title="Téléphones Android (USB)" hint="Réglages → Mes appareils reliés : un téléphone utilisé par un bot (« Arrêter »), un téléphone pas encore autorisé, et le guide quand adb manque sur l’ordinateur (L177)."><GalleryAndroidUsb o={o} /></Section>}
      {show("memoire") && <Section id="memoire" title="Mémoire : modifier une note" hint="Réglages → Mémoire → « Modifier » : le texte se corrige sur place, l'historique montre chaque changement (« Vide » : aucun)."><div className="gallery-page is-auto"><ul className="list"><li className="list-row is-card"><div className="list-row-text"><MemoryEdit key={`${s.lang}:${s.long}:${s.empty}`} historyOpen memory={{ id: "mem_gallery", botId: GALLERY_BOT_ID, text: o.lang === "fr" ? "Préfère les réunions le matin" : "Prefers meetings in the morning", source: "learned", createdAt: NOW - 10 * 86400_000, status: "active", quote: "", category: null, confidence: "once", confirmedAt: null, lastUsedAt: null, pinned: true, until: "2027-03-31" }} onSaved={() => undefined} onCancel={() => undefined} /></div></li></ul></div></Section>}
      {show("lignes23") && <Section id="lignes23" title="23/11 : mémoire, réponses courtes, pourquoi, relecture, veille" hint="L67 « Retiens surtout », L88 documents et notes sur les sites, L132 « Réponses courtes », L137 « Pourquoi ? », L77 règles de relecture, plusieurs relecteurs, « Faire corriger par l'auteur », L87 veille, rapports passés, flux Atom (« Vide » : rien d'enregistré)."><GalleryRows23 key={`${s.lang}:${s.long}:${s.empty}`} o={{ ...o, empty: s.empty }} /></Section>}
      {show("memoire") && <Section id="memoire-insight" title="Mémoire : ce que reçoit ce bot" hint="Réglages du bot → Mémoire : « Voir le résumé » (« Vide » : jamais compactée), « Ne rien retenir », « Ce que reçoit ce bot » avec le coût de la mémoire, et « Mémoire par le sens » (Réglages → Mémoire ; « Vide » : aucune clé qui le permet)."><GalleryMemory key={`${s.lang}:${s.long}:${s.empty}`} o={{ ...o, empty: s.empty }} /></Section>}
      {show("grants") && <Section id="grants" title="Autoriser pour cette conversation" hint="Réglages → Autorisations : ce qui a été autorisé pour une conversation (« Vide » : aucune ; « Échecs » : « Retirer » échoue). En dessous, la carte qui le propose, puis une fois accordé."><div className="gallery-page is-auto"><ConversationGrantsBlock key={`${s.empty}:${s.lang}:${s.long}`} /></div><div className="gallery-cards">{cardFixtures(o).filter((c) => c.type === "approval" && c.card.type === "approval" && c.card.conversation).map((c) => <figure key={c.status} className="gallery-figure"><figcaption><code>approval · {c.status}</code></figcaption><CardView card={c.card} botId={GALLERY_BOT_ID} seq={1} /></figure>)}</div></Section>}
      {show("inbox") && <Section id="inbox" title="À valider" hint="Toutes les cartes en attente de tous les bots (L139), répondues sur place (Entrée / Échap / 1…9), avec compte à rebours."><div className="gallery-page"><InboxView /></div></Section>}
      {show("today") && <Section id="today" title="Aujourd'hui" hint="La vraie page, avec des données factices (interrupteur « Vide » pour la journée calme)."><div className="gallery-page"><TodayView /></div></Section>}
      {show("command") && <Section id="command" title="Centre de commandement" hint="La vraie page : toute l'équipe en direct, avec ses liens (« Vide » : équipe vide). Les connecteurs apparaissent à partir de 1100 px de large."><div className="gallery-page is-tall"><GalleryCommand o={o} empty={s.empty} /></div></Section>}
      {show("announcements") && <Announcements o={o} empty={s.empty} />}
      {show("surveillance") && <Section id="surveillance" title="Surveillance" hint="La vraie page : incidents critiques, à surveiller, acquittés, info ; historique ; santé."><div className="gallery-page"><SurveillanceView /></div></Section>}
      {show("skills") && <Section id="skills" title="Bibliothèque de compétences" hint="Réglages → Compétences : les cartes de la bibliothèque, puis l'import depuis GitHub (« Chercher » répond avec un dépôt d'exemple)."><div className="gallery-page is-auto"><SkillsLibrarySection /></div></Section>}
      {show("skillhealth") && <Section id="skillhealth" title="Santé des compétences" hint="Onglet Compétences d'un bot (ligne de santé, « Santé et réglages » ouvert, essai avec / sans), puis Réglages → Compétences : catalogue de l'équipe et vue d'ensemble avec les propositions du curateur (empty=1 : rien encore)."><div className="gallery-page is-auto"><GallerySkillHealth s={s} /></div></Section>}
      {show("skillscan") && <Section id="skillscan" title="Contrôle de sécurité des compétences" hint="Réglages → Compétences → « Vérifier mes compétences » : ce qui a été trouvé, où, et quoi faire (empty=1 : rien à signaler). En dessous, l'encadré montré avant un import."><div className="gallery-page is-auto"><SkillsCheckSection auto /><div className="editor" style={{ marginTop: 18 }}><ScanFindings scan={scanDangerFixture()} /></div></div></Section>}
      {show("pages") && <Section id="pages" title="Pages publiées" hint="L'aperçu d'une page dans la discussion (une page d'exemple dans le bac à sable), puis son historique (Réglages → Pages)."><div className="gallery-page is-auto"><PagePreview text={`[${s.lang === "fr" ? "Ventes de novembre" : "November sales"}](${location.origin}/p/galleryDemoPageToken0001)`} /><PageVersions page={{ token: "galleryDemoPageToken0001", botId: GALLERY_BOT_ID, title: "Ventes de novembre", url: `${location.origin}/p/galleryDemoPageToken0001`, createdAt: NOW, visibility: "link", capture: true }} defaultOpen /><div className="hook"><OpenInWorkshop page={{ token: "galleryDemoPageToken0001", botId: GALLERY_BOT_ID, title: "Ventes de novembre", url: "", createdAt: NOW, visibility: "private", artifact: true }} /></div></div></Section>}
    </main>
  );
}

/** « Annonces »: the maintenance band, the bell's panel, then the real page « Annonces » (its editor opens with « Nouvelle annonce »). */
function Announcements({ o, empty }: { o: FixtureOptions; empty: boolean }) {
  const state = announcementsState(o, empty);
  return (
    <Section id="announcements" title="Annonces" hint="Le bandeau de maintenance, le panneau de la cloche (cartes compactes), puis la vraie page « Annonces » de l'administrateur. Les cartes sur Aujourd'hui sont dans la section « today ».">
      <div className="gallery-page gallery-ann-band"><div className="shell has-site-banner gallery-ann-shell"><SiteAnnouncementBanner /></div></div>
      <div className="gallery-ann-pop">
        <div className="ann-pop-head"><h2>{o.lang === "fr" ? "Annonces" : "Announcements"}</h2></div>
        <div className="ann-pop-list">{state.items.map((a) => <AnnouncementCard key={a.id} a={a} compact now={NOW} onDismiss={() => undefined} />)}</div>
      </div>
      <div className="gallery-page"><AnnouncementsView /></div>
    </Section>
  );
}

function Basics() {
  return (
    <Section id="basics" title="Bases" hint="Boutons, badges, pastilles, encadrés, champs : les briques de docs/DESIGN.md.">
      <div className="gallery-row">
        <button type="button" className="btn btn-primary">Principal</button>
        <button type="button" className="btn btn-accent">Accent</button>
        <button type="button" className="btn">Normal</button>
        <button type="button" className="btn btn-ghost">Discret</button>
        <button type="button" className="btn btn-danger">Supprimer</button>
        <button type="button" className="btn btn-ghost-danger">Retirer</button>
        <button type="button" className="btn" disabled>Désactivé</button>
      </div>
      <div className="gallery-row">
        <button type="button" className="btn btn-small btn-primary">Petit principal</button>
        <button type="button" className="btn btn-small">Petit</button>
        <IconButton icon="settings" label="Réglages" />
        <IconButton icon="refresh" label="Actualiser" />
        <IconButton icon="trash" label="Supprimer" disabled />
        <button type="button" className="icon-btn round-btn" aria-label="Micro"><Icon name="mic" size={16} /></button>
        <button type="button" className="link">Un lien</button>
      </div>
      <div className="gallery-row">
        <span className="chip">neutre</span>
        <span className="chip state-ready">prêt</span>
        <span className="chip state-working">au travail</span>
        <span className="chip state-needs_input">attend ta réponse</span>
        <span className="chip state-error">erreur</span>
        <span className="count-badge">3</span>
        <span className="count-badge is-attention">!</span>
        <span className="dot-inline dot-ok" /> <span className="dot-inline dot-warn" /> <span className="dot-inline dot-error" />
        <kbd>Ctrl+K</kbd>
      </div>
      <div className="gallery-col">
        <p className="callout is-warn"><Icon name="alert" size={15} /> <span>Attention : cette action ne peut pas être annulée.</span></p>
        <p className="callout is-ok"><Icon name="check" size={15} /> <span>C'est fait : la clé fonctionne.</span></p>
        <ErrorNote onDismiss={() => undefined}>Impossible de joindre le serveur. Vérifie ta connexion puis réessaie.</ErrorNote>
        <Loading label="Chargement…" />
      </div>
      <div className="gallery-row">
        <div className="segmented" role="group" aria-label="Exemple"><button type="button" className="is-active">Hier</button><button type="button">Aujourd'hui</button></div>
        <div className="tabs" style={{ minWidth: 240 }}><button type="button" className="tab is-active">Général</button><button type="button" className="tab">Routines</button></div>
        <GalleryToggle />
      </div>
      <div className="gallery-col gallery-fields">
        <label className="field"><span className="field-label">Nom du bot</span><input className="input" placeholder="Par exemple : Juno" /><span className="field-hint">Visible dans la barre latérale.</span></label>
        <label className="field"><span className="field-label">Clé</span><input className="input" defaultValue="sk-…" aria-invalid="true" /><span className="field-hint is-error">Cette clé est refusée par le service.</span></label>
      </div>
      <Swatches />
    </Section>
  );
}

function GalleryToggle() {
  const [on, setOn] = useState(true);
  return <Toggle checked={on} onChange={setOn} label="Interrupteur" />;
}

const SWATCH_TOKENS = ["--bg", "--surface", "--surface-2", "--surface-3", "--border", "--border-strong", "--text", "--text-2", "--text-3", "--ink", "--on-strong", "--danger", "--danger-soft", "--warn", "--warn-soft", "--ok", "--ok-soft", "--info", "--info-soft", "--focus"];

function Swatches() {
  return (
    <div className="gallery-swatches">
      {SWATCH_TOKENS.map((name) => (
        <div key={name} className="gallery-swatch"><span style={{ background: `var(${name})` }} /><code>{name}</code></div>
      ))}
    </div>
  );
}

function Cards({ o, type, status }: { o: FixtureOptions; type: string; status: string }) {
  const all = useMemo(() => cardFixtures(o), [o.lang, o.long]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = all.filter((c) => (!type || c.type === type) && (!status || c.status === status));
  const types = [...new Set(list.map((c) => c.type))];
  return (
    <Section id="cards" title={`Cartes (${list.length})`} hint="Chaque type de carte dans chaque état. Filtrer : &type=approval&status=pending.">
      {types.map((tp) => (
        <div key={tp} className="gallery-group">
          <h3 className="gallery-h3"><code>{tp}</code></h3>
          <div className="gallery-cards">
            {list.filter((c) => c.type === tp).map((c, i) => (
              <figure key={`${c.status}:${i}`} className="gallery-figure">
                <figcaption><code>{c.status}</code></figcaption>
                <CardView card={c.card} botId={GALLERY_BOT_ID} seq={i + 1} />
              </figure>
            ))}
          </div>
        </div>
      ))}
    </Section>
  );
}

function Notices({ o }: { o: FixtureOptions }) {
  const rows = useMemo(() => noticeRows(o), [o.lang, o.long]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => buildItems(rows, false), [rows]);
  return (
    <Section id="notices" title="Avis dans la discussion" hint="Info, attention, erreur ; limite d'étapes ; « ne répond pas encore » et « semble bloqué » ; plafonds ; clé cassée ; forfait ; pause.">
      <div className="gallery-chat"><RowItems items={items} bot={fakeBot(o)} /></div>
    </Section>
  );
}

/** Model health (ModelHealth.tsx): a refused key, no credit, a model that does not answer (long: long names and reasons). */
const modelHealthFixtures = (o: FixtureOptions): ModelHealth[] => {
  const fr = o.lang === "fr";
  const label = o.long ? "Mon fournisseur DeepSeek très long deepseek-reasoner-ultra-2026-preview" : "anthropic:claude-opus-5-5";
  return [
    { ref: "a", label, status: "reconnect", reason: fr ? "La clé ou le compte de ce modèle a été refusé : il faut le reconnecter." : "The key or account for this model was refused: it needs reconnecting.", ms: null, checkedAt: NOW, fix: "models" },
    { ref: "b", label, status: "no_credit", reason: fr ? "Le compte de ce modèle n'a plus de crédit." : "This model's account has no credit left.", ms: null, checkedAt: NOW, fix: "subscription" },
    { ref: "c", label, status: "down", reason: (fr ? "Le modèle ne répond pas : " : "The model is not answering: ") + (o.long ? "Anthropic API error 529: Overloaded — the service is temporarily overloaded, please try again in a few moments" : "Overloaded"), ms: null, checkedAt: NOW, fix: null },
  ];
};

function Banners({ o }: { o: FixtureOptions }) {
  const t = useT();
  useEffect(() => {
    useStore.setState({ pauses: { all: { since: NOW - 3_600_000 }, sections: [], bots: [] } });
    return () => useStore.setState({ pauses: { all: null, sections: [], bots: [] } });
  }, []);
  const pause = { by: "bot", self: true, sectionId: null, since: NOW - 3_600_000, queued: 3 } as const;
  const own = fakeBot(o, { pause: { ...pause } });
  const all = fakeBot(o, { pause: { ...pause, by: "all", queued: 0 } });
  const shared = fakeBot(o, { pause: { ...pause }, access: { ownerName: "Claire", canApprove: false } } as unknown as Partial<Bot>);
  return (
    <Section id="banners" title="Bandeaux" hint="Au-dessus de la zone de saisie (bot en pause, tous en pause, bot partagé) et dans la barre latérale.">
      <div className="gallery-col">
        <PauseBanner bot={own} />
        <PauseBanner bot={all} />
        <PauseBanner bot={shared} />
        <div className="gallery-sidebar-sample" aria-label={t("pause.sidebarAll")}><PauseAllNotice collapsed={false} /></div>
        {modelHealthFixtures(o).map((h) => <ModelHealthBannerView key={h.status} health={h} botId={GALLERY_BOT_ID} checking={false} onRetry={() => undefined} />)}
        <ModelHealthLineView health={null} checking botId={GALLERY_BOT_ID} intro={t("modelHealth.onbTitle")} onRetry={() => undefined} />
        <ModelHealthLineView health={{ ref: "anthropic:claude-opus-5-5", label: "anthropic:claude-opus-5-5", status: "ok", reason: null, ms: 1240, checkedAt: NOW, fix: null }} checking={false} botId={GALLERY_BOT_ID} intro={t("modelHealth.onbTitle")} onRetry={() => undefined} />
        {modelHealthFixtures(o).slice(0, 1).map((h) => <ModelHealthLineView key="bad" health={h} checking={false} botId={GALLERY_BOT_ID} intro={t("modelHealth.onbTitle")} onRetry={() => undefined} />)}
      </div>
    </Section>
  );
}

function EmptyStates() {
  return (
    <Section id="empty" title="États vides" hint="Toujours : une icône, un titre court, une phrase qui dit quoi faire. Les pages Aujourd'hui et Surveillance vides : interrupteur « Vide ».">
      <div className="gallery-cards">
        <div className="gallery-box"><Empty icon="tasks" title="Aucune tâche pour l'instant">Demande quelque chose à un bot : ses tâches apparaîtront ici.</Empty></div>
        <div className="gallery-box"><Empty icon="key" title="Aucune clé enregistrée">Ajoute une clé quand un bot en a besoin ; il te la demandera.</Empty></div>
        <div className="gallery-box"><Empty icon="search" title="Aucun résultat">Essaie un autre mot.</Empty></div>
        <div className="gallery-box"><Empty icon="history" /></div>
      </div>
    </Section>
  );
}
