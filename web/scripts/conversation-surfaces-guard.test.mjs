// Rule 0 of AGENTS.md (« Actions dans la conversation ») : no card or notice the owner did not ask for. Every card type the
// conversation can show (Cards.tsx) and every server file that adds a notice to a conversation is listed here with its
// category and its reason. A new card type, a new source of notices, or one more notice in a file makes this test fail
// until someone classifies it. It does not prove a reason is true: it makes someone write it and read it.
// Plan and decisions: docs/intelligence/FIN03-CARTES-NON-DEMANDEES.md.
//
//   npm test -w web   (no browser, no server, no model)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { appendCalls, serverSources } from "./conversation-scan.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const server = join(web, "..", "server", "src");

// bloque : le travail est arrêté ou attend le propriétaire ; on répond, le bot continue.
// etat : dit ce qui arrive au travail en cours (arrêté, redémarré, modèle changé…), comme Grok ou Claude.
// demande : le propriétaire l'a demandé (un résultat, la confirmation de son action, une alerte qu'il a réglée).
// ancienne : n'est plus créée ; reste affichable dans les conversations passées.
// a-revoir : apparaît sans demande ; à retirer ou à justifier. Cette liste ne peut que diminuer.
const CATS = ["bloque", "etat", "demande", "ancienne", "a-revoir"];

const CARDS = {
  approval: { cat: "bloque", why: "autorisation avant une action : Oui / Non, puis le bot continue" },
  question: { cat: "bloque", why: "le bot a besoin d'une information" },
  elicit: { cat: "bloque", why: "un outil demande une information" },
  takeover: { cat: "bloque", why: "CAPTCHA, code ou connexion : seul le propriétaire peut le faire" },
  spend: { cat: "bloque", why: "seuil de dépense atteint" },
  cap: { cat: "bloque", why: "limite d'usage atteinte" },
  failure: { cat: "bloque", why: "une erreur, avec quoi faire" },
  uncertain: { cat: "bloque", why: "une action a peut-être eu lieu : on ne la rejoue pas sans le propriétaire" },
  secret: { cat: "bloque", why: "une clé à saisir pour la tâche demandée" },
  connect: { cat: "bloque", why: "un service à relier pour la tâche demandée" },
  pastedsecret: { cat: "bloque", why: "mot de passe collé dans un message : protection" },
  apiconnector: { cat: "bloque", why: "accès à un service dont la tâche demandée a besoin (consigne de l'outil)" },
  disk: { cat: "bloque", why: "seulement quand une action échoue faute de place" },
  recruit: { cat: "bloque", why: "limite du forfait atteinte" },
  pageloss: { cat: "etat", why: "la page que le bot vient de republier a perdu des parties : garder ou remettre, sur place" },
  task: { cat: "demande", why: "tâche de fond demandée" },
  batch: { cat: "demande", why: "lots demandés" },
  view: { cat: "demande", why: "graphique ou tableau demandé" },
  code: { cat: "demande", why: "code produit pour la demande" },
  files: { cat: "demande", why: "fichiers modifiés par la demande, avec Annuler" },
  poll: { cat: "demande", why: "sondage demandé" },
  stepguide: { cat: "demande", why: "guide pas à pas demandé" },
  boardplan: { cat: "demande", why: "plan transformé en tableau à la demande" },
  trajectory: { cat: "demande", why: "créations demandées" },
  meetingactions: { cat: "demande", why: "actions de la réunion demandée" },
  goal: { cat: "demande", why: "objectif fixé par le propriétaire" },
  nudge: { cat: "demande", why: "suggestions désactivées par défaut : seulement si le propriétaire les a activées" },
  mail: { cat: "demande", why: "courriel reçu sur l'adresse que le propriétaire a donnée au bot" },
  skill: { cat: "demande", why: "seulement « Apprendre maintenant » ou une demande ; plus de passe automatique" },
  claims: { cat: "ancienne", why: "plus créée depuis le 22/12/2026 (CLAIMS_CARD) ; les anciennes restent utilisables" },
  memory: { cat: "ancienne", why: "plus créée depuis le 22/12/2026 : la mémoire se met à jour sans question" },
};

/** Server files that add a notice to a conversation, with how many calls. */
const SOURCES = {
  "accountcomputers.ts": { n: 2, cat: "etat", why: "l'ordinateur partagé est pris : le bot dit qu'il attend son tour" },
  "agent/approval-wait.ts": { n: 1, cat: "bloque", why: "ton message attend la réponse à la demande au-dessus" },
  "agent/batches.ts": { n: 1, cat: "etat", why: "aucune tâche du lot n'a réussi" },
  "agent/bgtasks.ts": { n: 1, cat: "etat", why: "la tâche de fond demandée a échoué" },
  "agent/compactplus.ts": { n: 1, cat: "etat", why: "les anciens messages sont résumés pour continuer" },
  "agent/computerblock.ts": { n: 2, cat: "bloque", why: "l'ordinateur est occupé : bouton Continuer" },
  "agent/computerqueue.ts": { n: 1, cat: "etat", why: "attente de l'ordinateur" },
  "agent/crashguard.ts": { n: 1, cat: "etat", why: "une erreur a arrêté le travail" },
  "agent/creative-tools.ts": { n: 1, cat: "etat", why: "réponse transmise à l'outil de création demandé" },
  "agent/delegatedask.ts": { n: 1, cat: "etat", why: "une question d'un assistant a été tranchée pour toi : dit qui et quoi" },
  "agent/endcheck.ts": { n: 3, cat: "bloque", why: "le travail ne peut pas finir sans toi, ou est bloqué" },
  "agent/engine.ts": { n: 4, cat: "etat", why: "erreurs du moteur pendant le travail" },
  "agent/facttools.ts": { n: 1, cat: "a-revoir", why: "le bot propose de lui-même un fait à valider" },
  "agent/heldfirst.ts": { n: 2, cat: "bloque", why: "aucun modèle branché : ton message est gardé" },
  "agent/identity-propose.ts": { n: 1, cat: "a-revoir", why: "le bot propose de lui-même un changement d'identité, à valider dans Réglages" },
  "agent/lateanswer.ts": { n: 1, cat: "demande", why: "ta réponse arrive après la fin du travail : notée" },
  "agent/loop.ts": { n: 17, cat: "etat", why: "arrêté, réponse coupée, refus du modèle, réponse vide : ce qui arrive au travail en cours" },
  "agent/memory.ts": { n: 1, cat: "etat", why: "les anciens messages sont résumés" },
  "agent/memorybook.ts": { n: 1, cat: "demande", why: "notes mises de côté à ta demande" },
  "agent/memorykeep.ts": { n: 1, cat: "demande", why: "note retirée de la mémoire à ta demande" },
  "agent/memorylearnedline.ts": { n: 1, cat: "etat", why: "« Nouvelle note apprise », comme « Mémoire mise à jour » chez ChatGPT" },
  "agent/mission-turn-fence.ts": { n: 1, cat: "bloque", why: "la mission récurrente n'a pas de modèle autorisé" },
  "agent/navigation.ts": { n: 3, cat: "etat", why: "la navigation reprend après un redémarrage" },
  "agent/parallel-delegation-runtime.ts": { n: 1, cat: "etat", why: "boucle entre bots arrêtée" },
  "agent/planmode.ts": { n: 2, cat: "demande", why: "mode plan activé par toi : plan approuvé" },
  "agent/primaryrest.ts": { n: 2, cat: "etat", why: "le modèle a changé pendant le travail, et pourquoi" },
  "agent/promises.ts": { n: 1, cat: "etat", why: "le bot avait dit qu'il le ferait et ne l'a pas fait : il le dit" },
  "agent/receipt.ts": { n: 1, cat: "etat", why: "la réponse cite un fichier qui n'existe pas : il le dit" },
  "agent/restartguard.ts": { n: 1, cat: "bloque", why: "le serveur a redémarré : bouton Continuer" },
  "agent/reviewbreaker.ts": { n: 1, cat: "etat", why: "plusieurs refus de suite : le bot demandera à chaque fois" },
  "agent/roomholds.ts": { n: 3, cat: "etat", why: "dans un groupe : un bot est en attente" },
  "agent/roomrouting.ts": { n: 2, cat: "etat", why: "dans un groupe : quel bot s'en occupe" },
  "agent/sendnow.ts": { n: 1, cat: "demande", why: "ton message est lu tout de suite : l'étape en cours s'arrête" },
  "agent/session-rebuild.ts": { n: 1, cat: "etat", why: "la session de l'outil a été perdue et refaite" },
  "agent/sidequestion.ts": { n: 1, cat: "etat", why: "question à côté pendant le travail" },
  "agent/steering.ts": { n: 1, cat: "bloque", why: "redémarrage avant de lire ta note : bouton Reprendre" },
  "agent/stuck.ts": { n: 2, cat: "etat", why: "le bot tournait en rond : il s'arrête et le dit" },
  "agent/sublimit.ts": { n: 3, cat: "etat", why: "l'abonnement est à sa limite : modèle de secours utilisé" },
  "agent/team.ts": { n: 4, cat: "etat", why: "boucle entre bots arrêtée" },
  "agent/timeoutresume.ts": { n: 1, cat: "etat", why: "limite de temps d'un tour atteinte" },
  "agent/tools.ts": { n: 1, cat: "etat", why: "boucle entre bots arrêtée" },
  "agent/turn-request.ts": { n: 1, cat: "etat", why: "le rapport attendu manque" },
  "agent/turnbudget.ts": { n: 1, cat: "etat", why: "limite de temps d'un tour atteinte" },
  "agent/undoable.ts": { n: 1, cat: "demande", why: "« Annuler » après un changement fait par le bot" },
  "agent/waitlater.ts": { n: 1, cat: "etat", why: "le bot attend quelque chose et reviendra" },
  "agent/watch.ts": { n: 4, cat: "bloque", why: "pas de réponse ou bloqué : attendre, changer de modèle, arrêter" },
  "audiencecheck.ts": { n: 1, cat: "bloque", why: "partage retenu : quelque chose de privé a été trouvé" },
  "autobackup.ts": { n: 1, cat: "a-revoir", why: "la sauvegarde automatique échoue : administration, pas la conversation" },
  "automations.ts": { n: 2, cat: "demande", why: "résultat d'une automatisation créée par toi" },
  "boardplan.ts": { n: 2, cat: "a-revoir", why: "« personne n'a ce rôle : voici un bot proposé » sans demande" },
  "botthemes.ts": { n: 1, cat: "demande", why: "thème proposé, seulement quand tu le demandes" },
  "channelresend.ts": { n: 1, cat: "bloque", why: "le message n'a pas pu partir : Renvoyer" },
  "chantierplanner.ts": { n: 1, cat: "demande", why: "le plan du chantier demandé est prêt" },
  "computerdisk.ts": { n: 1, cat: "etat", why: "l'ordinateur a dépassé le stockage du forfait : éteint et refait, ce qui y était installé est perdu" },
  "computerhours.ts": { n: 1, cat: "bloque", why: "plafond d'heures d'ordinateur atteint" },
  "continuity.ts": { n: 1, cat: "a-revoir", why: "« Étape suivante » proposée par le bot" },
  "diskwatch.ts": { n: 1, cat: "a-revoir", why: "disque du serveur presque plein : administration" },
  "engineauthwatch.ts": { n: 1, cat: "bloque", why: "la routine ne peut pas tourner : connexion terminée" },
  "flows.ts": { n: 3, cat: "etat", why: "le flux s'est arrêté à une étape" },
  "free-model-relay.ts": { n: 1, cat: "etat", why: "quota épuisé : le bot continue avec un autre modèle" },
  "grokimport.ts": { n: 1, cat: "demande", why: "import lancé par toi" },
  "health.ts": { n: 1, cat: "bloque", why: "en pause jusqu'à la réparation" },
  "hosted.ts": { n: 4, cat: "a-revoir", why: "changements d'abonnement : administration" },
  "meetingbot/live.ts": { n: 1, cat: "demande", why: "actions de la réunion demandée" },
  "modelswitches.ts": { n: 1, cat: "etat", why: "le modèle a changé, et pourquoi" },
  "native/mailproof.ts": { n: 1, cat: "etat", why: "preuve de ce qui est parti par courriel" },
  "netjournal.ts": { n: 1, cat: "a-revoir", why: "le bot a suivi un lien vers un nouveau site : utile pour la sécurité, à revoir" },
  "openrouter.ts": { n: 1, cat: "bloque", why: "crédit OpenRouter épuisé : le travail s'arrête" },
  "pagemoderation.ts": { n: 1, cat: "etat", why: "une page publiée par le bot a été bloquée ou débloquée par la modération" },
  "pastedsecrets.ts": { n: 1, cat: "bloque", why: "mot de passe collé dans le message : protection" },
  "providercredit.ts": { n: 1, cat: "demande", why: "alerte de crédit dont tu as fixé le seuil" },
  "researchreports.ts": { n: 1, cat: "etat", why: "la recherche demandée est en pause" },
  "routine-missions.ts": { n: 2, cat: "etat", why: "la mission demandée a atteint sa date limite" },
  "routinedelivery.ts": { n: 1, cat: "etat", why: "le résultat de la routine n'a pas pu être livré" },
  "routinemodelguard.ts": { n: 1, cat: "bloque", why: "les routines sont sautées : le modèle échoue" },
  "scheduler.ts": { n: 3, cat: "etat", why: "la routine a échoué, nouvel essai" },
  "sharedqueue.ts": { n: 1, cat: "etat", why: "file d'attente de l'ordinateur partagé" },
  "teamask.ts": { n: 3, cat: "bloque", why: "cette question reste la tienne" },
  "teamfile.ts": { n: 1, cat: "demande", why: "import d'équipe lancé par toi" },
  "teammdimport.ts": { n: 1, cat: "demande", why: "import d'équipe lancé par toi" },
  "teamwatch.ts": { n: 2, cat: "a-revoir", why: "« j'ai alerté les responsables » : à revoir" },
  "telephony/phoneline.ts": { n: 1, cat: "bloque", why: "au téléphone, le bot a retenu une partie de sa réponse et attend le propriétaire" },
  "telegramsend.ts": { n: 1, cat: "bloque", why: "le message Telegram n'a pas pu partir" },
  "turncontrolroutes.ts": { n: 2, cat: "demande", why: "message déplacé ou repris à ta demande" },
  "turnplusroutes.ts": { n: 2, cat: "demande", why: "mode plan activé par toi" },
  "usage.ts": { n: 2, cat: "a-revoir", why: "budget épuisé (bloque) et « X % de la fenêtre de l'abonnement atteint » (avertissement non demandé) : à séparer" },
  "usagecaps.ts": { n: 2, cat: "bloque", why: "plafond de dépense atteint" },
  "workboard.ts": { n: 1, cat: "a-revoir", why: "récapitulatif du tableau de travail envoyé sans demande" },
};

/** How many « a-revoir » entries there were on 22/12/2026: the count may only go down. */
const A_REVOIR_MAX = 11;

function cardTypes() {
  const src = readFileSync(join(web, "src/components/Cards.tsx"), "utf8");
  return [...new Set([...src.matchAll(/case "([a-z_-]+)"/g)].map((m) => m[1]))].sort();
}

function noticeSources() {
  const out = {};
  for (const { path, src } of serverSources(server)) {
    const n = appendCalls(src).filter((call) => /kind:\s*"notice"/.test(call)).length;
    if (n) out[relative(server, path).split("\\").join("/")] = n;
  }
  return out;
}

test("every card the conversation can show is classified, with its reason", () => {
  const found = cardTypes();
  for (const type of found) assert.ok(CARDS[type], `carte « ${type} » non classée : bloque, demande, ancienne ou a-revoir ? Une carte non demandée n'entre pas (AGENTS.md, règle 0).`);
  for (const type of Object.keys(CARDS)) assert.ok(found.includes(type), `carte « ${type} » n'existe plus : la retirer de la liste.`);
  for (const [type, { cat, why }] of Object.entries(CARDS)) assert.ok(CATS.includes(cat) && why.length > 10, `${type} : catégorie ou raison manquante`);
});

test("every server notice in the conversation comes from a classified source, no more often than listed", () => {
  const found = noticeSources();
  for (const [file, n] of Object.entries(found)) {
    assert.ok(SOURCES[file], `${file} ajoute ${n} notice(s) au fil sans être classé. Une notice non demandée n'entre pas (AGENTS.md, règle 0) ; sinon l'ajouter à SOURCES avec sa raison.`);
    assert.ok(n <= SOURCES[file].n, `${file} : ${n} notices pour ${SOURCES[file].n} listées. Chaque nouvelle notice se justifie (bloque, état, demandée).`);
    assert.equal(n, SOURCES[file].n, `${file} : une notice a été retirée (${n}) ; mettre la liste à jour.`);
  }
  for (const file of Object.keys(SOURCES)) assert.ok(found[file], `${file} n'ajoute plus de notice : le retirer de la liste.`);
  for (const [file, { cat, why }] of Object.entries(SOURCES)) assert.ok(CATS.includes(cat) && cat !== "ancienne" && why.length > 10, `${file} : catégorie ou raison manquante`);
});

test("the « a-revoir » list only goes down", () => {
  const open = [...Object.entries(CARDS), ...Object.entries(SOURCES)].filter(([, v]) => v.cat === "a-revoir").map(([k]) => k);
  assert.ok(open.length <= A_REVOIR_MAX, `${open.length} éléments à revoir pour ${A_REVOIR_MAX} au plus : ${open.join(", ")}`);
});

test("the cards removed on 22/12/2026 are not created again", () => {
  const all = serverSources(server).map(({ src }) => src).join("\n");
  assert.match(all, /export const CLAIMS_CARD = false;/, "« Allégations à vérifier » stays off");
  assert.match(all, /export const skillPassSwitch = \{ automatic: false \};/, "no automatic skill card");
  assert.doesNotMatch(all, /card: \{ type: "memory"/, "no « which is right? » card");
});
