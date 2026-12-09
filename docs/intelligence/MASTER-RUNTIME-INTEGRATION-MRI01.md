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
