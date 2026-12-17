// Lot B-UI, Missions and Créations on screen (src/lib/missionView.ts, src/lib/destinations.ts, src/lib/home.ts,
// server/src/clientshared/workpaths.ts, docs/experience/MISSIONS-CREATIONS.md): the list's order and filters, the
// operational state words (never the companion's mood), the conflict flow of an edit, the catalogue's filters, the
// addresses and resolver paths, Accueil's real missions and results, « Créer une mission depuis ce message », the
// conversation's chip and the phone's three surfaces.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MISSION_STATE, activeFilters, changedFields, deadlineState, draftOf, fileShape, fileSource, filterCreations, filterMissions, groupCounts, NO_CREATION_FILTER,
  NO_MISSION_FILTER, orderDecisions, patchOf, progressOf, reapply, sortMissions,
} from "../src/lib/missionView.ts";
import { DEFAULT_VIEW, DESTINATION_OF, DESTINATION_TABS, NOTHING_OPEN, SLUG, searchFor, viewFromSearch, workFromSearch } from "../src/lib/destinations.ts";
import { homeWork, openMissionCount } from "../src/lib/home.ts";
import { isWorkPath, parseWorkPath, workPathOf } from "../../server/src/clientshared/workpaths.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const H = 3_600_000;
const NOW = 1_800_000_000_000;
const mission = (id, state, extra = {}) => ({
  id, title: id, goal: "", status: state === "decision" ? "running" : state, state, statusSource: "own", progress: null, progressNote: "", ownerId: "u", createdBy: "u",
  botId: "b1", helperIds: [], constraints: { budgetUsd: null, deadline: null, approvals: "default" }, origin: { kind: "manual", target: null, ref: "" },
  pendingDecisions: state === "decision" ? 1 : 0, creationCount: 0, rev: 1, createdAt: NOW - 10 * H, updatedAt: NOW - H, endedAt: null, ...extra,
});
const creation = (id, extra = {}) => ({ id, title: id, kind: "document", status: "draft", botId: "b1", missionId: null, currentVersionId: null, versionCount: 0, stage: "", rev: 1, createdAt: NOW - 50 * H, updatedAt: NOW - H, cover: null, ...extra });

test("the list's order: a decision waiting first, then what is stuck, what moves, what is over; newest first within", () => {
  const list = [mission("done", "done"), mission("run-old", "running", { updatedAt: NOW - 5 * H }), mission("dec", "decision"), mission("blocked", "blocked"), mission("run-new", "running", { updatedAt: NOW - H / 2 }), mission("draft", "draft")];
  assert.deepEqual(sortMissions(list).map((m) => m.id), ["dec", "blocked", "run-new", "run-old", "draft", "done"]);
});

test("every operational state has an icon and a tone, and its word in every dictionary — never the companion's mood", () => {
  const states = ["draft", "waiting", "running", "decision", "paused", "blocked", "stopped", "done", "failed", "uncertain", "cancelled"];
  assert.deepEqual(Object.keys(MISSION_STATE).sort(), [...states].sort());
  for (const lang of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const dict = read(`../src/i18n/${lang}.ts`);
    for (const s of states) assert.match(dict, new RegExp(`"mission\\.status\\.${s}": "`), `${lang} mission.status.${s}`);
    for (const s of ["draft", "review", "approved", "published"]) assert.match(dict, new RegExp(`"creation\\.status\\.${s}": "`), `${lang} creation.status.${s}`);
    for (const k of ["document", "code", "app", "artifact", "page", "image", "video", "audio", "files", "report", "other"]) assert.match(dict, new RegExp(`"creation\\.kind\\.${k}": "`), `${lang} creation.kind.${k}`);
  }
  // The state chip comes from the mission's own state, not from the bot's expression (botState / Character).
  const parts = read("../src/components/WorkParts.tsx");
  assert.match(parts, /MISSION_STATE\[state\]/);
  assert.doesNotMatch(parts, /useBotState|botState|live\[/, "the state chip never reads the bot's live state or expression");
});

test("filters: state groups, agent as responsible or helper, origin, words without accents; counts per group", () => {
  const list = [
    mission("Écrire la brochure", "running", { helperIds: ["b2"], origin: { kind: "conversation", target: null, ref: "" } }),
    mission("Payer", "decision"), mission("Vieille", "done"), mission("Ratée", "failed", { botId: "b2" }),
  ];
  assert.deepEqual(filterMissions(list, NO_MISSION_FILTER).map((m) => m.id), ["Payer", "Écrire la brochure"], "open by default");
  assert.deepEqual(filterMissions(list, { ...NO_MISSION_FILTER, group: "decision" }).map((m) => m.id), ["Payer"]);
  assert.deepEqual(filterMissions(list, { ...NO_MISSION_FILTER, group: "ended" }).map((m) => m.id), ["Ratée"]);
  assert.deepEqual(filterMissions(list, { ...NO_MISSION_FILTER, group: "all", botId: "b2" }).map((m) => m.id), ["Écrire la brochure", "Ratée"], "a helper counts");
  assert.deepEqual(filterMissions(list, { ...NO_MISSION_FILTER, group: "all", origin: "conversation" }).map((m) => m.id), ["Écrire la brochure"]);
  assert.deepEqual(filterMissions(list, { ...NO_MISSION_FILTER, group: "all", q: "ecrire" }).map((m) => m.id), ["Écrire la brochure"], "accents folded");
  assert.deepEqual(groupCounts(list), { open: 2, decision: 1, done: 1, ended: 1, all: 4 });
  assert.equal(activeFilters(NO_MISSION_FILTER), 0);
  assert.equal(activeFilters({ ...NO_MISSION_FILTER, botId: "b2", q: "x" }), 2);
});

test("a card says only what is known: no made-up progress, a late deadline only while open", () => {
  assert.equal(progressOf({ progress: null }), null);
  assert.equal(progressOf({ progress: 140 }), 100);
  assert.equal(progressOf({ progress: 42.4 }), 42);
  assert.equal(deadlineState(mission("a", "running"), NOW), "none");
  assert.equal(deadlineState(mission("a", "running", { constraints: { budgetUsd: null, deadline: NOW - H, approvals: "default" } }), NOW), "late");
  assert.equal(deadlineState(mission("a", "done", { constraints: { budgetUsd: null, deadline: NOW - H, approvals: "default" } }), NOW), "ahead");
  const d = orderDecisions([{ approvalId: "1", status: "allowed", askedAt: 9 }, { approvalId: "2", status: "pending", askedAt: 1 }, { approvalId: "3", status: "pending", askedAt: 5 }]);
  assert.deepEqual(d.map((x) => x.approvalId), ["3", "2", "1"], "the waiting ones first");
});

test("conflict flow: only the changed fields are sent with their revision; after a 409 they are put back on the latest", () => {
  const base = draftOf(mission("m", "running", { title: "Brochure", goal: "Two pages" }));
  const mine = { ...base, title: "Brochure v2", budgetUsd: 20 };
  assert.deepEqual(changedFields(base, mine), ["title", "budgetUsd"]);
  assert.deepEqual(patchOf(base, mine, 3), { expectedRev: 3, title: "Brochure v2", constraints: { budgetUsd: 20, deadline: null, approvals: "default" } });
  assert.deepEqual(patchOf(base, base, 3), { expectedRev: 3 }, "nothing changed, nothing sent");
  // Meanwhile a bot moved the state and someone else renamed it.
  const theirs = { ...base, status: "blocked", title: "Brochure (print)" };
  const r = reapply(base, mine, theirs);
  assert.equal(r.draft.status, "blocked", "their change is kept");
  assert.equal(r.draft.title, "Brochure v2", "mine is put back");
  assert.equal(r.draft.budgetUsd, 20);
  assert.deepEqual(r.clashes, ["title"], "the field both changed is named");
  const page = read("../src/components/MissionEdit.tsx");
  assert.match(page, /conflictOf\(e\)/);
  assert.match(page, /revision_conflict/);
  assert.match(page, /mission\.conflict\.reapply/);
  const cr = read("../src/components/AtelierVersions.tsx");
  assert.match(cr, /version_conflict/, "a restore on a stale base shows the latest version");
});

test("the catalogue's filters: mission (or none), agent, kind, status, date, words; newest first", () => {
  const list = [
    creation("Affiche", { kind: "image", missionId: "m1", updatedAt: NOW - 2 * H, cover: { kind: "render", path: "a.png", name: "a.png", bytes: 1, digest: null, renderId: 4, media: "image" } }),
    creation("Brochure", { missionId: "m1", status: "review", updatedAt: NOW - H }),
    creation("Vieux rapport", { kind: "report", botId: "b2", updatedAt: NOW - 40 * 24 * H }),
  ];
  const f = (p) => filterCreations(list, { ...NO_CREATION_FILTER, ...p }, NOW).map((c) => c.id);
  assert.deepEqual(f({}), ["Brochure", "Affiche", "Vieux rapport"]);
  assert.deepEqual(f({ missionId: "m1" }), ["Brochure", "Affiche"]);
  assert.deepEqual(f({ missionId: "none" }), ["Vieux rapport"]);
  assert.deepEqual(f({ botId: "b2" }), ["Vieux rapport"]);
  assert.deepEqual(f({ kind: "image" }), ["Affiche"]);
  assert.deepEqual(f({ status: "review" }), ["Brochure"]);
  assert.deepEqual(f({ period: "week" }), ["Brochure", "Affiche"]);
  assert.deepEqual(f({ q: "AFF" }), ["Affiche"]);
  assert.equal(fileSource("b1", "cre_1", list[0].cover), "/api/bots/b1/creations/cre_1/renders/4", "a render thumbnail through the trajectory's route");
  assert.equal(fileSource("b1", "cre_1", { kind: "page", path: "p.html", name: "p", bytes: 1, digest: null, pageToken: "tok", pageVersion: 7 }), "/api/pages/tok/versions/7/view", "a page through its sandboxed version preview");
  assert.equal(fileSource("b 1", "c", { kind: "library", path: "docs/a b.md", name: "a", bytes: 1, digest: null }), "/api/bots/b%201/files/view?path=docs%2Fa%20b.md");
  assert.equal(fileShape({ kind: "library", path: "x/notes.md", name: "notes.md" }), "text");
  assert.equal(fileShape({ kind: "library", path: "clip.mp4", name: "clip.mp4" }), "video");
  assert.equal(fileShape({ kind: "library", path: "data.bin", name: "data.bin" }), "download");
  assert.match(read("../src/components/CreationVersion.tsx"), /sandbox="allow-scripts"/, "a page never runs with the app's origin");
});

test("addresses: Missions and Créations are destinations of their own, their old screens tabs; an open item is in the address", () => {
  assert.equal(DEFAULT_VIEW.missions, "missions");
  assert.equal(DEFAULT_VIEW.creations, "creations");
  assert.deepEqual([...DESTINATION_TABS.missions], ["missions", "tasks"], "the board's tasks stay a view of Missions");
  assert.deepEqual([...DESTINATION_TABS.creations], ["creations", "docs"], "shared documents stay reachable");
  assert.equal(DESTINATION_OF.tasks, "missions");
  assert.equal(SLUG.docs, "documents");
  assert.equal(viewFromSearch("?view=docs"), "docs", "older links of shared documents still open them");
  assert.equal(viewFromSearch("?view=mission"), "missions");
  assert.equal(searchFor("missions", "?view=home", null, { ...NOTHING_OPEN, mission: "mis_1" }), "?view=missions&mission=mis_1");
  assert.equal(searchFor("creations", "?view=missions&mission=mis_1", null, { mission: "mis_1", creation: "cre_2", version: "crv_3" }), "?view=creations&creation=cre_2&version=crv_3", "only the destination's own item");
  assert.equal(searchFor("home", "?view=missions&mission=mis_1", null, { ...NOTHING_OPEN, mission: "mis_1" }), "?view=home");
  assert.deepEqual(workFromSearch("?view=creations&creation=cre_2&version=crv_3"), { mission: null, creation: "cre_2", version: "crv_3", agent: null, app: null, source: null, agenda: false });
  assert.equal(workFromSearch("?view=missions&agenda=1").agenda, true, "the agenda of Missions is in the address");
  assert.deepEqual(workFromSearch("?mission=../../etc&version=crv_1"), NOTHING_OPEN, "anything that is not an id is ignored; no version without its création");
});

test("resolver paths: each opens its screen, the same paths the server answers with the app", () => {
  assert.deepEqual(parseWorkPath("/missions/mis_1"), { kind: "mission", missionId: "mis_1" });
  assert.deepEqual(parseWorkPath("/creations/cre_1/versions/crv_2/"), { kind: "creation", creationId: "cre_1", versionId: "crv_2" });
  assert.deepEqual(parseWorkPath("/decisions/apr_1"), { kind: "decision", approvalId: "apr_1" });
  assert.deepEqual(parseWorkPath("/conversations/b1/3/42"), { kind: "conversation", botId: "b1", generation: 3, seq: 42 });
  for (const p of ["/", "/missions", "/missions/a/b", "/creations/c/versions", "/decisions/a%2Fb", "/conversations/b/1"]) assert.equal(isWorkPath(p), false, p);
  assert.equal(workPathOf({ kind: "creation", creationId: "c", versionId: null }), "/creations/c");
  const route = read("../src/lib/workRoute.ts");
  assert.match(route, /openHistory\(/, "a message of an earlier conversation opens in the history viewer");
  assert.match(route, /resolveRef\(/, "a decision is resolved by the server, after a reload too");
  assert.match(read("../src/lib/useRoute.ts"), /openWorkPath\(INITIAL_WORK_PATH\)/);
  assert.match(read("../src/components/NotFound.tsx"), /isWorkPath\(path\)/, "not a « page introuvable »");
  assert.match(read("../../server/src/index.ts"), /isWorkPath\(c\.req\.path\)/);
});

test("Accueil: missions in progress and recent results from the real objects; decisions keep their exact message", () => {
  const w = homeWork([mission("done", "done"), mission("run", "running"), mission("dec", "decision")], [creation("old", { updatedAt: 1 }), creation("new", { updatedAt: 9 })]);
  assert.deepEqual(w.missions.map((m) => m.id), ["dec", "run"], "open missions only, the decision first");
  assert.deepEqual(w.results.map((c) => c.id), ["new", "old"]);
  assert.deepEqual(homeWork(null, null), { missions: null, results: null }, "not read yet: lot A's lines stay");
  const many = Array.from({ length: 9 }, (_, i) => mission("m" + i, i === 0 ? "done" : "running"));
  assert.equal(openMissionCount(many), 8, "« Missions actives » counts every open mission, not only the ones listed");
  assert.equal(openMissionCount(null), null);
  const home = read("../src/components/HomeView.tsx");
  assert.match(home, /useMissionList\(\{ open: true \}\)/);
  assert.match(home, /useCreationList\(/);
  assert.match(home, /<DecisionRow /, "decisions still open their exact message (HomeXField.tsx, TodayView openLink)");
});

test("« Créer une mission depuis ce message »: in the message's actions, the exact message as origin", () => {
  const more = read("../src/components/MessageMore.tsx");
  assert.match(more, /<MissionFromMessageAction row=\{row\} \/>/);
  const from = read("../src/components/MissionFromMessage.tsx");
  assert.match(from, /origin: \{ botId: row\.botId, seq: row\.seq, generation: row\.generation \}/);
  assert.match(from, /createMission\(/);
  assert.match(from, /mode !== "main"/, "only in the main conversation, not in a thread copy or an archive");
});

test("conversation: the mission chip, and on a phone Discussion / Travail / Résultat with no bottom bar", () => {
  const chat = read("../src/components/ChatView.tsx");
  assert.match(chat, /<MissionChip missions=\{missions\} \/>/);
  assert.match(chat, /<SurfaceTabs /);
  assert.match(chat, /chat-discussion/, "the discussion stays mounted under the other surfaces");
  const conv = read("../src/components/ConversationMission.tsx");
  assert.deepEqual(conv.match(/SURFACES: Surface\[\] = \[([^\]]+)\]/)[1].replace(/\s/g, ""), '"discussion","work","result"');
  assert.match(conv, /role="tablist"/);
  assert.match(conv, /aria-selected=/);
  assert.match(conv, /conversation: `\$\{bot\?\.id \?\? ""\}:\$\{generation\}`/);
  assert.match(read("../src/components/DestinationNav.tsx"), /if \(view === "chat"\) return null;/, "no bottom bar inside a conversation");
  const css = read("../src/components/Work.css");
  assert.match(css, /\.shell\.is-conversation \.sidebar \.dest-nav \{ display: flex; \}/, "the drawer then holds the destinations");
  assert.doesNotMatch(css, /(margin|padding)-(left|right)|[^-]left:|[^-]right:|text-align: (left|right)/, "logical properties only (right to left)");
});

test("phone: the bottom bar's short label for Conversations exists in every language and is short", () => {
  for (const lang of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const m = read(`../src/i18n/${lang}.ts`).match(/"dest\.phone\.conversations": "([^"]+)"/);
    assert.ok(m, lang);
    assert.ok([...m[1]].length <= 11, `${lang}: « ${m[1]} » fits 390 px`);
  }
  assert.match(read("../src/components/DestinationNav.tsx"), /dest\.phone\.conversations/);
});
