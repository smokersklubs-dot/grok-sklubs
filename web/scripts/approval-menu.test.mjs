// P1 de l'audit UX/UI 29/12/2026 (validés par Bernard) : la carte d'autorisation garde une seule rangée
// d'actions (Refuser / Autoriser), ses portées durables vivent dans le menu « Autoriser ▾ », et en mode
// épuré la citation et les notes secondaires vivent dans un « Détails » fermé. Plus le P1 des chargements
// (barre de progression au démarrage, squelettes de vues, préchargement à vide) et les petites corrections
// de l'audit visuel réel (résumé des lignes Décisions, incidents identiques regroupés).
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { approvalScopes } from "../src/lib/approvalScopes.ts";
import { inboxSummary } from "../src/lib/inboxSummary.ts";
import { groupIncidents } from "../src/lib/incidentGroups.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

test("approvalScopes: a plain owner card offers « toujours », and the conversation grant when the server offers it", () => {
  assert.deepEqual(approvalScopes({}), ["always"]);
  assert.deepEqual(approvalScopes({ conversationOffered: true }), ["conversation", "always"]);
  assert.deepEqual(approvalScopes({ conversationOffered: true, computerControl: true }), ["conversation", "always", "allbots"]);
  assert.deepEqual(approvalScopes({ computerControl: true }), ["always", "allbots"]);
});

test("approvalScopes: never a lasting scope on a « once » card, never for a guest on a shared bot", () => {
  assert.deepEqual(approvalScopes({ once: true, conversationOffered: true, computerControl: true }), []);
  assert.deepEqual(approvalScopes({ guest: true, conversationOffered: true, computerControl: true }), []);
});

test("the approval card renders one action row: the scopes live in the « Autoriser ▾ » menu, not in extra rows", () => {
  const src = read("src/components/Cards.tsx");
  assert.ok(!src.includes("card-actions is-more"), "no second/third action row remains");
  assert.ok(src.includes('aria-haspopup="menu"') && src.includes('t("approval.moreWays")'), "the menu button is there");
  assert.ok(src.includes("approvalScopes("), "the scopes come from the shared rules, not from ad-hoc conditions");
  for (const scope of ["conversation", "always", "allbots"]) assert.ok(src.includes(`decide(scope)`), "the menu decides through the same decide()");
});

test("in simple mode the quote and the secondary notes fold into a closed « Détails »; the motif and the warning stay out", () => {
  const src = read("src/components/Cards.tsx");
  assert.ok(src.includes('t("approval.details")') && src.includes("aria-expanded={detailsOpen}"), "the fold exists and says its state");
  assert.ok(src.includes("card.quote && !simple"), "in simple mode the quote leaves the why block");
  assert.ok(src.includes("!simple && card.once") && src.includes("!simple && card.parked"), "the notes render in place only outside simple mode");
  assert.ok(src.includes('className="approval-irreversible"'), "the irreversible warning is untouched by the fold");
});

test("the new texts exist in French and English (the two complete languages)", async () => {
  const { fr } = await import("../src/i18n/fr.ts");
  const { en } = await import("../src/i18n/en.ts");
  for (const dict of [fr, en]) {
    assert.equal(typeof dict["approval.details"], "string");
    assert.equal(typeof dict["approval.moreWays"], "string");
  }
});

test("loading: the first screen draws a progress bar before any code, and the app keeps the same bar", () => {
  const index = read("index.html");
  assert.ok(index.includes('class="first-screen-bar"'), "index.html draws the bar");
  assert.ok(index.includes("@keyframes first-screen-slide"), "pure CSS, no script added");
  const boot = read("src/components/BootScreen.tsx");
  assert.ok(boot.includes('className="boot-progress"'), "BootScreen keeps a bar while the account loads");
});

test("loading: a lazy view falls back on a skeleton, and the main views warm up on idle", () => {
  const app = read("src/App.tsx");
  assert.ok(app.includes("const ViewFallback = <ViewSkeleton />"), "the shared fallback is the skeleton");
  assert.ok(!app.includes('className="boot" aria-busy="true"'), "no empty busy panel remains as a view fallback");
  assert.ok(app.includes("warmMainViews") && app.includes("requestIdleCallback"), "the warm-up is scheduled on idle");
  assert.ok(app.includes("saveData"), "never on a data-saver connection");
  const skel = read("src/components/ViewSkeleton.tsx");
  assert.ok(skel.includes('aria-busy="true"') && skel.includes('aria-hidden="true"'), "the skeleton announces loading and hides its bars");
});

test("inboxSummary: the card's own words, never the title repeated, never invented", () => {
  assert.equal(inboxSummary({ title: "Envoyer le devis", why: "Le client attend sa réponse" }), "Le client attend sa réponse");
  assert.equal(inboxSummary({ title: "Envoyer le devis", why: "Envoyer le devis" }), "", "the title is not repeated as a summary");
  assert.equal(inboxSummary({ detail: "première ligne\ndeuxième ligne" }), "première ligne");
  assert.equal(inboxSummary({ reason: "  espaces   en trop  " }), "espaces en trop");
  assert.equal(inboxSummary({}), "");
  const long = inboxSummary({ why: "x".repeat(300) });
  assert.ok(long.length <= 140 && long.endsWith("…"), "cut short, with an ellipsis");
});

test("groupIncidents: consecutive identical rows fold with their summed total; order and other rows stay", () => {
  const rows = [
    { id: "1", cls: "timeout", tool: "llm", status: "auto", count: 2 },
    { id: "2", cls: "timeout", tool: "llm", status: "auto", count: 3 },
    { id: "3", cls: "loop_detected", tool: "", status: "waiting", count: 1 },
    { id: "4", cls: "timeout", tool: "llm", status: "auto", count: 1 },
  ];
  const groups = groupIncidents(rows);
  assert.equal(groups.length, 3, "the fourth row is not folded into the first group: it is not consecutive");
  assert.deepEqual(groups.map((g) => [g.row.id, g.total]), [["1", 5], ["3", 1], ["4", 1]]);
  assert.deepEqual(groupIncidents([]), []);
});
