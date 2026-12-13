# Commercial Foundation V1 — intégration
Date : 2026-12-08. Base de code candidate pour tests : 34f357a441a0f4332fb016434a49b9c2f6e3c948. CI 48037536370 et Android 48037536418 réussis sur cette base. Ce n'est pas une qualification de production.

## Ordre et conditions
- #85 : mettre à jour sur main, résoudre conflits, vérifier persistance et non-lus par tests navigateur.
- #93 : traiter le test de brouillon, obtenir CI complète verte.
- #54 : réconcilier avec main, exécuter les évaluations réelles et maintenir les seuils existants.
- #88 : résoudre conflits et qualifier le pilote dans un environnement privé autorisé ; aucun accès aux données métier.
- #84 → #89 → #90 → #92 : chaîne de PR empilées, intégrer dans cet ordre après vérification des chevauchements, tests et réception artistique. Ne pas écraser le catalogue existant.
- #59 : vérifier les fournisseurs, les coûts et la non-duplication des appels ; garder désactivé sans configuration.
- Recalculer les SHA et les statuts à chaque changement. Une PR en brouillon ne devient pas automatiquement prête.

## Livraison
Conserver main comme base stable et ne fusionner que des modifications relues, avec CI verte sur le commit candidat. Exécuter npm ci, npm run typecheck, npm run build, npm test, npm run check:docs et les workflows applicables. Puis appliquer COMMERCIAL-V1-GATES.md. La protection de branche, les contrôles d'accès, les preuves d'exploitation et les tests réels restent des portes de sortie obligatoires. Aucun secret ou rapport sensible dans le dépôt public. Aucun lancement commercial sur la seule foi de la CI.
