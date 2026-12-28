// Statut du bot épuré (server/src/clientshared/botstatus.ts, 28/12/2026) :
// silence, blocage et bascules d'un tour = une seule ligne discrète qui se met
// à jour sur place, historique des bascules en détail dépliant ; boutons
// seulement si le blocage dure ; badge « réfléchit » minimal.
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { botStatusOf, groupBotStatus } from "../../server/src/clientshared/botstatus.ts";
import { watchActionsShown, WATCH_ACTIONS_AFTER_MS } from "../src/lib/cleanchat.ts";

const notice = (seq, text, extra = {}) => ({ seq, body: { kind: "notice", tone: "info", text, ...extra } });
const user = (seq, text = "récupère les données de mon pc") => ({ seq, body: { kind: "message", role: "user", text } });
const reply = (seq, text = "Voici.") => ({ seq, body: { kind: "message", role: "assistant", text } });
const silent = (seq, status, text = "jiren ne répond pas encore.") =>
  notice(seq, text, { action: { kind: "watch", watch: "silent", status, next: "NVIDIA Build" } });
const stalled = (seq, status, text = "jiren semblait bloqué depuis 5 min.") =>
  notice(seq, text, { tone: status === "pending" ? "warn" : "info", action: { kind: "watch", watch: "stalled", status, minutes: 5 } });
const switched = (seq) => notice(seq, "jiren continue sur NVIDIA Build : Qwen ne répond pas pour l'instant. Retour automatique dès que possible.", { botStatus: "switch" });

test("capture de Bernard : 4 pastilles du même tour = 1 ligne, historique dépliant", () => {
  // Silence, bascule secours, blocage, puis réponse : une seule ligne visible.
  const rows = [user(1), silent(2, "over", "jiren ne répondait pas."), switched(3), stalled(4, "settled"), reply(5)];
  const g = groupBotStatus(rows);
  assert.deepEqual([...g.groups.keys()], [4], "une seule ligne de statut visible pour le tour");
  assert.deepEqual([...g.hidden].sort(), [2, 3], "les autres pastilles ne s'empilent plus");
  assert.deepEqual(g.groups.get(4).history.map((h) => h.seq), [2, 3], "historique des bascules dans le détail");
  assert.equal(g.liveSeq, null);
});

test("ligne ouverte : l'actionnable reste visible, jamais caché par une bascule", () => {
  const rows = [user(1), silent(2, "pending"), switched(3)];
  const g = groupBotStatus(rows);
  assert.deepEqual([...g.groups.keys()], [2], "la notice qui attend un choix est la ligne visible");
  assert.equal(g.liveSeq, 2, "l'indicateur d'activité ne doublonne pas la ligne ouverte");
  assert.deepEqual(g.groups.get(2).history.map((h) => h.seq), [3]);
  const blocked = groupBotStatus([user(1), silent(2, "over"), stalled(3, "pending")]);
  assert.deepEqual([...blocked.groups.keys()], [3]);
  assert.equal(blocked.liveSeq, 3);
});

test("silence résolu par la réponse : aucune ligne ne reste", () => {
  const g = groupBotStatus([user(1), silent(2, "settled", "jiren a commencé à répondre."), reply(3)]);
  assert.deepEqual([...g.hidden], [2]);
  assert.equal(g.groups.size, 0, "« a commencé à répondre » + la réponse = doublon, rien ne reste");
  // Mais sans réponse (tour fini, nouvelle question), la trace reste : une ligne.
  const noReply = groupBotStatus([user(1), silent(2, "over", "jiren ne répondait pas."), user(3, "tu es là ?")]);
  assert.deepEqual([...noReply.groups.keys()], [2]);
  // Bascule secours puis réponse : la mention courte unique reste, avec son historique.
  const backup = groupBotStatus([user(1), silent(2, "over"), switched(3), reply(4)]);
  assert.deepEqual([...backup.groups.keys()], [3], "« passé sur le modèle de secours » : une mention, pas une par tentative");
});

test("un segment par tour : deux tours, deux lignes, pas un empilement", () => {
  const rows = [user(1), switched(2), reply(3), user(4), silent(5, "pending")];
  const g = groupBotStatus(rows);
  assert.deepEqual([...g.groups.keys()].sort(), [2, 5]);
  assert.equal(g.liveSeq, 5, "seul le segment en cours est « live »");
  // Une carte (décision) clôt aussi le segment : le statut d'avant reste sa ligne.
  const card = { seq: 3, body: { kind: "card", card: { type: "approval", status: "pending" } } };
  assert.deepEqual([...groupBotStatus([user(1), switched(2), card, silent(4, "pending")]).groups.keys()].sort(), [2, 4]);
});

test("anciennes lignes sans marqueur : reconnues par leurs formules, rien d'autre n'est touché", () => {
  assert.equal(botStatusOf(notice(1, "jiren continue sur NVIDIA Build : Qwen ne répond pas pour l'instant. Retour automatique dès que possible.").body)?.kind, "switch");
  assert.equal(botStatusOf(notice(1, "jiren reprend avec Qwen.").body)?.kind, "back");
  assert.equal(botStatusOf(notice(1, "Ton abonnement Claude est à sa limite jusqu'à 14:00 : je passe par GPT-5 mini.").body)?.kind, "limit");
  assert.equal(botStatusOf(notice(1, "jiren is carrying on with GPT-5: the Qwen limit has been reached. Automatic return as soon as possible.").body)?.kind, "switch");
  // Erreur, action ponctuelle, alerte crédit, info quelconque : jamais un statut.
  assert.equal(botStatusOf({ kind: "notice", tone: "error", text: "jiren reprend avec Qwen." }), null);
  assert.equal(botStatusOf(notice(1, "Arrêté.", { action: { kind: "continue", status: "pending" } }).body), null);
  assert.equal(botStatusOf(notice(1, "Ton crédit OpenRouter baisse : il reste -0.40 $.", { tone: "warn", alert: "openrouter-credit", action: { kind: "settings", section: "models" } }).body), null);
  assert.equal(botStatusOf(notice(1, "La sauvegarde est terminée.").body), null);
  assert.equal(botStatusOf({ kind: "message", role: "assistant", text: "jiren reprend avec Qwen." }), null);
});

test("boutons seulement si le blocage dure (épuré) ; mode complet inchangé", () => {
  assert.equal(watchActionsShown("silent", 0, true), false, "à 20 s de silence, pas encore de boutons");
  assert.equal(watchActionsShown("silent", WATCH_ACTIONS_AFTER_MS - 1, true), false);
  assert.equal(watchActionsShown("silent", WATCH_ACTIONS_AFTER_MS, true), true, "silence prolongé : Changer d'IA apparaît");
  assert.equal(watchActionsShown("stalled", 0, true), true, "blocage de 5 min : Arrêter et reprendre immédiat");
  assert.equal(watchActionsShown("silent", 0, false), true, "mode complet : comme avant");
});

test("câblage : ligne unique web + mobile, badge minimal, mémoire/jauge/NOUVEAU discrets, serveur qui nomme", () => {
  const rows = readFileSync(new URL("../src/components/AlertRows.tsx", import.meta.url), "utf8");
  assert.match(rows, /notice is-line is-status/, "ligne de statut discrète unique");
  assert.match(rows, /status\.backup/, "mention courte du modèle de secours");
  assert.match(rows, /status\.history/, "historique des bascules en détail dépliant");
  assert.match(rows, /watchActionsShown\(action\.watch/, "boutons seulement si le blocage dure");
  assert.match(rows, /!simple && action\.status === "pending"/, "« Attendre » retiré en épuré seulement");
  const transcript = readFileSync(new URL("../src/components/Transcript.tsx", import.meta.url), "utf8");
  assert.match(transcript, /groupBotStatus\(flat\)/, "regroupement dans le fil web");
  assert.match(transcript, /thinking is-minimal/, "badge « réfléchit » minimal en épuré");
  assert.match(transcript, /liveStatus === null/, "pas de doublon activité + ligne de statut ouverte");
  const css = readFileSync(new URL("../src/components/SimpleMode.css", import.meta.url), "utf8");
  assert.match(css, /\.notice\.is-line\.is-status/, "styles de la ligne de statut");
  assert.match(css, /composer-memory\[data-state="on"\]/, "« Mémoire active » masquée quand tout est normal");
  assert.match(css, /\.composer-gauge:not\(\[data-level="high"\]\)/, "jauge Contexte masquée sous 80 %");
  assert.match(css, /\.divider\.is-new span/, "séparateur NOUVEAU discret en épuré");
  const mobileItems = readFileSync(new URL("../../mobile/src/state/items.ts", import.meta.url), "utf8");
  assert.match(mobileItems, /groupBotStatus\(visibleRows\)/, "regroupement mobile aussi");
  const mobileChat = readFileSync(new URL("../../mobile/src/components/Chat.tsx", import.meta.url), "utf8");
  assert.match(mobileChat, /statusHistory/, "historique dépliant mobile");
  const primary = readFileSync(new URL("../../server/src/agent/primaryrest.ts", import.meta.url), "utf8");
  assert.match(primary, /botStatus: "switch"/, "bascule nommée à la source");
  assert.match(primary, /botStatus: "back"/, "retour nommé à la source");
  const sublimit = readFileSync(new URL("../../server/src/agent/sublimit.ts", import.meta.url), "utf8");
  assert.match(sublimit, /botStatus: "limit"/, "limite d'abonnement nommée à la source");
});
