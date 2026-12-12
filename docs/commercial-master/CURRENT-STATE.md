# COM01 — état initial

Date : 2026-12-09. Base : 3e18bb9b47fe417fd266e31463360981a3425722. Arborescence non tronquée : 5033 entrées. CI de référence https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/48331876855 et Android https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/48331876811 : réussies sur cette base. Ce ne sont pas des tests exécutés pour ce dossier.

## Constats
- Catalogue hébergé, limites, budgets, administration, crédits, usage, pages tarifs et espace client ont déjà des sources. Ne pas créer de services parallèles.
- provider.ts enregistre seulement le fournisseur manuel pour les abonnements; Paddle est distinct pour les crédits prépayés. Pas d'activation réelle sans validation.
- Migration 019 modifie le gratuit initial sous conditions; les paramètres déjà administrés sont conservés. Les valeurs en production sont inconnues.
- docs/CAPACITE.md décrit des tests du 30 novembre avec modèles de démonstration ou simulés : pas une preuve de capacité IA réelle en production.
- La PR #94 possède un plan d'intégration et des gates à conserver (SHA 743c2e668d0590eca7fb373b6ea829bdf408a01a).

## Limites
Audit partiel de sources et arborescence; pas de revue exhaustive, tests runtime, accès à production, qualification fournisseur ou validation des conditions commerciales. Les références du registre sont des points de départ, pas une affirmation de couverture testée. Aucun rapport sensible ici.
