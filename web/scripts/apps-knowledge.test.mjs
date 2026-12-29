// Lot D — the Applications and Connaissances pages (src/lib/appsKnowledge.ts, src/components/AppsView.tsx, AppPage.tsx,
// KnowledgeView.tsx, KnowledgeSource.tsx): stable addresses (`?view=apps&app=<id>`, `?view=knowledge&source=<id>`), the
// server's answers checked before they are shown, the catalogue's groups, the access log's words, who reads what, the
// exact message of a note, the files, and the states (loading, error, not found, offline, empty).
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentsUsing, appIcon, appName, catalogGroups, fileHref, logKey, parseApp, parseAppsView, parseHits, parseSourcePage, parseSources, nonEmpty, readMatrix, shownMemories, sourceGroups } from "../src/lib/appsKnowledge.ts";
import { NOTHING_OPEN, searchFor, workFromSearch } from "../src/lib/destinations.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const cap = (state = "available") => ({ id: "app:x", state, reason: "appReady", action: null });
const gmail = { id: "nac_1", kind: "account", name: "Gmail — pro", app: "gmail", capability: cap(), accounts: [{ label: "pro", identity: "lea@example.com", connectedBy: "Léa", connectedAt: 1, status: "ready" }],
  scopes: [{ name: "https://www.googleapis.com/auth/gmail.modify", readOnly: null }], agents: [{ botId: "b1", name: "Juno", allowed: true, detail: null }, { botId: "b2", name: "Atlas", allowed: false, detail: null }], log: [{ at: 5, botId: "b1", botName: "Juno", code: "journal", what: "Recherche", status: "done" }] };

test("stable addresses: an app's page and a source's page, kept by a reload, dropped elsewhere; ids checked", () => {
  assert.equal(searchFor("apps", "", null, { ...NOTHING_OPEN, app: "nac_1" }), "?view=apps&app=nac_1");
  assert.equal(searchFor("knowledge", "", null, { ...NOTHING_OPEN, source: "memory-b1" }), "?view=knowledge&source=memory-b1");
  assert.equal(searchFor("missions", "?app=nac_1&source=x", null, { ...NOTHING_OPEN, app: "nac_1" }), "?view=missions", "another screen drops them");
  assert.deepEqual([workFromSearch("?view=apps&app=telephony").app, workFromSearch("?view=knowledge&source=team-folder").source], ["telephony", "team-folder"]);
  assert.equal(workFromSearch("?view=apps&app=../etc").app, null);
  const nav = read("../src/components/DestinationNav.tsx");
  assert.match(nav, /dest === "apps" \|\| dest === "knowledge"\) useWorkRoute\.setState\(NOTHING_OPEN\)/, "the destination opens on its list");
});

test("the server's answers are checked: a wrong shape is an error, a half-read entry is left out, never shown as working", () => {
  assert.equal(parseAppsView({ apps: "x" }), null);
  assert.equal(parseAppsView(null), null);
  const v = parseAppsView({ apps: [gmail, { id: "bad id!", kind: "tool", name: "x" }, { id: "t", kind: "nope", name: "x" }], catalog: [{ id: "native-outlook", kind: "native", name: "Outlook", category: "Mail", description: "", capability: { id: "app:native-outlook", state: "needs_setup", reason: "appNotConnected", action: { kind: "connectors", catalogId: "native-outlook" } } }] });
  assert.deepEqual(v.apps.map((a) => a.id), ["nac_1"]);
  assert.equal(v.marketplace,undefined,"old projection must not appear as an empty storefront");
  const m={id:"native-gmail",kind:"native",name:"Gmail",category:"Mail",description:"Mail",method:"native",connectionIds:["nac_1"],capability:gmail.capability};
  assert.equal(parseAppsView({apps:[gmail],catalog:[],marketplace:[m]}).marketplace.length,1);
  assert.equal(parseAppsView({apps:[gmail],catalog:[],marketplace:[{...m,connectionIds:["foreign"]}]}).marketplace,undefined);
  assert.equal(parseAppsView({apps:[],catalog:[],marketplace:[{...m,connectionIds:[]}]}).marketplace,undefined,"available without an actual linked account refused");
  assert.equal(parseAppsView({apps:[],catalog:[],marketplace:[]}).marketplace,undefined);
  assert.equal(parseApp({ ...gmail, capability: { state: "available" } }).capability.state, "temporarily_unavailable", "a capability without an id is not believed");
  assert.equal(parseApp({ ...gmail, log: null }).log, null, "no journal kept: said, not shown as empty");
  assert.equal(parseSources({ nope: 1 }), null);
  assert.equal(parseSourcePage({ items: [] }), null, "no source: an error");
  assert.equal(parseHits({ hits: [{ sourceId: "x", kind: "weird" }] }).length, 0);
  const page = parseSourcePage({ source: { id: "memory-b1", kind: "memory", name: "Juno", botId: "b1", count: 1, updatedAt: 1, capability: cap(), readers: [] }, items: [{ id: "m1", title: "", text: "Thé vert", at: 1, tag: "chat", provenance: { kind: "message", ref: "javascript:alert(1)", at: 1, quote: "q" } }], total: 1 });
  assert.equal(page.items[0].provenance.ref, null, "only a message reference opens");
});

test("the catalogue: channels and telephony first, then built-in apps, then the tools by category; who uses an app; the log's words", () => {
  const entry = (id, kind, category = "") => ({ id, kind, name: id, category, description: "", capability: cap("needs_setup") });
  const groups = catalogGroups([entry("stripe", "catalog", "Business"), entry("native-gmail", "native"), entry("channel-telegram", "channel"), entry("telephony", "telephony"), entry("notion", "catalog", "Productivity")]);
  assert.deepEqual(groups.map((g) => g.key), ["channels", "native", "Business", "Productivity"]);
  assert.deepEqual(agentsUsing(gmail), { n: 1, total: 2 });
  assert.equal(logKey("call.in"), "apps.log.call.in");
  assert.equal(logKey("journal"), null);
  assert.equal(logKey("<script>"), null);
  assert.equal(appIcon({ kind: "telephony", app: "telephony" }), "phone");
  const t = (k) => `«${k}»`;
  assert.equal(appName({ kind: "telephony", name: "Telephony", app: "telephony" }, t), "«cap.name.telephony»", "our own names in the reader's language");
  assert.equal(appName(gmail, t), "Gmail — pro");
});

test("sources by kind, who reads what, file downloads", () => {
  const s = (id, kind, readers, botId = null) => ({ id, kind, name: "x", botId, count: 1, updatedAt: null, capability: cap(), readers });
  const list = [
    s("memory-b1", "memory", [{ botId: "b1", name: "Juno", reads: "always" }], "b1"),
    s("archives-b1", "archives", [{ botId: "b1", name: "Juno", reads: "onRequest" }], "b1"),
    s("team-workspace-w", "team", [{ botId: "b1", name: "Juno", reads: "no" }, { botId: "b2", name: "Atlas", reads: "always" }]),
    s("files-b2", "files", [{ botId: "b2", name: "Atlas", reads: "off" }], "b2"),
    s("team-folder", "teamFolder", [{ botId: "b2", name: "Atlas", reads: "always" }]),
  ];
  assert.deepEqual(sourceGroups(list).map((g) => g.kind), ["memory", "team", "archives", "files"]);
  assert.deepEqual(sourceGroups(list).find((g) => g.kind === "files").sources.map((x) => x.id), ["files-b2", "team-folder"], "the team folder with the files");
  const m = readMatrix(list);
  assert.deepEqual(m.find((r) => r.botId === "b1").cells, { memory: "always", archives: "onRequest" }, "a kind it does not read is left empty (shown as « Non »)");
  assert.equal(m.find((r) => r.botId === "b2").cells.files, "always", "the strongest reading wins");
  assert.equal(fileHref({ kind: "files", botId: "b 1" }, "a/b c.txt"), "/api/bots/b%201/files/download?path=a%2Fb%20c.txt");
  assert.equal(fileHref({ kind: "teamFolder", botId: null }, "x"), "/api/team-folder/files/download?path=x");
  assert.equal(fileHref({ kind: "memory", botId: "b1" }, "x"), null);
});

test("the pages: real states, the existing flows reused, the exact message of a note, no sample data", () => {
  const apps = read("../src/components/AppsView.tsx"), page = read("../src/components/AppPage.tsx");
  const know = read("../src/components/KnowledgeView.tsx"), source = read("../src/components/KnowledgeSource.tsx");
  for (const [name, src] of [["AppsView", apps], ["AppPage", page], ["KnowledgeView", know], ["KnowledgeSource", source]]) {
    assert.match(src, /<Loading/, `${name}: loading`);
    assert.match(src, /ErrorNote/, `${name}: error`);
    assert.match(src, /cap\.action\.retry/, `${name}: retry`);
    assert.doesNotMatch(src, /demo_|fixture|sample/i, `${name}: no sample data in a real screen`);
  }
  assert.match(apps, /apps\.offline/);
  assert.match(know, /apps\.offline/);
  assert.match(page, /res\.notFound/, "an app that is not this account's");
  assert.match(source, /res\.notFound/);
  assert.match(page, /openModal\(\{ kind: "connectors", catalogId \}\)/, "reconnect and manage through the existing catalogue");
  // « Déconnecter » really disconnects (it used to open the same catalogue window as « Gérer »): a two-step confirmation,
  // then the existing removal calls, then the lists are read again and the page goes back to the list.
  assert.match(page, /<ConfirmButton[^>]*label=\{t\("apps\.disconnect"\)\}[^>]*onConfirm=\{disconnect\}/, "disconnect asks for confirmation first");
  assert.doesNotMatch(page, /onClick=\{\(\) => s\.openModal\(\{ kind: "connectors", catalogId \}\)\}>\{t\("apps\.disconnect"\)\}/, "disconnect no longer just opens the catalogue");
  assert.match(page, /api\("DELETE", app\.kind === "account" \? `\/native\/accounts\/\$\{encodeURIComponent\(app\.id\)\}` : `\/connectors\/\$\{encodeURIComponent\(app\.id\)\}`\)/, "the existing disconnect routes");
  assert.match(page, /s\.loadNative\(\) : s\.loadConnectors\(\)/, "the lists are read again");
  assert.match(page, /onGone=\{\(\) => \{ res\.reload\(\); back\(\); \}\}/, "the page is refreshed and goes back");
  assert.doesNotMatch(page, /window\.confirm/, "the app's own confirmation, not the browser's");
  assert.doesNotMatch(page, /openAppSettings\("telephony"\)/, "no dead telephony route: the historical Twilio screen is absent from the unified shell");
  assert.match(page, /apps\.page\.logPhone/, "telephony: the phone log note instead");
  assert.match(page, /openBotSettings\(first, app\.app === "telegram" \? "telegram" : "channels"\)/, "an agent's channels");
  assert.match(page, /apps\.page\.noLogKept/, "no journal kept: said");
  assert.match(source, /openRef\(item\.provenance!\.ref!\)/, "the exact message through the resolver");
  assert.match(source, /knowledge\.origin\.\$\{item\.provenance\.kind\}/, "an origin not kept: said");
  assert.match(know, /<table className="readers-table[ "]/, "who reads what: a real table");
  assert.match(know, /scope="col"/);
  assert.match(apps, /not_delivered/, "what is not built yet, from the projection");
});

test("every new text exists in the seven dictionaries", () => {
  const files = ["AppsView", "AppPage", "KnowledgeView", "KnowledgeSource"].map((f) => read(`../src/components/${f}.tsx`)).join("\n");
  const keys = [...new Set([...files.matchAll(/"((?:apps|knowledge)\.[a-zA-Z.]+)"/g)].map((m) => m[1]))].filter((k) => !k.endsWith("."));
  const plurals = ["apps.optionsLead", "knowledge.messages", "knowledge.count.memory", "knowledge.count.archives", "knowledge.count.files", "knowledge.count.docs", "knowledge.count.team"];
  for (const lang of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const dict = read(`../src/i18n/${lang}.ts`);
    for (const k of keys.filter((x) => !plurals.includes(x))) assert.match(dict, new RegExp(`"${k.replace(/\./g, "\\.")}": "`), `${lang} ${k}`);
    for (const p of plurals) assert.match(dict, new RegExp(`"${p.replace(/\./g, "\\.")}_other": "`), `${lang} ${p}`);
  }
});

test("right to left: the new styles use logical properties only", () => {
  const css = read("../src/components/AppsKnowledge.css");
  assert.doesNotMatch(css, /(margin|padding|border)-(left|right)\b|\b(left|right)\s*:|text-align:\s*(left|right)/, "logical properties (inline-start / inline-end)");
});

test("Connaissances: the memories holding notes, every memory while none holds one", () => {
  const mem = (id, count) => ({ id, kind: "memory", name: id, botId: id, count, updatedAt: null, capability: cap(), readers: [] });
  assert.deepEqual(shownMemories([mem("juno", 42), mem("rio", 0), mem("atlas", 17), mem("sage", null)]).map((m) => m.id), ["juno", "atlas"]);
  assert.deepEqual(shownMemories([mem("juno", 0), mem("rio", null)]).map((m) => m.id), ["juno", "rio"], "a new team still sees its memories");
  const files = (id, count) => ({ ...mem(id, count), kind: "files" });
  assert.deepEqual(nonEmpty([files("juno", 9), files("mira", 0), files("team", null)]).map((f) => f.id), ["juno", "team"], "an empty library is left out, an uncounted one kept");
  assert.deepEqual(nonEmpty([files("mira", 0)]).map((f) => f.id), ["mira"]);
});
