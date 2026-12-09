# MRI01 — Master Runtime Integration, tranche A
Date : 2026-12-09. Candidat : PR #145 integration/c01-c04-main-reconciliation.
Source Product Master #103 : 695000f15dbdae097832f761b4c213fba19e16d6. Candidat initial : 74fb531b5e6c1ef10d68d1f717575e1634ba9796.
La comparaison des branches donne 764 commits côté Product Master et 134 côté candidat depuis leur ancêtre fc7d1cf02356236e1488b5e6a14ef831f8f960b8 ; résultat des fichiers tronqué à 300, ne pas utiliser cette liste comme inventaire exhaustif. Les deux chaînes CI étaient en cours, mobile réussi, aucun verdict serveur global.

## Intégration effectuée
| Commit | Fichier / action |
| --- | --- |
| e189020 | server/src/rich-export-secrets.ts : comptage borné des secrets exportés, réutilise findSecrets déjà natif ; ne remplace pas shared.ts (déjà à sa limite) |
| 608c8e4 | server/src/rich-report-office.ts : générateurs Office importés à l'identique |
| 7c54f47 | server/src/rich-report-routes.ts : endpoint d'export adapté au helper de secrets existant |
| 11a99ea | server/test/rich-report-office.test.ts : cinq scénarios importés, dont deux tests route/secret à exécuter |
| be9b349 | server/src/routes.ts : enregistrement après les middlewares session, compte attendu, CSRF, suspension et validation e-mail ; 2874 lignes, limite 2882 |
| ffe0128 | server/test/isolation.test.ts : format public docx, réponse 400 non révélatrice pour corps invalide ; garde authentification/isolation inchangé |

POST /api/rich-response/export/docx ou /xlsx : corps de rapport structuré, pas de lookup de fichier d'un autre compte, sortie attachment privée no-store, limites de taille, profondeur, débit et nombre de cellules ; échappement XML et chaînes littérales dans Excel. Aucun appel de fournisseur, aucune persistance, aucune collecte pour mémoire collective, aucune dépendance nouvelle. La détection de secrets est heuristique, pas une certification de confidentialité. L'export inclut une définition de rapport, pas l'état interactif live. Le renderer riche et ExchangePanel ne sont pas encore présents sur le candidat ; cette tranche est le backend seulement, pas une nouvelle interface.

## Preuves réellement exécutées
Node 22.16.0 : fichiers locaux reproduits puis vérifiés par git hash-object (rich-report-office.ts bb6c7e1656fb815fc34811bcf3ab5efe67f43e2c ; zipwrite.ts afcc66aa6b4d0ecd4d963aa426d49e6602ea4e29). Un lien local zipwrite.js -> zipwrite.ts permet la résolution TypeScript sous Node sans modifier ces octets. Trois scénarios unitaires repris de rich-report-office.test.ts dans un petit lanceur sans Hono : node --experimental-strip-types --no-warnings --test smoke.mjs : 3 pass / 0 fail. Les fichiers de test générés ont été rouverts via python-docx et openpyxl ; CRC ZIP valides, texte et tableau Word lisibles, cellule A3 '=SUM(1,2)' type s et B3 42 type n dans Excel. Aucun document utilisateur réel utilisé. Les tests Hono, accès global, CI, navigateur, compatibilité applications Office réelles et build restent à vérifier. Les tests locaux ne constituent pas une validation complète du serveur.

## Prochaine tranche MRI01-B
1. Vérifier les têtes et résultats CI exacts de #145/#103. Ne pas interrompre inutilement les workflows en publiant des notes répétitives.
2. Examiner les deltas #124 et #143 (communication persistante, mission boards). Réutiliser la file et le ledger natifs ; ne pas créer un second mécanisme d'exécution ou de persistance.
3. Réconcilier la fermeture de dépendances du moteur rich-response avant de reporter son renderer : contract.ts importe 17 modules (media, control, navigation, standalone fields, safety, layout/indicators, dashboard, comparison, planning, geo, diagram, calculator, quiz/poll, form, grid, advanced charts, chart). Vérifier dépendances transitives, tests, imports, versions et points d'appel du chat. Reporter par unité cohérente, préserver la politique inert data ; ne pas copier un renderer isolé sans son validateur. Adapter ExchangePanel pour réutiliser rich-export-secrets ou le futur module partagé canonique et le vrai endpoint avec expected-account fencing, sans créer un autre export.
4. Product Master : examiner l'intégralité des diffs avec pagination/clone autorisé, ancêtres #97/#99 ; migrations de production 1–40 à conserver, v41–46 seulement proposées. Tester les bases divergent déjà utilisées hors ligne, sauvegarde et rollback. Aucun numéro nouveau attribué par MRI01-A.
5. Qualification, puis CM07 / MA03 / Creative / Workflow / Social / avatars selon MASTER-INTEGRATION-GATES.md. Aucun contournement de garde, aucun accès production, aucune nouvelle dépense, aucune fusion main.

Pour Claude/Codex/DeepSeek : suivre AGENTS.md ; noter le SHA, les fichiers touchés, les commandes réellement exécutées et les blocages à chaque intervention. Ce document est une preuve limitée à la tranche A, non un certificat de livraison.


## MRI01-B — moteur de réponses interactives dans le chat natif
Source Product Master #103 : 695000f15dbdae097832f761b4c213fba19e16d6. Base du candidat #145 : 6a55c04842fde467245e04cf12c6fb7951185ee3. Le transfert Git a été construit hors branche, vérifié par comparaison avant publication.
- 82 fichiers d'origine du dossier web/src/rich-response : 28 composants TSX, 54 modules TypeScript, validateur contract.ts, défense response-safety.ts, registre catalog.ts, calculs, graphiques, grilles, formulaires, navigation, médias, cartes, BI, export et import. 109 types candidats dans le registre ; ne pas les déclarer tous qualifiés, ni confondre avec les entrées encore planned.
- 29 fichiers de tests d'origine web/scripts/rich-response-*.test.mjs reportés. Aucun changement de package/lockfile nécessaire dans ce lot ; aucun test de ces 29 suites n'est revendiqué exécuté ici.
- Commit 25f16b3 : ControlView et ExchangePanel réutilisent rich-export-secrets natif ; export Word/Excel exige compte actif, en-tête X-Sklubot-Account, annulation à la fermeture/changement de compte et contrôle avant téléchargement. Bibliothèques tierces et autorisations existantes inchangées.
- Transcript.tsx : rendu paresseux via RichMessage du bloc explicite rich-response seulement pour une réponse assistant terminée dans un chat propriétaire non-readonly. Parsing JSON et validation du contrat, repli texte échappé si invalide, limite 200 000 caractères/bloc et trois blocs interactifs/message. Le texte en streaming ne déclenche pas ce rendu ; les données du bloc sont exclues des détections automatiques de liens/fichiers/pages ; les blocs chart existants restent pris en charge. Médias/contrôles restent locaux sauf actions explicites, notamment export Office ; ne jamais déduire une autorisation à partir du bloc. Pas de nouveau stockage ni collecte mémoire. Mobile natif : repli texte, pas de nouveau renderer.
- Commit c9c11f7 : cinq tests de splitRichMessage et consigne de présentation ajoutée au prompt existant (la consigne décrit seulement texte/table/graphiques simples ; outils et artifacts restent nécessaires pour livrables et actions réelles).

### Preuve locale
Node v22.16.0 : reproduit les deux fichiers exacts, vérifiés par git hash-object (rich-message.ts 2336bd6b2a69a90c4df671ae979d6c9a9fbe2659 ; rich-message.test.mjs 8b41e51d6fbe7ece6f27b8da2a310db8e3d4f84f). Commande node --experimental-strip-types --no-warnings --test web/scripts/rich-message.test.mjs : 5 pass / 0 fail. Couvre blocs complets/incomplets, streaming, exemples imbriqués, CRLF, taille, nombre, anciennes syntaxes et exclusion des aperçus automatiques. Ne prouve ni le rendu React ni les 29 suites importées, ni la connexion réelle d'un fournisseur.

### Reprise MRI01-C
Vérifier la tête du candidat et CI ; npm ci, typecheck, check:size, check:i18n, build web, check:bundle, tests web et navigateur. Ajouter la qualification E2E d'un chat (flux puis message terminé, graphe et calcul, repli invalides, export Office authentifié, changement compte, absence d'appel de prévisualisation à partir du payload), contrôler accessibilité, styles/couleurs et performance. Vérifier la fermeture transitive des imports et le rendu sur appareils. Le catalogue est un inventaire de types candidats, pas une preuve de fonctionnement de chacun.
Ensuite réconcilier les nouveaux deltas #124/#143, Product Master migrations proposées v41–46 puis CM07 ; pas de seconde file ni ledger, ne pas déployer. La règle AGENTS.md reste applicable : données privées SKLUBS exclues de Deep Scanner et de la mémoire collective. Aucune nouvelle dépense, aucune fusion main.
