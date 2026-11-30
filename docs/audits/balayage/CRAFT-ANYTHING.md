# Balayage ligne par ligne : AUDIT-CRAFT-ANYTHING (storytold/craft-anything)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de Craft Anything n'a pas été ouvert : tout vient de `AUDIT-CRAFT-ANYTHING.md` et du code de Sklubot.

**Résumé.** J'ai relu une par une les **24 lignes** des tableaux marquées PARTIEL (19), MANQUANT (4) ou NON VÉRIFIÉ (1). Résultat : **16 FAIT, 8 PARTIEL, 0 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu **5 points** des listes « Écarts » et « À faire » qui ne sont pas une ligne PARTIEL / MANQUANT (questions relayées en direct, étapes nommées, question « à côté », adaptateur ACP, test du script de mesure `layoutExpression`) : 4 faits, 1 manquant. Les familles d'outils de rétro-ingénierie, l'atelier avancé, la palette Ctrl/⌘K et la barre de titre restent écartés exprès (A-FAIRE § 4).

En clair : presque tout ce que l'audit demandait existe aujourd'hui. Le clean room est imposé par le code, les questions de Craft Anything te sont posées en direct quand tu suis le travail, ton propre site est vérifié en 2 tours avec un « X % ressemblant », chaque création a sa carte avec ses étapes (étudier / construire / vérifier / prêt), son budget, ses questions ouvertes et un « aucun progrès » quand rien ne bouge. Les notes tapées pendant le travail survivent à un redémarrage. **Surprise** : sept points de la liste « À faire » de l'audit (n° 8, 10, 11, 12, 15, 16, 18) ne sont pas cochés dans l'audit, mais le code les fait (voir § 3). Ce qui reste est petit : montrer les captures des contrôles, dupliquer une page, nettoyer les moteurs restés en route après un redémarrage.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Contrôle à trois largeurs d'écran (PARTIEL) | Comparer l'original et la copie sur téléphone, tablette, ordinateur | Craft Anything fait ses contrôles (2 tours sur ton site) ; Sklubot lit le « X % ressemblant » (`agent/craft-run.ts:75,98`) | Les captures des contrôles ne te sont pas montrées (le point 4 de l'audit le dit : « reste : les captures ») | oui | S |
| Dupliquer / renommer / supprimer un projet (PARTIEL) | Faire une copie d'une page pour essayer autre chose | Versions des pages (« Rétablir »), copie autonome `.html` à télécharger | Pas de « Dupliquer » d'une page ou d'un artefact (grep `duplicat` vide côté pages) | oui | S |
| Qui répond aux questions de l'agent (PARTIEL) | Régler « décide seul pour les petites questions » | Pour Craft Anything : en direct quand tu suis, seul (`--unattended`) quand personne ne suit, avec la liste après coup (décision 15, `agent/craft-relay.ts`, `craft-run.ts`) ; consigne générale dans le prompt | Pas de réglage par bot ou par tâche pour les questions des bots eux-mêmes | peu | S |
| Journaux d'échec masquant les secrets (PARTIEL) | Un échec écrit dans le journal ne montre jamais un mot de passe | Les valeurs du coffre sont masquées dans les échecs (`agent/failures.ts:376,434` `redactSecrets`) ; secrets collés détectés (`pastedsecrets.ts`) | Un secret qui n'est pas dans le coffre (une option `--token …` d'une commande) n'est pas masqué dans le détail de l'échec : seul `redactSecrets` est appliqué là | peu | S |
| Sessions orphelines (PARTIEL) | Arrêter un moteur Claude Code ou Codex resté en route après un redémarrage du serveur | Arrêt des processus au Stop, au redémarrage du moteur (bouton) et à la suppression du bot (`agent/engine.ts:298-301,342,364`) | Rien au démarrage du serveur : un `claude` / `codex` tué en plein tour n'est pas nettoyé dans le conteneur | non | S |
| Espacement des requêtes (PARTIEL) | Ralentir avant d'être bloqué par un fournisseur | Attente croissante et `Retry-After` après un refus (`agent/reliability.ts`) | Pas d'espacement préventif par fournisseur | non | S |
| Activité détaillée (PARTIEL) | Télécharger le journal d'une tâche | Étapes d'outils en direct ; export CSV du journal (`SpendSkillsFiles.tsx:225`, `/api/journal.csv`) | Pas de journal téléchargeable pour une seule tâche ou une seule création | peu | S |
| Cartes de preuve « Montre-moi la preuve » (PARTIEL) | Voir d'où vient chaque réponse | Preuves de la recherche (`researchevidence.ts`), preuve d'un objectif (`GoalsAndJobs.tsx:55`), preuves d'une compétence, source d'un graphique (`viewcard.ts`) | Pas de preuve pour une réponse ordinaire du chat | peu | M |
| (À faire 7, reste) Test du script de mesure | Tester la mesure de mise en page reprise de Craft | Script `server/templates/artifacts/craft-layout.js`, outil `design_reference_layout` | Aucun test (`layoutExpression` et `craft-layout` absents de `server/test`) | non | S |

## 2. Écarté exprès

| Item | Raison |
|---|---|
| Familles « rétro-ingénierie » (programmes natifs, Apple, .NET, formats, Android, Frida, GDB…) | A-FAIRE § 4 : « Risque juridique et de sécurité pour un produit grand public. » (lignes NON REPRIS de l'audit) |
| Palette Ctrl/⌘K, atelier avancé, barre de titre | A-FAIRE § 4 : « Public non développeur. » (lignes NON REPRIS de l'audit) |

## 3. Fait

- Reconstruire un site en clean room avec vérification → `server/src/agent/creative-tools.ts`, `agent/craft-run.ts` `craftRounds` (2 tours seulement sur ton site, d'après tes mots) ; test `server/test/craft-install.test.ts`.
- Score « X % ressemblant » → `agent/craft-run.ts:75,98` (lu dans la sortie gardée, montré par `craft_workspace report`).
- Boucle « affiner » avec limite de tours → 2 tours de contrôle de Craft Anything (`craftRounds`).
- Arrêt quand rien ne change → `server/src/agent/creations.ts` (« aucun changement », « aucun progrès » après plusieurs rendus identiques) ; test `server/test/creations.test.ts`. (À faire n° 8, non coché dans l'audit.)
- Notes pendant le travail gardées sur disque, « Reprendre ma note », retirer une note → `server/src/agent/steering.ts` (`steer_notes`, `recoverNotes`, `takeNote`, `removeNote`) ; test `server/test/turn-control.test.ts`. (À faire n° 11.)
- Budget par création → `server/src/agent/creationplus.ts` ; test `server/test/creations-plus.test.ts`.
- Clean room imposé → `docker/desktop/install-craft.sh:36-37`, `agent/craft-run.ts:28` (`--deep`, `deep_mode` refusés).
- Nouvelle tentative selon le type d'erreur (Claude Code) → `server/src/agent/engine-failure.ts` ; tests `engine-structured.test.ts`, `engine-failure.test.ts`.
- Coût d'un tour repris (vérifié : pas de double comptage) → `engine-failure.ts` `claudeTurnTokens` ; test `engine-structured.test.ts`.
- Serveur MCP de Sklubot absent au démarrage → lecture de `init`, arrêt et carte (`engine-failure.ts`, `agent/engine.ts`).
- Glossaire en infobulles → `web/src/lib/glossary.ts`, `web/src/components/Gloss.tsx`. (À faire n° 15.)
- Écran « Projet » avec étapes → carte « trajectoire » des créations (étapes study / build / check / ready, vignettes, comparer) : `agent/creations.ts`, `creationtypes.ts`. (À faire n° 10.)
- Usage par création → dépense de la création sur sa carte (`creationtypes.ts` `spentUsd`, `creationplus.ts`).
- Rapport de la conversation → « Exporter la discussion (Markdown) » et PDF : `web/src/lib/chatexport.ts`, `web/src/components/ChatExport.tsx`. (À faire n° 16.)
- Questions ouvertes visibles et cochables → carte de création (`creationtypes.ts` `questions`, `creationplus.ts`).
- Parcours web enregistré puis rejoué → `server/src/agent/flowrecord.ts`, `server/src/flows.ts`.
- (Écart 1 / À faire 3) Questions de Craft relayées en direct → `server/src/agent/craft-relay.ts` ; test `server/test/craft-relay.test.ts`.
- (À faire 12) Question « à côté » `/btw` → `server/src/agent/sidequestion.ts`.
- (À faire 18) Adaptateur ACP pour d'autres agents → `server/src/remoteagents.ts` ; test `server/test/wave7-extensions.test.ts`.

## 4. Doutes

- Les tests n'ont pas été lancés ; je me fie à leur nom et au code.
- « Score de ressemblance » et « trois largeurs » viennent de Craft Anything lui-même ; Sklubot ne compare pas une page qu'un bot a refaite sans Craft. Les 2 tours de contrôle ne valent que pour ton propre site (choix voulu : ne pas recapturer le site de quelqu'un d'autre).
- « Sessions orphelines » : je n'ai pas trouvé de nettoyage au démarrage du serveur, mais un autre mécanisme (par exemple l'arrêt du conteneur) peut le faire ; non vérifié en direct.
- « Dupliquer » : cherché sous `duplicat`, `dupliquer`, `copy` dans les routes de pages ; un autre nom m'a peut-être échappé.
