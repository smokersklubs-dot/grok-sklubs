# Audit complet : andrewyng/openworker comparé à Sklubot

Date : 07/12/2026. Lecture seule. Rien n'a été modifié dans Sklubot (seul ce fichier est ajouté).
Dépôt lu : `andrewyng/openworker`, commit `83dc779` (03/12/2026), clone partiel dans un dossier temporaire hors du projet. Lus : README, `SECURITY.md`, `LICENSE`, `harness/README.md`, `docs/openshell.md`, `docs/macos-sandbox.md`, `docs/windows-sandbox.md`, `docs/desktop-models.md`, `docs/approval-guidance.md`, `docs/headless.md`, `docs/team-board-evidence.md`, `docs/harness/guides/sessions.md`, `subagents.md`, `compliance.md` ; dans le moteur Python (`coworker/`) : `permissions.py` (modes, planchers, règles), `reviewer.py` et le coupe-circuit de `engine.py`, `audit.py`, `provenance.py`, `inbox.py` (file d'attente durable), `conversations.py` (réparation d'un fil interrompu), `automation/scheduler.py` et `automation/models.py` (tâches planifiées et leurs permissions), `server/manager.py` (marches de l'échelle d'autonomie), le coworker « Security » (`personas/builtin/security/manifest.md`). Le SDK Rust/TypeScript (`harness/`) a été parcouru par ses guides, pas ligne à ligne. Rien n'a été exécuté ni installé.

## Comptes

| Statut | Nombre |
|---|---|
| FAIT | 25 |
| PARTIEL | 12 |
| MANQUANT | 5 |
| DIFFÉRENT | 9 |
| NON REPRIS | 4 |
| **Total** | **55** |

Lecture rapide : OpenWorker est une **appli de bureau** (moteur Python sur l'ordinateur de l'utilisateur) plus un **SDK pour développeurs** (moteur Rust). Sa force est la **gouvernance** : planchers « humain seulement », échelle d'autonomie, relecteur en mode auto qui échoue fermé, journal avec la provenance de chaque accord, bac à sable qui ne contient aucune clé, et **travail sans surveillance qui ne s'auto-approuve jamais**. Sklubot a déjà presque tout cela, souvent en plus strict (un « non » du relecteur est une carte, « Toujours » couvre la commande exacte, actions incertaines jamais rejouées). Ce qui vaut d'être pris : (1) **quand personne ne suit le travail (routine, tâche de fond), ni le relecteur ni la confiance du bot ne laissent passer une action qui engage** : la carte attend ; (2) **un bot bloqué par sa liste de sites peut demander « ajoute ce site »**, et seul le propriétaire répond ; (3) **une valeur qui ressemble à une clé ou un jeton et qui sort** (adresse, appel d'API) passe toujours par le propriétaire ; (4) un **paragraphe « travail normal de ce bot »** donné au relecteur pour moins de cartes inutiles ; (5) le docteur **avertit quand le mur réseau des ordinateurs des bots n'est pas en place**.

---

## 1. Licence

**MIT License**, © 2024 Andrew Ng (`LICENSE`, lu au commit `83dc779`). Copie autorisée avec la mention MIT et l'avis de copyright. Le nom « OpenWorker », celui d'NVIDIA OpenShell et les logos restent des marques : jamais dans un nom ou dans l'interface de Sklubot.

Outils tiers cités par la source et **non vérifiés ici** : NVIDIA OpenShell (image de base d'environ 5 Go, installateur NVIDIA), semgrep et gitleaks (coworker « Security »), aisuite (bibliothèque du moteur). Leurs licences sont à lire avant toute reprise.

Fichiers d'OpenWorker qui valent d'être relus pour une reprise (MIT, avec la mention « Portions adapted from andrewyng/openworker, commit 83dc779, MIT License ») :

| Fichier | Ce qu'il apporte à Sklubot |
|---|---|
| `coworker/permissions.py` (constantes `_ARG_EXECUTORS`, `_INTERPRETERS`, `_INLINE_CODE_FLAGS`, `_DANGEROUS_FLAGS`, `_split_commands`) | Liste des programmes qui lancent un autre programme (xargs, env, sudo, docker, npx…) et des options qui transforment une recherche en suppression (`find -delete`, `-fprint`) : à comparer avec `relayguard.ts` (commandes sur l'ordinateur du propriétaire). |
| `coworker/reviewer.py` (texte `INSTRUCTIONS`) | Consignes du relecteur : « les coûts ne sont pas symétriques » (un mauvais « oui » peut effacer un travail, un mauvais « je ne sais pas » coûte un clic), « une demande claire est déjà l'accord ». À comparer avec la consigne courte de `authorize.ts`. |
| `docs/approval-guidance.md` | Règles du paragraphe « travail normal » donné au relecteur (taille, ce qu'il n'autorise jamais). |
| `docs/headless.md` (§ « Two switches ») | Tableau clair « approuver » contre « répondre », et les trois réglages de présence. |
| `coworker/audit.py` (`_SECRET_KEYS`, parcours sur 6 niveaux) | Retrait des secrets à tous les niveaux d'un argument (en-têtes, `auth`, `config` imbriqués) avant d'écrire une ligne de journal. |

---

## 2. Tableau complet

| # | Zone | Fonction | Statut | Preuve Sklubot | Ce qui manque | Taille |
|---|---|---|---|---|---|---|
| 1 | Gouvernance | **Planchers durs** : une liste d'actions est réservée à un humain, aucun mode ne la baisse | FAIT | Plancher déterministe `server/src/agent/grounding.ts:244` (`floorReason`), qui tient même pour un bot de confiance ou une règle « toujours » (`server/src/agent/authorize.ts:158-164`), actions irréversibles jamais « Toujours » (`server/src/agent/irreversible.ts`) ; `server/test/floor-autonomy.test.ts`, `irreversible-skills-localtools.test.ts` | Listes différentes : Sklubot garde payer, supprimer, écrire à un inconnu après contenu extérieur ; OpenWorker garde lancer un fichier téléchargé, écrire hors des dossiers, fichiers qui s'exécutent plus tard, autorité qui survit à la session, secret qui sort (lignes 17 à 20). | — |
| 2 | Gouvernance | Modes : discussion et plan (lecture seule), interactif (demander), auto-approbation (relecteur), personnalisé | FAIT | Niveaux par bot « careful / balanced / trusted / auto » (`authorize.ts:181-200`), mode Plan par conversation (`server/src/agent/planmode.ts`) ; `server/test/turn-cards.test.ts` | — | — |
| 3 | Gouvernance | Mode « dangereusement tout permis » qui lève aussi les planchers (machine jetable seulement) | NON REPRIS | — | Affaiblirait le plancher (A-FAIRE § 4, « accès complet sans accord »). | — |
| 4 | Gouvernance | **Échelle d'autonomie gagnée** : un accord unique devient une règle, puis une liste permise ; chaque marche visible et révocable | FAIT | « Réessayer » à usage unique lié à l'action exacte (`server/src/agent/executions.ts`), « pour cette conversation » (`server/src/agent/conversationgrants.ts:93`), « Toujours » limité à la commande ou au fichier exact (`server/src/agent/scopedkeys.ts:32`), règles écrites proposées puis validées (`rule_propose`) ; `server/test/conversation-grant.test.ts`, `security-lot1.test.ts`, `rule-words.test.ts` | — | — |
| 5 | Gouvernance | Accord « pour cette demande » (le reste du tour), réservé aux connecteurs, oublié à la fin du tour | DIFFÉRENT | « Pour cette conversation » (`conversationgrants.ts`), jamais pour un plancher, une carte stricte ou irréversible | Plus long chez Sklubot, mais borné ; rien à changer. | — |
| 6 | Gouvernance | Tâche planifiée : permissions **liées à une cible exacte** (« peut poster dans #canal X ») proposées à la création, sur une carte de consentement, révocables | PARTIEL | Destination du résultat choisie par le propriétaire (`server/src/routinedelivery.ts`), mode « lire et préparer seulement » (`routinedelivery.ts:158`) ; `server/test/channels-routines-batch.test.ts` | Pas de permission « envoyer à X » demandée à la création et rangée avec la routine. | S |
| 7 | Relecteur | En mode auto, **un second modèle juge UNE action** contre la demande ; il ne peut que changer « demander » en « permis », jamais « refusé » en « permis » | FAIT | `authorize.ts:189-195` et `review()` (`authorize.ts:244-275`) ; `server/test/wave5.test.ts`, `rule-words.test.ts` | — | — |
| 8 | Relecteur | Le relecteur **ne lit jamais le contenu non fiable** (pages, e-mails, fichiers) : seulement les mots du propriétaire, ses règles et l'action | FAIT | `authorize.ts:240-263` (« only whether outside content was read — never that content ») | — | — |
| 9 | Relecteur | **Échoue fermé** : JSON cassé, délai, erreur du fournisseur → un humain décide | FAIT | Délai 30 s, toute réponse inutilisable → carte (`authorize.ts:266-274`) | — | — |
| 10 | Relecteur | **Coupe-circuit** : 5 refus du relecteur de suite → relecteur en pause pour le tour, avis gardé (jamais muet) | DIFFÉRENT | Chez Sklubot un « non » du relecteur est déjà une carte qui dit pourquoi (`authorize.ts:194`) | Aucun refus muet, donc rien à couper. Sklubot plus prudent. | — |
| 11 | Relecteur | Refus : raison complète à l'humain, refus court à l'agent (pour qu'il ne contourne pas) ; bouton « Autoriser quand même » | DIFFÉRENT | La carte montre la raison du relecteur, le propriétaire décide (`authorize.ts:194`) | — | — |
| 12 | Relecteur | **Paragraphe « travail normal »** par coworker ou par membre d'équipe (2 400 caractères au plus), texte exact validé par l'humain, donné au relecteur ; il n'accorde aucun outil | MANQUANT | Le relecteur reçoit les règles du propriétaire (`authorize.ts:254`), pas une description du métier du bot | Moins de cartes inutiles pour un bot de routine bien décrit. | S |
| 13 | Relecteur | Contexte trop long (plus de 64 000 caractères) → « je ne sais pas », jamais tronqué en silence ; un changement de réglages annule les verdicts en attente | PARTIEL | Messages du propriétaire coupés à 400 caractères chacun (`authorize.ts:259`) | Pas de règle « trop long → carte » ni d'annulation vérifiée. | S |
| 14 | Sans surveillance | **Le travail que personne ne suit ne s'auto-approuve jamais** : le relecteur n'est consulté que si quelqu'un suit la session ; sinon la demande attend dans une boîte | DIFFÉRENT | Sklubot sait ce qui n'est pas suivi (`server/src/agent/attended.ts:9`), mais `authorize.ts` ne s'en sert pas : en routine, le relecteur (bot « auto ») ou la confiance (bot « trusted ») peuvent laisser passer ; seuls le plancher et « lire et préparer seulement » tiennent | Voir § 3, écart 1. | S |
| 15 | Sans surveillance | Trois réglages de présence : suivi / boîte / réponse automatique « l'option la moins destructive », chaque réponse automatique notée | PARTIEL | Cartes qui attendent sans limite (`server/src/agent/approval-wait.ts:35`), réponses tardives (`server/src/agent/lateanswer.ts`), « Continuer seul jusqu'au bout » (`server/src/agent/autocontinue.ts`) | Pas de réponse automatique générale aux questions d'une routine. | S |
| 16 | Sans surveillance | **File d'attente durable** : chaque carte survit à une coupure ou un redémarrage, répondue une seule fois depuis n'importe quel écran (le premier qui répond gagne) | FAIT | `approval-wait.ts` (table `parked_approvals`), boutons Telegram et Slack (`server/src/slack.ts`) ; `server/test/channels-slack.test.ts`, `channels-telegram.test.ts` | — | — |
| 17 | Planchers | **Autorité qui survit à la session** (créer, modifier, supprimer une tâche planifiée ; enregistrer une compétence) : toujours un humain, jamais le relecteur | DIFFÉRENT | `routine_create` sans carte sauf après contenu extérieur (`server/src/agent/loop.ts:1278`, `CARRIES_FURTHER`) ; changements réversibles appliqués avec « Annuler » (L98, `server/src/agent/undoable.ts`, décision du propriétaire) ; `server/test/app.test.ts:184` | Choix voulu ; seul le cas « travail non suivi qui crée une routine » est à revoir (§ 3, écart 3). | S |
| 18 | Planchers | **Secret qui sort** : un fichier ou une valeur qui ressemble à un secret et qui quitte la machine → humain, par-dessus le relecteur et les listes | PARTIEL | Secrets masqués avant chaque appel au modèle (`server/src/secretmask.ts`, `server/src/llm/index.ts:116`), valeurs du coffre jamais rendues, clé ajoutée hors de l'ordinateur du bot (`server/src/egress.ts`) ; `server/test/relay.test.ts` | Une clé collée (hors coffre) rendue en clair à l'outil peut partir dans `web_fetch`, `api_send` ou une adresse sans carte dédiée. | S |
| 19 | Planchers | **Fichiers qui s'exécutent plus tard** (crochets git, fichiers de CI) : modifiables, mais jamais sans un humain | PARTIEL | Relais : fichiers de démarrage refusés ou montrés (`server/src/relayguard.ts:279`) ; `server/test/relay-guard.test.ts` | Rien pour `.github/workflows` ni `.git/hooks` dans les écritures GitHub. | S |
| 20 | Planchers | **Lancer un fichier que l'agent vient d'écrire ou de télécharger** → humain, avec une ligne de fait sur la carte (« écrit par l'agent ») | PARTIEL | `my_command` montre le script (40 lignes + empreinte) et le Relais refuse s'il a changé (`relayguard.ts:14-16`) | Pas de mention « fichier téléchargé par le bot il y a 2 min ». | S |
| 21 | Planchers | **Auto-protection** : l'agent ne peut pas modifier les réglages du produit, même avec un clic de l'utilisateur dans le fil | FAIT (par l'architecture) | Réglages côté serveur, hors de l'ordinateur du bot ; les règles sont seulement proposées (`authorize.ts:120-130`) ; `server/test/rule-words.test.ts` | — | — |
| 22 | Commandes | Commandes chaînées vérifiées une par une ; « toujours » jamais accordé à xargs, env, sudo, docker, npx, aux interpréteurs avec code en ligne, à `find -exec` | DIFFÉRENT | « Toujours » couvre la commande exacte seulement (`scopedkeys.ts:32`) ; Relais : interpréteurs et scripts téléchargés (`relayguard.ts:190,277`) ; `server/test/relay-guard.test.ts` | Sklubot plus strict. La liste MIT peut compléter `relayguard.ts` (§ 1). | — |
| 23 | Fichiers | Écritures limitées aux dossiers de la session ; écriture au chemin introuvable → humain | DIFFÉRENT | L'ordinateur du bot est sa machine ; chez le propriétaire, liste d'applis et dossiers « à ne pas toucher » (`relayguard.ts:10`) | — | — |
| 24 | Réseau | Outil « **demander l'accès à un site** » : l'agent demande (5 sites au plus, noms exacts), seul un humain l'ajoute au mur | MANQUANT | La liste de sites d'un bot (`server/src/netpolicy.ts:29`) refuse sans proposer de carte ; `server/test/l169-egress.test.ts` | Impasse quand le propriétaire a choisi « liste ». | S |
| 25 | Journal | **Journal d'audit** : chaque appel avec sa provenance (auto, propriétaire, relecteur, refus) et la raison | FAIT | `server/src/journal.ts` (décision, citation, raison, coût), lignes non modifiables (`server/src/migrations/001-baseline.ts:441-447`), export CSV (`server/src/routes.ts:2520`) ; `server/test/step-detail.test.ts`, `core-reliability.test.ts` | — | — |
| 26 | Journal | Secrets retirés **à tous les niveaux** (en-têtes, `auth` imbriqués), corps de résultats jamais gardés | PARTIEL | Valeurs du coffre et secrets passagers retirés (`server/src/store.ts:882`, `redactSecrets`), libellés coupés à 200 caractères ; `server/test/wave5.test.ts` | Une clé collée hors coffre peut rester dans un libellé. | S |
| 27 | Journal | **Mode d'isolation** inscrit sur chaque appel d'outil et dans le journal | MANQUANT | — | Savoir après coup si l'ordinateur du bot avait son mur réseau. | S |
| 28 | Journal | Export conformité et SIEM (lecteurs, auditeurs, livraison « au moins une fois », rétention) | NON REPRIS | — | Pour grandes entreprises ; l'export CSV suffit à une PME. | — |
| 29 | Bac à sable | **Un conteneur Linux par agent** : seulement les dossiers de la session, **aucune clé**, réseau en liste blanche imposée par le conteneur | PARTIEL | Un conteneur par bot (`docker/desktop`), clés gardées hors du conteneur (`egress.ts`), sites par bot (`netpolicy.ts`) ; `server/test/isolation.test.ts`, `l169-egress.test.ts` | Le bot est administrateur de sa machine ; le vrai mur réseau dépend de `deploy/bots-firewall.sh` (`docs/SECURITE.md:49`). | M |
| 30 | Bac à sable | Session **refusée si le mur n'est pas en place** (jamais « ouvert en silence »), vérifiée de l'intérieur avant le départ | MANQUANT | Le docteur (`server/src/doctor.ts`) ne regarde pas le pare-feu des bots | Au minimum un avertissement du docteur. | S |
| 31 | Bac à sable | Bac à sable macOS (Seatbelt) et Windows (compte local caché, pare-feu) pour les commandes lancées **sur l'ordinateur de l'utilisateur** | MANQUANT | Le Relais applique des règles (`relayguard.ts`), sans compte séparé | Pour les commandes du Relais seulement. | L |
| 32 | Bac à sable | Variables « secrètes » jamais transmises ; identifiants partagés copiés pour la session puis retirés | FAIT | Relais à secrets (`egress.ts`), coffre ; `server/test/relay.test.ts`, `relay-l159.test.ts` | — | — |
| 33 | Sessions | Sessions durables, rattachées après un redémarrage | FAIT | Cartes et file sur disque (`approval-wait.ts`) ; `server/test/core-reliability.test.ts` | — | — |
| 34 | Sessions | **Reprise sans rejouer à l'aveugle** une action dont le résultat est inconnu | FAIT | Actions « incertaines » avec carte (`executions.ts:30`), tour coupé signalé, pas rejoué (`server/src/agent/restartguard.ts:26`) ; `server/test/turn-guards.test.ts`, `engine-failure.test.ts` | — | — |
| 35 | Sessions | Fil réparé après un arrêt brutal : résultat d'outil perdu remplacé par « perdu pendant l'interruption », sans casser la reprise | PARTIEL | Appels coupés fermés proprement (`loop.ts:1063`) | Le chemin après un arrêt brutal n'a pas été vérifié. | S |
| 36 | Sessions | Réponse coupée par la limite de sortie → relance bornée, puis « tronqué » | FAIT | `loop.ts:1062-1072` | — | — |
| 37 | Sessions | Résumé du contexte (compaction) | FAIT | `server/src/agent/compactplus.ts` ; `server/test/dsbot-compaction.test.ts` | — | — |
| 38 | Délégation | Sous-agents synchrones ou en arrière-plan, sous-ensemble d'outils, boîtes de messages durables, annulation | FAIT | Assistants et tâches de fond (`server/src/agent/bgtasks.ts`, `helper_start`) ; `server/test/app.test.ts`, `helper-relay-channels.test.ts` | — | — |
| 39 | Délégation | **Équipes** avec chef, tableau de tâches, critères d'acceptation, preuves | FAIT | Chantiers (`server/src/chantiers.ts`, `chantiertypes.ts:67-91`), salons ; `server/test/chantier.test.ts` | — | — |
| 40 | Délégation | Le chef répond aux demandes de ses membres, mais **sa recommandation n'est pas une permission** ; ce qui est réservé reste à l'humain | FAIT | `server/src/agent/delegatedask.ts:21` (`FLOOR`) ; `server/test/turn-guards.test.ts` | — | — |
| 41 | Coworkers | **Coworkers spécialisés** livrés avec outils, consignes et modèles conseillés | FAIT | Modèles d'équipe ; `server/test/team-templates.test.ts` | — | — |
| 42 | Coworkers | Coworker « Sécurité » (semgrep, gitleaks, tri, correctif en demande de fusion) | NON REPRIS | — | Public développeur (A-FAIRE § 4). | — |
| 43 | Coworkers | Règle « une vérification tourne ou est déclarée non faite, jamais sautée en silence » | PARTIEL | Contrôle de fin du travail non suivi (`server/src/agent/endcheck.ts`) | Pas de règle générale dans les consignes. | S |
| 44 | Planification | Tâches planifiées : **rattrapage une seule fois** après un arrêt, **pas d'empilement** si la précédente tourne encore | FAIT | `server/src/scheduler.ts:119` (« Still running… skipped »), `scheduler.ts:305` (rattrapages espacés), `server/src/routines.ts:199` (créneau pris une fois) ; `server/test/must-work-routines.test.ts` | — | — |
| 45 | Planification | Transcription de chaque exécution à relire | FAIT | Fil propre de chaque routine (`routinedelivery.ts`) ; `server/test/channels-routines-batch.test.ts` | — | — |
| 46 | Canaux | **Délégation depuis Slack** : mention, travail, réponse dans le fil | FAIT | `server/src/slack.ts` (app_mention, réponse dans le fil, accords en message privé seulement) ; `server/test/channels-slack.test.ts`, `channels-groups.test.ts` | — | — |
| 47 | Connecteurs | 25+ connecteurs, MCP, courtier OAuth | FAIT | `server/src/connectors.ts`, `server/src/agent/mcp.ts` ; `server/test/team-mcp.test.ts` | — | — |
| 48 | Connecteurs | Confiance durable par outil réservée aux outils MCP ; connecteurs liés à une cible | DIFFÉRENT | Règles par clé de permission (`scopedkeys.ts`), irréversible jamais « Toujours » | — | — |
| 49 | Modèles | Modèle au choix (20+ fournisseurs, modèles locaux par serveur compatible OpenAI), liste vérifiée pour les outils | FAIT | `server/src/llm/openai-compat.ts`, modes nommés (`server/src/agent/modelmodes.ts`) ; `server/test/model-groups.test.ts`, `lot2-model-health.test.ts` | — | — |
| 50 | Voix | Entrée vocale (transcription) | FAIT | `server/src/voice` ; `server/test/voice-bots.test.ts` | — | — |
| 51 | Exploitation | Lancement sans écran (`openworker run`), machines distantes | FAIT | `scripts/sklubot.mjs` (L170), Relais ; `server/test/wave6-open.test.ts` | — | — |
| 52 | Exploitation | Traces de chaque tour, jetons, export vers un outil de suivi | PARTIEL | Métriques Prometheus (`server/src/metrics.ts`), coût par étape (`server/src/stepdetail.ts`) | Pas d'export de traces ; utilité faible pour une PME. | M |
| 53 | Exploitation | **Politique de signalement des failles** (adresse dédiée, accusé sous 3 jours, crédit) | PARTIEL | Grille de tri d'un rapport (`docs/SECURITE.md:36-38`) | Pas de fichier public avec adresse et délai (utile avant l'ouverture publique). | S |
| 54 | Produit | Appli de bureau locale, clés dans le coffre de l'ordinateur, mises à jour automatiques | DIFFÉRENT | Serveur central + appli mobile + Relais ; coffre chiffré ; `deploy/auto-update.sh` | — | — |
| 55 | Produit | SDK TypeScript / Rust et compétence « builder » pour agents de code | NON REPRIS | — | Public développeur (A-FAIRE § 4). | — |

NON REPRIS supplémentaires : installation d'OpenShell par script (image de 5 Go, réglages Docker de l'hôte) ; noms et marques (OpenWorker, OpenShell, NVIDIA).

---

## 3. Écarts de comportement importants

1. **Travail que personne ne suit** — Source (`coworker/engine.py`, commentaire sur `self.reviewer` ; `README.md`, « Unattended runs never self-approve ») : le relecteur n'est consulté **que si quelqu'un suit la session** ; une tâche planifiée qui veut faire une action non permise **parque la demande** et attend. Sklubot : `authorize.ts` appelle le relecteur sans regarder `attendedTrigger` (`attended.ts:9`) ; un bot « trusted » passe aussi en routine. Le plancher (payer, supprimer, inconnu après contenu extérieur) tient, mais un envoi ordinaire peut partir à 3 h du matin sur le seul avis d'un modèle. **Correctif** : en travail non suivi, une action qui engage (`groundable`) ne peut être permise que par une règle du propriétaire ou par une permission liée à la routine (ligne 6) ; sinon la carte attend (notification). Réglage à choisir par le propriétaire (par défaut : prudent). S.
2. **Bot bloqué par sa liste de sites** — Source (`permissions.py`, `request_network_access`) : l'agent demande jusqu'à 5 sites exacts ; seul un humain répond, même en mode « tout permis ». Sklubot (`netpolicy.ts`) : refus, le bot reste coincé. **Correctif** : outil « demander ce site », carte réservée au propriétaire (« Ajouter à la liste de ce bot / Une fois / Non »), jamais le relecteur. S.
3. **Routine créée pendant un travail non suivi** — Source : créer ou modifier une tâche planifiée est toujours un plancher. Sklubot : choix voulu L98 (appliqué tout de suite avec « Annuler ») et carte après contenu extérieur. Reste un trou : une routine, une tâche de fond ou un message d'un autre bot qui crée une routine pendant la nuit. **Correctif** : dans ce cas seulement, carte au lieu d'« Annuler ». S.
4. **Secret qui sort** — Source (`permissions.py`, `SECRET_EGRESS_REASON`) : une valeur au format secret dans ce qui part → humain, par-dessus tout. Sklubot masque bien les secrets **vers le modèle** (`secretmask.ts`), mais rend les clés collées à l'outil. **Correctif** : une valeur reconnue par `findSecrets` dans l'adresse ou le corps de `web_fetch`, `api_send`, `browser_open` ou d'un envoi → carte réservée au propriétaire ; et retirer aussi ces formats du journal (ligne 26). S.
5. **Mur réseau absent** — Source : session **refusée** si le bac à sable ne peut pas être monté, et le mode est noté sur chaque appel. Sklubot : le mur dépend du pare-feu de l'hôte, sans alerte. **Correctif** : le docteur avertit quand `deploy/bots-firewall.sh` n'est pas appliqué ; une ligne du journal dit « mur réseau : oui / non ». S.
6. **Relecteur** — Les deux échouent fermés et ne lisent pas le contenu extérieur. Sklubot va plus loin : un « non » est une carte (pas de coupe-circuit nécessaire). OpenWorker donne en plus au relecteur un paragraphe validé sur le **travail normal** du rôle : à reprendre (ligne 12).

---

## 4. À faire (classé par utilité pour le propriétaire de SKLUBS)

1. **Travail non suivi (routines, tâches de fond) : ni le relecteur ni la confiance du bot ne laissent passer une action qui engage** ; la carte attend sur le téléphone (réglage, prudent par défaut). Évite qu'un e-mail à un client ou à l'usine parte la nuit sur le seul avis d'un modèle. S.
2. **Paragraphe « travail normal de ce bot »** (2 400 caractères au plus), écrit ou validé par le propriétaire, donné au relecteur (ex. « prépare les relances de devis, ne contacte que les clients du CRM »). Moins de cartes inutiles. S.
3. **Carte « ajouter ce site à la liste du bot »** quand la liste de sites refuse ; seul le propriétaire répond. Plus d'impasse. S.
4. **Valeur au format clé ou jeton dans ce qui sort** (adresse, appel d'API, envoi) → carte réservée au propriétaire ; mêmes formats retirés du journal. S.
5. **Docteur : alerte « mur réseau des ordinateurs des bots absent »** et mention dans le journal. S.
6. **Permission liée à une routine à sa création** (« cette routine peut envoyer le récapitulatif à Charley »), visible et révocable dans la fiche de la routine. S.
7. **Routine créée pendant un travail non suivi** → carte au lieu d'« Annuler » (L98 inchangé ailleurs). S.
8. **Réponse automatique « l'option la moins destructive »** pour les questions d'une routine, au choix du propriétaire, chaque réponse notée dans le fil. S.
9. **Page publique de signalement des failles** (adresse, délai de réponse) avant l'ouverture publique. S.
10. Écritures GitHub : `.github/workflows` et `.git/hooks` toujours sur carte ; ligne « fichier téléchargé par le bot » sur la carte d'une commande du Relais. S.
11. Vérifier la réparation d'un fil après un arrêt brutal (résultat d'outil perdu). S.
12. Comparer `relayguard.ts` avec les listes MIT de `permissions.py` (programmes qui en lancent un autre, options dangereuses de `find`). S.
13. Bac à sable Windows / macOS (compte séparé) pour les commandes du Relais. L.

---

## 5. Non vérifié

- Le SDK Rust et TypeScript (`harness/`) : lu par ses guides seulement.
- Licences d'OpenShell, de semgrep, de gitleaks et d'aisuite.
- Côté Sklubot : réparation d'un fil après arrêt brutal (35), ce que reçoit le relecteur quand le contexte est très long (13), comportement exact d'un bot « auto » dans une routine (14) — déduit du code d'`authorize.ts`, non essayé.
- Aucun test Sklubot relancé ; le code d'OpenWorker n'a pas été exécuté.
