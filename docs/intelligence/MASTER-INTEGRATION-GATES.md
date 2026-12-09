# C01–C04.8 — Registre de consolidation multi-chantiers
Date 2026-12-09. Candidat : PR #145, integration/c01-c04-main-reconciliation. Ne pas fusionner main ni déployer avant réception. PR #124 reste la branche de développement source.

## Réconciliation effectuée
Le candidat initial 421ad8c combine main 3e18bb9 et C01–C04 ac17856. Au moment du contrôle, #124 = 21a8281552b323fb92feb2ab87adfebf79aa407d ; quatre fichiers changés depuis ac17856. Les trois blobs existants du candidat étaient identiques à leur ancêtre avant report, le quatrième était absent. Reports 230ad14, 3d38838, f887d03, e0d8c09 : rpc-stream.ts, competitor-supervision.test.ts, FINAL-MASTER-C01-C04.4-TO-C04.9.md et REA-CLEAN-ROOM-CONSOLIDATION.md. Ce sont des reports de contenu, pas une fusion de l'historique des deux derniers commits.
Correctifs 87ba9b5 et dfbfb16 : propriété de l'objectif et du département contrôlée avant validation du payload. 8814596 : résolution des paramètres dans le test global d'isolation, avec véritable objectif de A, section et identifiant terminal de test. Tests de ces correctifs pas encore exécutés.
Le candidat doit rester distinct des branches sources ; vérifier les têtes au prochain lot.

## Dépendances et observations GitHub (révisions relevées, pas un état futur)
| PR | Branche / dépendance | SHA observé | Point de blocage |
| --- | --- | --- | --- |
| #145 | intégration C01–C04 sur main | 421ad8c (avant reports) | CI/Android alors en cours ; migration 39 terminal préservée |
| #124 | C01–C04 | 21a8281 | source divergente de main ; reports ci-dessus |
| #103 | Product Master sur #99 | 01a10e9 | CI serveur en échec, Android et web-browser réussis |
| #118 | CM07 sur Product Master | 68725e5 | diverge de son parent : 28 commits devant et 129 derrière lors du contrôle ; migrations et outils à réconcilier |
| #143 | MA03 parallèle multi-agents sur main | 7a6e30c | mission-boards v39 en collision terminal v39 |
| #128 | Workflow Studio sur main | f6a8db0 | non mergeable lors du contrôle |
| #130 | Social Studio sur #128 | df3406e | intégrer après #128, pas avant |
| #139 | CS03.1 sur CS02 | 831a5ce | CI, Android, qualification motion réussis sur ce SHA seulement |
| #144 | CS03.5, pile CS03 | 0e32c48 | conserver les dépendances #139/#140/#141 ; qualifier tête finale |
| #142 | Canvix sur Product Master | f4cfded | vérifier licence et module natif, après #103 |
| #84 | Character Lab | 7cc07ff | non mergeable avec main lors du contrôle |
| #89 | portraits 216 sur #84 | ee6e23e | conserver sources originales |
| #90 | Boule 01 sur #89 | 82c068f | pilote, pas 18 masters 3D |
| #135 | Commercial Master | b8ce5f5 | documentation et contrats ; vérifier réalité avant commercialisation |
| #123 | WD02 asset library sur WD02 | ad89d52 | pile graphique à intégrer après socle |

## Collisions critiques constatées
Les listes de fichiers modifiés (10 PR : 145,118,103,143,144,130,128,142,84,90) montrent :
- server/src/migrations/index.ts : 145,118,103,143 ; routes.ts : 145,128,130 ; agent/tools.ts : 118,103,143.
- package-lock.json et web/package.json : 145/84 ; Dockerfile desktop : 145/144 ; Dockerfile.production : 144/84.
- App.tsx, Sidebar.tsx, store.ts : 128/130 (pile, pas nécessairement conflit) ; traductions et panneau compagnon : 84/90/145 selon fichier.
Une intersection de fichiers est un signal de revue, pas la preuve d'un conflit Git. Vérifier également les branches Tripo, WD02, #104/#92 et autres PR avant intégration.

### Migration SQLite — arrêt bloquant
main : 33 validated-facts, 34 plan-features, 35 review-lists, 36 published-templates, 37 member-prefs, 38 audience-holds.
#145 : mêmes versions + 39 native-terminal-registry.
#103 : 33 creative-director, 34 creative-jobs, 35 creative-deliveries, 36 game-projects, 37 game-asset-bytes, 38 game-checkpoints.
#118 : 33–36 creative/game, 37 compute-deliveries (ancien parent).
#143 : main + 39 mission-boards.
Tripo : 33 tripo-tasks (ancienne base 32).

Réserver, sur le candidat seulement et après audit d'idempotence, les numéros proposés 40–45 pour les six migrations Product Master dans leur ordre, 46 compute-deliveries, 47 mission-boards, 48 tripo-tasks. Ce n'est PAS une attribution définitive : vérifier les nouvelles migrations et leurs dépendances au moment de l'intégration. Ne jamais modifier les versions publiées 1–39 du candidat. Une base déjà ouverte sur une branche divergente ne peut pas être traitée comme une base main uniquement selon user_version ; vérifier empreintes de schéma, provenance, sauvegarde et chemin spécifique de reprise. Le garde de lignée actuel est volontairement conservateur : ne pas le supprimer pour faire passer un test. Tester fresh, main v38, terminal-only historique, candidat v39, et chaque lignée divergente qui a réellement été utilisée ; refuser les bases inconnues, tester rollback/restauration et intégrité. Aucun SQL de production exécuté ici.

## CI Product Master — échec observé
Run 48362693936, job 148514692875 : 2511 tests, 2496 réussis, 11 échoués (4 autres non comptés comme réussis/échoués). Le log montre : sélecteur Chromium ambigu pour geometry preview ; vérification texte backup/CI ; résolveur de tests d'isolation ignorant :format de /rich-response/export/:format ; creative-rapier-document.test.ts signalé par le garde DATA_DIR. Ne pas désactiver les tests ; vérifier les routes de l'utilisateur et les tests en environnement temporaire. Ces erreurs restent à corriger sur le chantier propriétaire ou la consolidation après report ; pas de correction revendiquée sur #103.
https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/48362693936

## Ordre de qualification
1. Faire passer #145 (types, taille, i18n, tests isolation, migrations, navigateur et Android).
2. Réconcilier #103 avec le candidat, en préservant les capacités et les migrations du socle ; tester.
3. Réconcilier #118 et #143 ; partager autorité des ressources et orchestrateur sans dupliquer les exécutions.
4. Incorporer les piles #128→#130, Creative Studio et Web Design, puis la pile avatars/Tripo. Respecter les services réels, contrats d'autorisation et DA. Le Studio natif est la navigation commune, pas une deuxième interface concurrente.
5. Contrôles complets : npm ci, typecheck, tests, build, sécurité, CI, appareils, Docker, SSH, workers CPU/GPU, sauvegarde et reprise. Coolify seulement en préproduction autorisée après preuve.
6. Pour fonctions restantes non réutilisables, suivre REA-CLEAN-ROOM-CONSOLIDATION.md ; aucun code incompatible, secret ou donnée SKLUBS indexé/partagé. Aucun déploiement, nouvelle dépense ou fusion main.

Le registre n'est pas une preuve d'exécution ou de certification. Les tests de la tranche actuelle sont à exécuter. Ne pas annoncer la clôture du chantier.


## Correction du premier échec CI de #145
Le run 48378837374 sur 421ad8c a échoué au contrôle des langues (19/20 contrôles réussis) : quatre branches FR/EN locales dans ChiefOfStaff, ChiefStrategy et UnifiedStudio. Le job mobile a réussi et web-browser a été annulé. Les cinq commits 4763030, 5837a37, 6c0c2f4, 1141732 et dae582e déplacent les 86 clés françaises/anglaises dans les dictionnaires natifs et utilisent useT / intlLocale. Aucun changement de plancher ni d'allowlist. Les autres langues bénéficient du mécanisme de repli existant ; traduction complète et nouvelle CI à vérifier. Cette correction ne valide pas les types, les tests serveur ou le navigateur.


## Lot suivant — réconciliation des communications persistantes (2026-12-09)

Source #124 : 993d1868273b0d9a803762265652843a6d8377fe, delta depuis 21a8281552b323fb92feb2ab87adfebf79aa407d (2 commits). Candidat avant intervention : 617f53542b842840702f355bb6b44a8d43a17c9b.
- 815fa3b : assistant ask receipts ; 8e6da17 : migration importée et renommée 040 ; f91ffae : tests SQL adaptés au nom de migration ; 3fa853f et dc78967 : notes sources reprises.
- 0c24739 : team.ts ; b4b7cb1 : ask-wait.test.ts ; f1e0343 et cb87c06 : application des hunks uniques vérifiés dans loop.ts et store.ts, sans remplacement des autres modifications du candidat.
- 95aaa5e et 5b44a16 : migration 40 et garde de lignée. 96196c7 : test de mise à niveau v39 et refus d'une v40 sans reçu.
- **Nouvelle réservation effective : v40 = agent-ask-receipts.** L'ancienne proposition v40–48 de ce document est caduque : si l'audit ultérieur confirme l'ordre, les six migrations Product Master occuperaient v41–46, compute-deliveries v47, mission-boards v48, tripo-tasks v49. Aucun de ces neuf numéros n'est encore attribué en code. Ne pas modifier les versions 1–40 du candidat.
- Les documents REA sources mentionnent la migration v38 de #124 ; cette version ne doit pas être rejouée comme v38 dans le candidat. Une base source déjà modifiée doit être réconciliée hors ligne et qualifiée avant ouverture ; ne pas déduire la lignée du seul user_version.
- Limites conservées : live_offered n'est pas un ACK de consommation ; réception persistante et admission message/file atomique ne garantissent pas des effets externes exactement une fois. Le travail de MA03 #143 doit être rapproché de ce code et non recréer un moteur concurrent. Vérifier en particulier agent/tools.ts, team.ts, store.ts, loop.ts, migration index et tests. Ne pas étendre le partage de données privées ni réutiliser les données SKLUBS.
- À rejouer : npm ci, npm run typecheck, npm run check:size, npm run check:i18n, tests serveur ask-wait, agent-ask-receipts, migrations et isolation (lanceur exact selon server/package.json), CI, Android, navigateur. Aucun test de cette tranche n'est annoncé exécuté. Aucun merge main, déploiement ou appel payant.


## Lot suivant — correction CI Product Master et candidat (2026-12-09)

- Candidat #145 au départ : 756c3a3726e8f7228fcd0eaa29b3bbdac55f0a51. CI 48382439874, job serveur 148586417137 : échec check:size, agent/loop.ts 1918 lignes pour limite 1912. 80d0df2 extrait ruleScopeOf/spendKeyOf dans agent/turn-scope.ts ; 8739388 raccorde les helpers inchangés et réduit loop.ts à 1904 lignes. Pas de relèvement du seuil. Build/CI à vérifier.
- Product Master #103 au départ : 01a10e9a828a64754b9b12c60b2116bc36d9d69b. Corrections publiées sur sa branche propriétaire : 6648a2f (sélecteur 3D), 0352592 (DATA_DIR Rapier), e35a492 (isolation export), 8d46b29 (budget de lecture workflow séparé), 4459959 (régression workflow read-only), 695000f (journal docs/PRODUCT-MASTER-CI-RECONCILIATION.md). Quatre causes des onze échecs historiques traitées ; aucun test de cette tranche n'est annoncé exécuté. Les nouvelles erreurs éventuelles du balayage isolation doivent être traitées, pas ignorées.
- Autres sources avancées lors du contrôle : #124 7bd265b, #143 bd227ae. Leurs nouveaux deltas ne sont pas encore reportés ; ne pas écraser le candidat avec les fichiers complets sans vérifier ancêtre et hunks. #118 reste 68725e5. Aucun report physique Product Master ni allocation des migrations 41–49 dans ce lot.
- Prochaine action : relever CI des deux têtes, qualifier les corrections ciblées, puis analyser les deltas #124/#143 et le graphe complet #103/#99 avant consolidation. Conserver le registre v1–40, les politiques et les données privées. Aucun merge main, déploiement, nouvelle dépense ou suppression des tests.


## MRI01-A — Première intégration runtime Product Master
Voir [MASTER-RUNTIME-INTEGRATION-MRI01.md](MASTER-RUNTIME-INTEGRATION-MRI01.md), commit ff55883. Six commits de code/tests e189020, 608c8e4, 7c54f47, 11a99ea, be9b349, ffe0128 : import des générateurs Office et route d'export authentifiée, réemploi des helpers natifs et couverture isolation. 3/3 tests locaux du générateur réussis sur octets vérifiés ; DOCX/XLSX relus par bibliothèques indépendantes. Tests Hono, build et CI du candidat non encore qualifiés. Aucun renderer rich-response intégré, aucune nouvelle migration, aucun appel externe. Prochaine tranche MRI01-B : fermeture de dépendances rich-response et réconciliation des nouveaux deltas collaboration. Ne pas traiter les tests locaux comme validation complète de production.


## MRI01-B — Rich Response Runtime
Voir [MASTER-RUNTIME-INTEGRATION-MRI01.md](MASTER-RUNTIME-INTEGRATION-MRI01.md) pour le journal et les preuves. 82 modules source + 29 suites de tests d'origine, rendu natif du transcript et exports avec compte attendu. 109 types candidats, 5/5 nouveaux tests locaux de délimitation réussis ; compilation, tests importés, navigateur et production non validés. Prochaine tranche MRI01-C : qualification UI/CI et réconciliation #124/#143, puis migrations Product Master. Aucun changement de migration, fournisseur, dépendance payante ou main.
