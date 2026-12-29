// Responsive check: no page of the dev gallery is wider than the screen, on a phone (360, 390 px), a tablet (768 px) and a
// computer (1440 px), and the end of every page, long chat and list can be scrolled to by hand (scroll-rule.mjs).
//
//   npm run check:responsive -w web            (starts its own Vite dev server; needs Playwright's Chromium)
//   SHOTS=dir npm run check:responsive -w web  (also saves a screenshot of each page)
//   ONLY=<regexp> npm run check:responsive -w web  (only the pages whose query matches, to re-check one fix)
//
// For each page and width it asserts that the document does not scroll sideways (scrollWidth <= innerWidth) and that
// no element of the conversation or of the page sticks out past the right edge — except inside the boxes that scroll
// on their own (code blocks, tables, card details). The gallery (web/src/dev/Gallery.tsx) holds the real components
// with fake data, including the chat page that broke on an iPhone (section=chat: long replies, a long link, a code
// block, a table, a raw tool warning, several « Stopped. » notices).
import { createServer } from "vite";
import { scrollTrap } from "./scroll-rule.mjs";
import { horizontalOverflow } from "./responsive-rule.mjs";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("check:responsive needs Playwright (npm i -D playwright, then npx playwright install chromium).");
  process.exit(2);
}

const WIDTHS = [[360, 740], [390, 844], [768, 1024], [1440, 900]]; // 1440: a normal computer screen (« doit marcher »: every screen scrolls)
const PAGES = [
  "section=chat",
  // Developer Studio (DeveloperStudio.tsx, docs/cleanroom/16-bolt-developer-studio.md): tiles, reasons and limits, also right to left.
  "section=app&mock=xfield&view=developer", "section=app&mock=xfield&view=developer&ui=ar",
  // Right to left and the new scripts (docs/LANGUES.md): Arabic mirrors the whole page, Japanese and Hindi use system fonts.
  "section=app&mock=xfield&view=home&ui=ar", "section=app&mock=xfield&view=missions&ui=ar", "section=app&mock=xfield&view=creations&creation=demo_cre_site&ui=ar", "section=app&mock=xfield&settings=general&ui=ar", "section=studio&ui=ar", "section=chat&ui=ar", "section=landing&ui=ar&theme=dark&lang=en",
  "section=app&mock=xfield&view=home&ui=ja", "section=app&mock=xfield&view=missions&ui=hi&theme=dark&lang=en",
  "section=app&mock=xfield&view=home", "section=app&mock=xfield&view=missions", "section=app&mock=xfield&view=agents", "section=app&mock=xfield&view=apps", "section=app&mock=xfield&view=knowledge", "section=app&mock=xfield&view=creations&creation=demo_cre_site", "section=app&mock=xfield&view=home&theme=dark&lang=en", // X-Field pages (docs/experience/XFIELD-PAGES.md, dev/GalleryApp.tsx)
  "section=agenda", "section=agenda&theme=dark&lang=en", "section=agenda&ui=ar", "section=bureau", "section=bureau&theme=dark&lang=en", // the agenda of Missions and an Office file in the viewer (dev/GalleryApp.tsx)
  "section=app&mock=xfield&view=today", "section=app&mock=xfield&view=social", "section=app&mock=xfield&view=social&ui=ar", "section=app&mock=xfield&view=workflows", // with their sample data (dev/studioFixtures.ts)
  "section=confort6&long=1", "section=confort6&nav=1&long=1", "section=confort6&view=doctor&theme=dark&lang=en", "section=confort6&view=commands&long=1", "section=confort6&slash=1&long=1", // wave 6 comfort (GalleryComfort6.tsx)
  "section=confort7&long=1", "section=confort7&view=welcome&long=1", "section=confort7&view=convs&long=1", "section=confort7&view=trash&long=1&theme=dark&lang=en", "section=confort7&view=office&long=1", "section=confort7&view=pages&long=1", "section=confort7&view=pages&theme=dark&lang=en", "section=confort7&bell=1&long=1&nav=1", // wave 7 comfort (GalleryComfort7.tsx)
  "section=confort9&long=1", "section=confort9&view=annotate", "section=confort9&view=show", "section=confort9&view=step&long=1&theme=dark&lang=en", "section=confort9&view=selfcheck", "section=confort9&view=settings", // wave 9 web rows L140 L142 L145 L153 (GalleryComfort9.tsx)
  "section=confort10&long=1", "section=confort10&view=plan&long=1", "section=confort10&view=roles", "section=confort10&view=grid", "section=confort10&view=layouts&long=1&theme=dark&lang=en", // wave 10 L145 L146 L153 L163 (GalleryComfort10.tsx)
  "section=boucle&long=1", "section=boucle&long=1&theme=dark&lang=en", "section=boucle&empty=1", // loop and turns 23/11 (GalleryLoopPlus.tsx)
  "section=extensions&long=1", "section=extensions&view=editor&long=1", "section=extensions&view=editor&theme=dark&lang=en", "section=extensions&view=settings&long=1", "section=extensions&view=settings&empty=1&theme=dark&lang=en", "section=extensions&empty=1", // wave 7 L172 L174 L178 L179 (GalleryExtensions.tsx)
  "section=soin&long=1", "section=soin&empty=1&theme=dark&lang=en", "section=soin&view=team&long=1", "section=soin&view=team&empty=1", "section=soin&view=chat&nav=1", // L161 bot care (GalleryCare.tsx)
  "section=reunion&long=1", "section=reunion&view=review&long=1", "section=reunion&view=live&theme=dark&lang=en", "section=reunion&empty=1", "section=reunion&view=actions&long=1", "section=reunion&view=actions&theme=dark&lang=en", // L177 bot in an online meeting (GalleryMeetingBot.tsx); V1-024 the end card of actions
  "section=finitions&long=1", "section=finitions&empty=1&theme=dark&lang=en", "section=finitions&view=applied", // L161 themes, global recap, queue (GalleryFinish.tsx)
  "section=chatui&view=convs&long=1", "section=chatui&view=parallel&long=1", "section=chatui&view=memory&long=1&theme=dark&lang=en", "section=chatui&view=journal&long=1", "section=chatui&view=doctor&theme=dark&lang=en", "section=chatui&view=screen", // chat and interface batch (GalleryChatUi.tsx; view=error throws on purpose: checked by chat-ui.test.mjs)
  "section=canaux&long=1",
  "section=canaux&theme=dark&lang=en",
  "section=canaux&empty=1",
  "section=fonctions", "section=fonctions&long=1&theme=dark&lang=en", "section=fonctions&empty=1", "section=fonctions&view=stripe", "section=fonctions&view=ask", "section=fonctions&view=night", "section=fonctions&view=providers", "section=fonctions&ui=ar", "section=fonctions&view=ask&ui=ar", // « fonctions » (GalleryFeatures.tsx): week, Stripe, ask matrix, night shift, providers
  "section=telephonie", "section=telephonie&view=connected&long=1", "section=telephonie&view=settings", "section=telephonie&ui=ar", "section=telephonie&view=settings&ui=ar", "section=telephonie&view=connected&theme=dark&lang=en", // telephony channels and Settings → Telephony (GalleryTelephony.tsx)
  "section=chat&long=1&running=1",
  "section=chat&long=1&running=tasks",
  "section=chat&panel=thread",
  "section=chat&theme=dark&lang=en",
  "section=chat&listen=playing&long=1",
  "section=notices&long=1",
  "section=inbox&long=1",
  "section=inbox&theme=dark&lang=en",
  "section=inbox&empty=1",
  "section=cards&long=1",
  "section=cards&type=trajectory&long=1", "section=cards&type=trajectory&theme=dark&lang=en", // L158 « Créations » (TrajectoryCard.tsx)
  "section=cards&type=batch&long=1", "section=cards&type=batch&theme=dark&lang=en", // L99 lots en parallèle (BatchCard.tsx)
  "section=routines&long=1", "section=chat&math=1&theme=dark&lang=en", "section=chat&charts=1", "section=chat&charts=1&theme=dark&lang=en", // « Graphiques dans les réponses » (ChatChart.tsx)
  "section=chat&retired=1", // L142 L143 L156 (GalleryRoutines.tsx), L136 L147 L150 (GalleryChat.tsx)
  "section=today",
  "section=landing", "section=landing&theme=dark&lang=en", "section=landing&empty=1", // the public launch page (Landing.tsx)
  "section=landing&os=android", "section=landing&os=android&install=1&theme=dark&lang=en", "section=download", "section=download&os=android", "section=download&os=android&install=1&theme=dark&lang=en", "section=download&os=android&empty=1", "section=download&os=windows", "section=download&os=mac&theme=dark&lang=en", "section=download&os=ios", "section=download&os=linux&empty=1", // Android: web app install first, APK folded (AndroidInstall.tsx)
  "section=memoire&long=1",
  "section=lignes23&long=1",
  "section=lignes23&long=1&theme=dark&lang=en",
  "section=memoire&long=1&theme=dark&lang=en",
  "section=relais",
  "section=relais&os=windows&desk=old", "section=relais&os=windows&desk=unlinked&theme=dark&lang=de", "section=relais&os=windows&desk=linked&lang=zh", // « Relier cet ordinateur »: older app, app, linked (RelayLink.tsx)
  "section=routines",
  "section=routines&long=1&theme=dark&lang=en",
  "section=routines&empty=1",
  "section=createbot",
  "section=chantier",
  "section=chantier&long=1&theme=dark&lang=en",
  "section=chantier&empty=1",
  "section=tableau",
  "section=tableau&long=1&theme=dark&lang=en",
  "section=tableau&empty=1",
  "section=createbot&theme=dark&lang=en",
  "section=relais&theme=dark&lang=en&empty=1",
  "section=command",
  "section=command&long=1&theme=dark&lang=en",
  "section=command&empty=1",
  "section=surveillance",
  "section=announcements&long=1",
  "section=basics",
  "section=banners&long=1", "section=banners&long=1&theme=dark&lang=en",
  "section=empty", "section=empty&theme=dark&lang=en",
  "section=incidents&long=1", "section=incidents&long=1&theme=dark&lang=en", "section=incidents&empty=1",
  "section=groupes&long=1", "section=groupes&long=1&theme=dark&lang=en", "section=groupes&empty=1",
  "section=masquage&long=1", "section=masquage&long=1&theme=dark&lang=en",
  "section=evaluation", "section=evaluation&theme=dark&lang=en",
  "section=constellation&n=60", "section=constellation&n=60&list=1&long=1", "section=constellation&n=60&theme=dark&lang=en", "section=constellation&empty=1", // « Constellation de l'équipe » (GalleryConstellation.tsx)
  "section=catalogue&long=1", "section=catalogue&tab=skills", "section=catalogue&theme=dark&lang=en", "section=catalogue&empty=1", // « Catalogue de bots et compétences » (Catalogue.tsx)
  "section=skills&long=1",
  "section=pages", "section=pages&theme=dark&lang=en", // + workshop safety notices and signed addresses (PageSafety.tsx)
  "section=skills&theme=dark&lang=en",
  "section=skillhealth&long=1",
  "section=skillhealth&theme=dark&lang=en",
  "section=skillhealth&empty=1",
  "section=skillscan&long=1",
  "section=skillscan&theme=dark&lang=en",
  "section=recruit&long=1",
  "section=equipe&long=1",
  "section=equipe&view=update&theme=dark&lang=en",
  "section=equipe&view=share",
  "section=equipe&view=choose",
  "section=grants&long=1",
  "section=securite&long=1",
  "section=securite&theme=dark&lang=en",
  "section=securite&empty=1",
  "section=grants&theme=dark&lang=en",
  "section=grants&empty=1",
  "section=confiance&long=1",
  "section=confiance&theme=dark&lang=en",
  "section=confiance&view=report",
  "section=relecture&long=1",
  "section=relecture&theme=dark&lang=en",
  "section=relecture&empty=1",
  "section=creation", "section=creation&long=1&theme=dark&lang=en", "section=creation&empty=1", // audit OGAI: Settings → Keys → Création (GalleryMedia.tsx)
  "section=acces&long=1", "section=acces&theme=dark&lang=en", "section=acces&empty=1", "section=plus&long=1", "section=plus&theme=dark&lang=en", "section=plus&empty=1", // wave 9 L159 L184 (GalleryWave9.tsx)
  "section=ecran&long=1", "section=ecran&theme=dark&lang=en", "section=salons&long=1", // L149, L155, L167 (GalleryScreen.tsx, GalleryRooms.tsx)
  "section=studio", "section=studio&tab=film&long=1&theme=dark&lang=en", "section=studio&tab=text", "section=studio&tab=layers", // video editor (GalleryStudio.tsx)
];
const SCROLLERS = "pre, .agenda-cal, .xf-filter-pills, .readers-scroll, .final-home-tabs, .premium-xfield, .md-table, .card-detail, .segmented, .tabs, .gallery-bar, .cmd-states, .sheet-wrap, .traj-strip, .studio-timeline-scroll, .studio-tabs, .studio-phone-actions, .pub-aurora, .lx-clip"; // .lx-clip: the landing page's ribbons, scene strip, calendar and companion rows clip or scroll their own overflow on purpose; .studio-phone-actions: the editor's phone bottom bar scrolls sideways on purpose (faded edge); .traj-strip: the renders of a creation scroll sideways on purpose (L158); .pub-aurora: decorative box of the public pages that clips its glow on purpose (overflow: hidden) .xf-filter-pills, .readers-scroll, .final-home-tabs: the X-Field pages' filter pills, « Qui lit quoi » table and Accueil's tabs scroll sideways on a phone on purpose; .premium-xfield: the pages' Higgsfield header, drawn wider than the column and clipped by its own box (overflow: hidden)

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const selected = ONLY ? PAGES.filter(q => ONLY.test(q)) : PAGES;
if (!selected.length) throw new Error("ONLY matches no responsive fixture");
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const shots = process.env.SHOTS;
const shotFilter = process.env.SHOTS_FILTER ? new RegExp(process.env.SHOTS_FILTER) : null;
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const failures = [];
try {
  for (const [w, h] of WIDTHS) {
    const mobile = w < 800;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: "fr-FR" });
    for (const q of selected) {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}?dev=gallery&embed=1&${q}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      // Scroll every scrollable column through, so lazily laid out content is measured too.
      const result = await page.evaluate(horizontalOverflow, SCROLLERS);
      const label = `${w}px ${q}`;
      if (errors.length) failures.push(`${label}: page error: ${errors[0]}`);
      if (result.scrollWidth > result.vw) failures.push(`${label}: the page scrolls sideways (${result.scrollWidth} > ${result.vw})`);
      if (result.out.length) failures.push(`${label}: past the edge: ${result.out.join(", ")}`);
      for (const trap of await page.evaluate(`(${scrollTrap.toString()})()`)) failures.push(`${label}: cannot scroll to the end: ${trap}`); // scroll-rule.mjs
      // Prove every explicit fold can be opened by a real click, then repeat both layout and scroll checks on the full content.
      const closed = page.locator("button.md-fold[aria-expanded=false]");
      const foldCount = await closed.count();
      if (foldCount) {
        try {
          for (let n = 0; n < foldCount; n++) await closed.first().click({ timeout: 5000 });
          if (await closed.count() || await page.locator(".md-folded[data-fold=closed]").count()) throw new Error("a fold did not open");
          const expanded = await page.evaluate(horizontalOverflow, SCROLLERS);
          if (expanded.scrollWidth > expanded.vw || expanded.out.length) failures.push(`${label}: expanded content overflows: ${expanded.out.join(", ") || expanded.scrollWidth}`);
          for (const trap of await page.evaluate(`(${scrollTrap.toString()})()`)) failures.push(`${label}: expanded content: ${trap}`);
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          failures.push(`${label}: a folded block cannot be opened by its visible control: ${detail}`);
        }
      }
      if (shots && (!shotFilter || shotFilter.test(q))) await page.screenshot({ path: join(shots, `${w}-${q.replace(/[^a-z0-9]+/gi, "_")}.png`) });
      // The explicit slash-picker fixture uses the same fake account/bot as later chat fixtures.
      // Prove the picker and its saved draft, then clear that fixture's draft through the real composer
      // before closing the page. Otherwise the app correctly restores '/' on a later page and its open
      // picker covers unrelated transcript controls (e.g. the table's Show all button).
      if (q === "section=confort6&slash=1&long=1") {
        try {
          const composer = page.locator("textarea.composer-input"), picker = page.locator(".slash-picker[role=listbox]");
          const key = "sklubot.draft.v2:gallery-user:bot_gallery:1";
          await picker.waitFor({ state: "visible", timeout: 5000 });
          if (!(await picker.getByRole("option").count()) || await composer.inputValue() !== "/") throw new Error("slash picker did not open for the fixture's draft");
          await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) ?? "null")?.text === "/", key, { timeout: 5000 });
          await composer.press("Escape");
          await picker.waitFor({ state: "hidden", timeout: 5000 });
          if (await composer.inputValue() !== "/") throw new Error("Escape must not discard the user's draft");
          await composer.fill("");
          if (await composer.inputValue() !== "") throw new Error("the cleared composer still contains the draft");
          await page.waitForFunction(k => localStorage.getItem(k) === null, key, { timeout: 5000 });
        } catch (error) {
          failures.push(`${label}: slash picker / saved draft cleanup did not complete: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      await page.close();
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) {
  console.error(`check:responsive — ${failures.length} problem(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`check:responsive — ${selected.length} pages × ${WIDTHS.length} widths: nothing wider than the screen, every end reachable by scrolling.`);
