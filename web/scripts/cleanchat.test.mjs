// Conversation épurée (src/lib/cleanchat.ts, 28/12/2026) : les règles du Mode Simple
// étendu au fil — résolu replié, en attente pleine carte, métadonnées à la demande.
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardFolds, cardFoldTitle, eventFolds, gaugeShown, noticeFolds, simpleByDefault, sourcesFold } from "../src/lib/cleanchat.ts";

test("épuré par défaut : seul un « off » explicite enregistré rend l'affichage complet", () => {
  assert.equal(simpleByDefault(null), true, "aucune préférence : épuré");
  assert.equal(simpleByDefault("1"), true);
  assert.equal(simpleByDefault("0"), false, "choix explicite : mode complet");
});

test("cartes : en attente pleine carte, résolue repliée en une ligne", () => {
  for (const status of ["pending", "proposed", "active", "paused", "held", "available"]) {
    assert.equal(cardFolds({ type: "approval", status }), false, `approval ${status}`);
  }
  for (const status of ["allowed", "always", "denied", "expired", "answered", "dismissed", "saved", "continued", "cleaned"]) {
    assert.equal(cardFolds({ type: "approval", status }), true, `approval ${status}`);
  }
  assert.equal(cardFolds({ type: "question", status: "pending" }), false);
  assert.equal(cardFolds({ type: "question", status: "answered" }), true);
  assert.equal(cardFolds({ type: "spend", status: "pending" }), false);
  assert.equal(cardFolds({ type: "cap", status: "waiting" }), true, "cap : attendre choisi, replié");
  assert.equal(cardFolds({ type: "pastedsecret", status: "pending" }), false, "sécurité : jamais repliée en attente");
});

test("cartes : contenu demandé gardé, fichiers repliés, cas particuliers", () => {
  assert.equal(cardFolds({ type: "files", status: "available" }), true, "fichiers : une ligne, liste et Annuler dedans");
  assert.equal(cardFolds({ type: "view", status: "shown" }), false, "le résultat reste en pleine taille");
  assert.equal(cardFolds({ type: "view", status: "answered" }), true);
  assert.equal(cardFolds({ type: "code" }), false);
  assert.equal(cardFolds({ type: "poll", status: "open" }), false, "sondage ouvert votable");
  assert.equal(cardFolds({ type: "poll", status: "closed" }), true);
  assert.equal(cardFolds({ type: "mail", status: "held" }), false, "mail retenu : action visible");
  assert.equal(cardFolds({ type: "mail", status: "delivered" }), true);
  assert.equal(cardFolds({ type: "task", state: "running" }), false);
  assert.equal(cardFolds({ type: "task", state: "waiting" }), false);
  assert.equal(cardFolds({ type: "task", state: "done" }), true);
  assert.equal(cardFolds({ type: "goal", status: "active" }), false);
  assert.equal(cardFolds({ type: "goal", status: "complete" }), true);
  assert.equal(cardFolds({ type: "boardplan" }), false, "sans statut résolu clair : on ne replie pas une décision");
});

test("titre de la ligne repliée : pris dans la carte, tronqué, jamais inventé", () => {
  assert.equal(cardFoldTitle({ title: "Envoyer le mail" }), "Envoyer le mail");
  assert.equal(cardFoldTitle({ question: "Quel format ?" }), "Quel format ?");
  assert.equal(cardFoldTitle({ objective: "Finir le devis" }), "Finir le devis");
  assert.equal(cardFoldTitle({}), "");
  assert.ok(cardFoldTitle({ title: "x".repeat(200) }).length <= 90);
});

test("notices : résolue ou info discrète, actionnable ou alerte en pilule", () => {
  assert.equal(noticeFolds("info", null), true);
  assert.equal(noticeFolds("warn", null), false);
  assert.equal(noticeFolds("error", null), false);
  assert.equal(noticeFolds("info", { kind: "continue", status: "pending" }), false, "Continuer reste cliquable");
  assert.equal(noticeFolds("info", { kind: "continue", status: "done" }), true, "« Continué » ne reste pas en pilule");
  assert.equal(noticeFolds("warn", { kind: "watch", status: "pending" }), false);
  assert.equal(noticeFolds("warn", { kind: "watch", status: "waiting" }), false, "les boutons watch restent");
  assert.equal(noticeFolds("warn", { kind: "watch", status: "settled" }), true);
  assert.equal(noticeFolds("info", { kind: "undo", status: "pending" }), false);
  assert.equal(noticeFolds("info", { kind: "undo", status: "expired" }), true);
  assert.equal(noticeFolds("info", { kind: "settings" }), false);
  assert.equal(noticeFolds("info", { kind: "plan" }), false, "bloquant : gardé");
});

test("événements système discrets, appel/self-update/relais gardés", () => {
  for (const e of ["routine", "task", "bot", "reset", "computer", "members", "cheer", "progress"]) {
    assert.equal(eventFolds(e), true, e);
  }
  for (const e of ["call", "selfupdate", "relay"]) assert.equal(eventFolds(e), false, e);
});

test("jauge et sources : discrètes en épuré, inchangées en mode complet", () => {
  assert.equal(gaugeShown(62, true), false);
  assert.equal(gaugeShown(79, true), false);
  assert.equal(gaugeShown(80, true), true, "à 80 % elle compte");
  assert.equal(gaugeShown(null, true), false);
  assert.equal(gaugeShown(62, false), true, "mode complet : comme avant");
  assert.equal(sourcesFold(8, true), true);
  assert.equal(sourcesFold(2, true), true);
  assert.equal(sourcesFold(1, true), false, "une seule source : la pill suffit");
  assert.equal(sourcesFold(8, false), false);
});

test("câblage : le CSS épuré est chargé toujours et gagne sur le tactile permanent", () => {
  const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
  assert.ok(main.indexOf("SimpleMode.css") > main.indexOf("adaptive.css"), "SimpleMode.css après adaptive.css dans main.tsx");
  const css = readFileSync(new URL("../src/components/SimpleMode.css", import.meta.url), "utf8");
  assert.match(css, /html\[data-simple="1"\] \.msg \.msg-actions \{ opacity: 0; \}/, "actions jamais permanentes au tactile");
  assert.match(css, /\.is-actions-open \.msg-actions/, "appui long révèle les actions");
  assert.match(css, /\.work-context:not\(\[data-attention\]\)/, "WorkContext seulement en cas de problème");
  assert.match(css, /\.composer-gauge:not\(\[data-level="high"\]\)/, "jauge seulement ≥ 80 %");
  const transcript = readFileSync(new URL("../src/components/Transcript.tsx", import.meta.url), "utf8");
  assert.match(transcript, /noticeFolds\(body\.tone, action\)/);
  assert.match(transcript, /eventFolds\(body\.event\)/);
  const cards = readFileSync(new URL("../src/components/Cards.tsx", import.meta.url), "utf8");
  assert.match(cards, /cardFolds\(card\)/);
});
