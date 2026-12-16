// The nine destinations (src/lib/destinations.ts, docs/experience/MISE-EN-OEUVRE.md): every screen belongs to one
// destination, the addresses (?view=) and their redirects, the phone's bar and « Plus » sheet, the ⌘K words.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ALIASES, DEFAULT_VIEW, PRODUCTION, DESTINATION_KEYWORDS, DESTINATION_OF, DESTINATION_TABS, DESTINATIONS, PHONE_BAR, PHONE_MORE, SLUG, VIEWS,
  NOTHING_OPEN, isLegacyAddress, searchFor, tabsFor, viewFromSearch, workFromSearch,
} from "../src/lib/destinations.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("nine destinations, in the dossier's order then the Production group; Réglages is not one of them", () => {
  assert.deepEqual([...DESTINATIONS], ["home", "conversations", "missions", "creations", "knowledge", "agents", "apps", "workflows", "social"]);
  assert.deepEqual([...PRODUCTION], ["workflows", "social"]);
  assert.ok(!DESTINATIONS.includes("settings"));
});

test("every screen of the app belongs to exactly one destination, and each destination opens on one of its own", () => {
  for (const v of VIEWS) assert.ok(DESTINATIONS.includes(DESTINATION_OF[v]), v);
  for (const d of DESTINATIONS) assert.equal(DESTINATION_OF[DEFAULT_VIEW[d]], d, d);
  // The existing screens keep a home: Aujourd'hui, Commandement, À valider, Surveillance, Annonces inside Accueil.
  for (const v of ["today", "command", "inbox", "surveillance", "announcements"]) assert.equal(DESTINATION_OF[v], "home", v);
  assert.equal(DESTINATION_OF.chat, "conversations");
  assert.equal(DESTINATION_OF.tasks, "missions");
  assert.equal(DESTINATION_OF.docs, "creations");
  // A destination's tabs are its own screens, Synthèse first.
  for (const d of DESTINATIONS) for (const v of DESTINATION_TABS[d]) assert.equal(DESTINATION_OF[v], d, `${d}/${v}`);
  assert.equal(DESTINATION_TABS.home[0], "home");
});

test("every screen has its own address, and the address names it back", () => {
  const slugs = Object.values(SLUG);
  assert.equal(new Set(slugs).size, slugs.length, "slugs are unique");
  for (const v of VIEWS) assert.equal(viewFromSearch(`?view=${SLUG[v]}`), v, v);
  assert.equal(viewFromSearch(""), null);
  assert.equal(viewFromSearch("?view=nowhere"), null);
  assert.equal(viewFromSearch("?view=security"), null, "?view=security stays the store's (Réglages → Sécurité)");
});

test("older addresses keep working and are redirected to the current names", () => {
  // From e-mails, notifications and the Sentinelle (server push.ts, today.ts, sentinel/alerts.ts, announcements.ts).
  for (const v of ["today", "surveillance", "command", "docs"]) assert.ok(viewFromSearch(`?view=${v}`), v);
  assert.equal(viewFromSearch("?view=docs"), "docs");
  assert.equal(viewFromSearch("?view=chat"), "chat");
  assert.equal(viewFromSearch("?view=tasks"), "tasks");
  assert.equal(viewFromSearch("?view=inbox"), "inbox");
  assert.equal(viewFromSearch("?view=Accueil"), "home", "case and French names");
  assert.equal(viewFromSearch("?view=connaissances"), "knowledge");
  assert.ok(isLegacyAddress("?view=chat") && isLegacyAddress("?view=docs") && isLegacyAddress("?view=inbox"));
  assert.ok(!isLegacyAddress("?view=tasks"), "lot B: the tasks keep their own address, a tab of Missions");
  assert.ok(!isLegacyAddress("?view=today"), "today is still its own name");
  assert.ok(!isLegacyAddress("?view=missions"));
  for (const [alias, view] of Object.entries(ALIASES)) assert.ok(VIEWS.includes(view), alias);
});

test("the address of a screen keeps the other parameters; a conversation keeps its bot", () => {
  assert.equal(searchFor("home", "", null), "?view=home");
  assert.equal(searchFor("chat", "?view=home", "b1"), "?view=conversations&bot=b1");
  assert.equal(searchFor("agents", "?view=conversations&bot=b1", "b1"), "?view=agents", "the bot is the conversation's only");
  assert.equal(searchFor("tasks", "?artifact=abc&view=chat", null), "?artifact=abc&view=tasks", "other parameters are kept");
  assert.equal(searchFor("today", "?dev=gallery&section=app", null), "?dev=gallery&section=app&view=today");
});

test("on a phone: four destinations in the bar, the others in « Plus », none lost", () => {
  assert.deepEqual([...PHONE_BAR], ["home", "conversations", "missions", "agents"]);
  assert.deepEqual([...PHONE_MORE], ["creations", "knowledge", "apps", "workflows", "social"]);
  assert.deepEqual([...PHONE_BAR, ...PHONE_MORE].sort(), [...DESTINATIONS].sort());
});

test("tabs leave out what this person may not see (Surveillance, Annonces)", () => {
  assert.deepEqual(tabsFor("home", (v) => v !== "surveillance" && v !== "announcements"), ["home", "inbox", "command", "today"]);
  assert.deepEqual(tabsFor("home", () => true), ["home", "inbox", "command", "today", "surveillance", "announcements"]);
  assert.deepEqual(tabsFor("agents", () => true), ["agents"]);
});

test("⌘K: the old names and synonyms find their destination", () => {
  const find = (q) => DESTINATIONS.filter((d) => DESTINATION_KEYWORDS[d].includes(q));
  for (const [q, d] of [["aujourd'hui", "home"], ["today", "home"], ["commandement", "home"], ["à valider", "home"], ["tâches", "missions"], ["tasks", "missions"], ["documents", "creations"], ["mémoire", "knowledge"], ["connecteurs", "apps"], ["mcp", "apps"], ["équipe", "agents"], ["discussions", "conversations"], ["automatisations", "workflows"], ["postiz", "social"]]) {
    assert.ok(find(q).includes(d), `${q} → ${d}`);
  }
  const palette = read("../src/components/CommandPalette.tsx");
  assert.match(palette, /matchesNavigation\(`\$\{c\.label\} \$\{c\.keywords\}`/, "the palette matches the destinations' keywords");
});

test("the sidebar holds the seven destinations of the mockups, then a Production group with every studio; À valider and the Accueil screens stay one search away", () => {
  const nav = read("../src/components/NativeDestinationNav.tsx");
  // The owner asked to see every tool in the sidebar (it used to stop at the seven destinations).
  assert.match(nav, /destinationLabel\(locale,"production"\)/, "the Production heading");
  for (const [id, view] of [["social", "social"], ["workflow", "workflow"], ["design", "design"], ["developer", "developer"]]) assert.match(nav, new RegExp(`id:"${id}"[^}]*view:"${view}"`), id);
  assert.match(nav, /id:"video-studio"[^}]*icon:"play"/, "the Studio vidéo row");
  assert.match(nav, /openModal\(\{kind:"videoStudio"\}\)/, "the Studio vidéo row opens its window");
  assert.doesNotMatch(nav, /InboxNavRow/, "À valider stays out of the sidebar");
  assert.equal([...nav.matchAll(/id:"(home|conversations|missions|creations|knowledge|agents|apps)"/g)].length, 0, "the seven destinations still come from CORE_DESTINATIONS");
  const palette = read("../src/components/CommandPalette.tsx");
  for (const v of ["inbox", "workflow", "social", "design", "developer", "surveillance", "announcements"]) assert.match(palette, new RegExp(`s\\.setView\\("${v}"\\)`), v);
});

test("the release build mounts the finished screens: Connaissances, Agents, Applications, and mission / création pages", () => {
  const app = read("../src/App.tsx");
  assert.doesNotMatch(app, /VITE_FIN03_PIXEL_CLOSE_CANDIDATE/, "no build flag hides the finished screens any more");
  for (const v of ["PixelKnowledgeView", "PixelAppsView", "PixelAgentsView"]) assert.match(app, new RegExp(`<${v} />`), v);
  assert.match(app, /view === "tasks" \? <Suspense fallback=\{<div className="boot" aria-busy="true" \/>\}><PixelMissionsView \/>/, "Missions is the full screen of mockup 04, which opens a mission's page");
  assert.match(app, /view === "docs" \? \(openCreationId \? [\s\S]*<CreationPage /, "a création card opens its page");
  assert.match(read("../src/main.tsx"), /^import "\.\/styles\/destinations\.css";$/m);
});

test("the shell: Accueil first, the address in sync, a real navigation with aria-current and the phone bar", () => {
  assert.equal(DEFAULT_VIEW.home, "home", "Accueil is the home destination's first screen");
  const app = read("../src/App.tsx");
  assert.match(app, /useRouteSync\(\)/);
  assert.match(app, /<PhoneBar \/>/);
  const nav = read("../src/components/DestinationNav.tsx");
  assert.match(nav, /aria-current=\{current === d \? "page" : undefined\}/);
  assert.match(nav, /className="plus-sheet"/);
  assert.match(nav, /PHONE_MORE\.map/);
  assert.doesNotMatch(read("../src/components/Sidebar.tsx"), /setView\(view === "\w+" \? "chat"/, "a destination no longer flips back to the chat");
  // The phone bar is rendered in every build, so its rules load in every build (main.tsx), not with the Pixel Close styles.
  assert.match(read("../src/main.tsx"), /^import "\.\/styles\/phone-bar\.css";$/m);
  const bar = read("../src/styles/phone-bar.css");
  assert.match(bar, /^\.phone-bar \{ display: none; \}$/m, "outside a phone the bar takes no grid cell of .shell");
  assert.match(bar, /@media \(max-width: 720px\)[\s\S]*\.phone-bar \{ position: fixed/);
  assert.doesNotMatch(read("../src/styles/destinations.css"), /\.phone-bar/);
  const css = read("../src/styles/destinations.css");
  assert.match(css, /\.sidebar \.dest-nav \{ display: none; \}/, "the phone's drawer is the conversations' list");
});
