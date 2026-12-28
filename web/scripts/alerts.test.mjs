// Alertes épurées (server/src/clientshared/alerts.ts, 28/12/2026) : une alerte =
// une ligne discrète, jamais répétée ; mise à jour si le montant change ;
// réapparition seulement après résolution ; appel commencé/terminé regroupé.
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alertKey, alertResolved, hiddenAlertSeqs, normalizeAlertText } from "../../server/src/clientshared/alerts.ts";

const notice = (seq, text, extra = {}) => ({ seq, body: { kind: "notice", tone: "warn", text, ...extra } });
const msg = (seq, text = "bonjour") => ({ seq, body: { kind: "message", role: "user", text } });
const credit = (seq, left, extra = {}) =>
  notice(seq, `Ton crédit OpenRouter baisse : il reste ${left} $ (alerte sous 1 $). Recharge sur https://openrouter.ai/settings/credits pour que tes bots ne s'arrêtent pas.`,
    { alert: "openrouter-credit", action: { kind: "settings", section: "models" }, ...extra });

test("identité : montants et adresses ne changent pas l'alerte", () => {
  assert.equal(normalizeAlertText("Il reste -0.40 $ sur https://x.fr/a"), normalizeAlertText("Il reste -0.55 $ sur https://y.fr/b"));
  const legacy = (left) => ({ kind: "notice", tone: "warn", text: `Ton crédit OpenRouter baisse : il reste ${left} $ (alerte sous 1 $).`, action: { kind: "settings", section: "models" } });
  assert.equal(alertKey(legacy("-0.40")), alertKey(legacy("-0.55")), "ancien bandeau sans identité nommée : même alerte");
  assert.notEqual(alertKey(legacy("-0.40")), alertKey({ kind: "notice", tone: "error", text: "Autre problème grave." }));
});

test("déduplication : le bandeau crédit répété deux fois n'en fait qu'un, le plus récent", () => {
  const rows = [credit(1, "-0.40"), msg(2), credit(3, "-0.40")];
  assert.deepEqual([...hiddenAlertSeqs(rows)], [1]);
  const updated = [credit(1, "-0.40"), msg(2), credit(3, "-0.55")];
  assert.deepEqual([...hiddenAlertSeqs(updated)], [1], "montant changé : seule la mise à jour reste");
});

test("résolue puis revenue : la ligne résolue reste et l'alerte réapparaît après elle", () => {
  const resolved = notice(3, "Ton crédit OpenRouter est repassé au-dessus du niveau d'alerte : il reste 5.00 $.",
    { tone: "info", alert: "openrouter-credit", resolved: true });
  assert.equal(alertResolved(resolved.body), true);
  assert.deepEqual([...hiddenAlertSeqs([credit(1, "-0.40"), resolved])], [1], "active puis résolue : une ligne, la résolue");
  assert.deepEqual([...hiddenAlertSeqs([credit(1, "-0.40"), resolved, credit(5, "-0.20")])], [1],
    "résolue puis revenue : résolue + nouvelle occurrence visibles");
});

test("appel vocal commencé/terminé : une seule ligne, la terminée", () => {
  const started = { seq: 1, body: { kind: "event", event: "call", text: "Appel vocal avec Bot commencé", call: { id: "c1", phase: "started" } } };
  const ended = { seq: 4, body: { kind: "event", event: "call", text: "Appel vocal terminé · 0:34", call: { id: "c1", phase: "ended", durationMs: 34000 } } };
  const other = { seq: 6, body: { kind: "event", event: "call", text: "Appel vocal avec Bot commencé", call: { id: "c2", phase: "started" } } };
  assert.deepEqual([...hiddenAlertSeqs([started, msg(2), ended, other])], [1]);
  assert.deepEqual([...hiddenAlertSeqs([started])], [], "appel en cours : la ligne commencé reste");
});

test("« Connexion à vérifier » (watch) : en attente remplacée par son issue, pas répétée", () => {
  const watch = (seq, status) => notice(seq, "Pas de réponse depuis 2 minutes.", { action: { kind: "watch", watch: "silent", status, engine: "claude" } });
  assert.deepEqual([...hiddenAlertSeqs([watch(1, "pending"), watch(2, "settled")])], [1]);
  assert.deepEqual([...hiddenAlertSeqs([watch(1, "settled"), watch(5, "pending")])], [], "nouveau tour, nouvelle alerte");
  assert.deepEqual([...hiddenAlertSeqs([watch(1, "pending"), msg(2), watch(3, "pending")])], [1], "même alerte en attente : une fois");
});

test("rien de critique ni de ponctuel n'est masqué", () => {
  const err1 = notice(1, "Quelque chose a échoué : disque plein.", { tone: "error" });
  const err2 = notice(2, "Quelque chose a échoué : réseau coupé.", { tone: "error" });
  assert.deepEqual([...hiddenAlertSeqs([err1, err2])], [], "deux erreurs différentes : les deux visibles");
  const undo = (seq, id) => notice(seq, "Annuler ?", { tone: "info", action: { kind: "undo", undoId: id, status: "pending", expiresAt: 1 } });
  assert.deepEqual([...hiddenAlertSeqs([undo(1, "a"), undo(2, "b")])], [], "chaque Annuler est un geste distinct");
  assert.equal(alertKey({ kind: "message", role: "assistant", text: "x" }), null);
  assert.equal(alertKey({ kind: "event", event: "relay", text: "Commande sur ton ordinateur" }), null, "relais : chaque ligne compte");
});

test("marqueurs d'historique info : dédupliqués collés, gardés séparés par un message", () => {
  const stopped = (seq) => notice(seq, "Arrêté.", { tone: "info" });
  assert.deepEqual([...hiddenAlertSeqs([stopped(1), stopped(2)])], [1]);
  assert.deepEqual([...hiddenAlertSeqs([stopped(1), msg(2), stopped(3)])], []);
});

test("câblage : ligne discrète + déduplication web et mobile, serveur qui met à jour sur place", () => {
  const rows = readFileSync(new URL("../src/components/AlertRows.tsx", import.meta.url), "utf8");
  assert.match(rows, /notice is-line/, "alerte en une ligne discrète, pas un bandeau");
  assert.match(rows, /notice\.details/, "détail à la demande (dépliant)");
  assert.match(rows, /body\.tone === "error"/, "erreur critique dépliée par défaut");
  assert.match(rows, /event is-call is-line/, "appel en une ligne discrète");
  const transcript = readFileSync(new URL("../src/components/Transcript.tsx", import.meta.url), "utf8");
  assert.match(transcript, /hiddenAlertSeqs\(flat\)/, "déduplication dans le fil web");
  const css = readFileSync(new URL("../src/components/SimpleMode.css", import.meta.url), "utf8");
  assert.match(css, /\.notice\.is-line \{/, "styles de la ligne discrète");
  assert.match(css, /\.notice\.is-line > \.btn/, "action compacte en petit lien");
  const creditServer = readFileSync(new URL("../../server/src/providercredit.ts", import.meta.url), "utf8");
  assert.match(creditServer, /alert: CREDIT_ALERT/, "alerte crédit nommée côté serveur");
  assert.match(creditServer, /rows\.rewrite\(main, existing\.generation, existing\.seq/, "mise à jour sur place, pas un 2e bandeau");
  assert.match(creditServer, /resolved: true/, "résolution écrite sur la même ligne");
  const mobileItems = readFileSync(new URL("../../mobile/src/state/items.ts", import.meta.url), "utf8");
  assert.match(mobileItems, /hiddenAlertSeqs\(visibleRows\)/, "déduplication mobile aussi");
});
