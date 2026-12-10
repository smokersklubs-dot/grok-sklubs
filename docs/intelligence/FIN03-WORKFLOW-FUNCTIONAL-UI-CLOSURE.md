# FIN03 — Workflow Studio, raccordement fonctionnel (10 décembre 2026)

Candidat empilé sur `integration/fin03-unified-rc` à `5bb310f5725df6c88b52cfe90941dc219f3f51e3`. Ne pas remplacer le runtime natif avancé par l'ancien éditeur de la PR #155.

## Constat
Les sources serveur `workflow-draft-routes.ts` et `workflow-runtime-status.ts`, ainsi que `WorkflowStudio.tsx` et `WorkflowResultHistory.tsx`, sont identiques (SHA blobs vérifiés) entre `feature/wf-final-autonomy-qualification` et le candidat unifié examiné. Le studio de #155 est antérieur : pas de route runtime ni d'historique natif équivalent sur cette branche. Le runtime avancé est déjà importé dans le candidat, ce n'est pas une preuve d'exécution réelle ni de qualification commerciale.

## Correctif
- Valider les observations du serveur et les rattacher à l'identifiant et à la révision sauvegardée ; refuser les observations mal formées ou incohérentes et les preuves de transfert futures/dupliquées.
- Ne pas réutiliser l'état d'un autre scénario pendant le changement de sélection.
- Préparation d'un chantier : vérifier la réponse et `executionAuthorized === false` avant d'ouvrir le chantier natif. Aucun lancement automatique.
- Raccorder les raccourcis aux panneaux existants de déclencheurs et flux enregistrés (openBoard).
- Distinguer chargement, erreur avec réessai, liste vide et sauvegarde confirmée même si l'actualisation échoue.
- Préserver le canevas, la projection native, l'historique des appels, les autorisations serveur et les mécanismes existants ; aucune nouvelle dépendance.
- Conserver les styles du candidat ; les véritables fonds Higgsfield de #155 ne sont pas encore présents sur ce candidat et ne sont pas importés dans cette tranche.

## Preuves
Node v22.16.0 : `node --experimental-strip-types --no-warnings --test web/scripts/workflow-observation.test.mjs` : 3/3 tests réussis, aucun saut ni échec. Les deux fichiers locaux reproduits à l'identique ont été contrôlés par git hash-object : helper `5ec168f0c297dbb117407e8fd2bbf165688cf440`, test `d407afebcf0d0c71c385601e5fbe96babd8183d9`. Ces tests purs utilisent des données synthétiques ; pas de serveur, de navigateur ou d'exécution matérielle.

## Réception restante
CI complète et typecheck, navigateur réel avec changement de scénario, révision, compte, erreurs API, approbation native, sauvegarde/reprise, historique des appels, puis intégration visuelle de #155 sans régression de routes ni de migrations. Les studios non qualifiés restent à contrôler selon UNIFIED-STUDIO-RECEPTION.md. Aucun déploiement, aucune fusion, aucun changement R2, aucun appel Higgsfield payant ou nouvelle dépense engagée.
