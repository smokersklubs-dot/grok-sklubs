# Registre de preuves des portes G01 à G07

Format imposé par [RELEASE-GATES.md](../commercial-master/RELEASE-GATES.md) : SHA, commande, date, environnement, résultat observé, preuve. Une ligne sans preuve consultable ne compte pas.

État au 17/12/2026 au soir. Candidat : `main` à `3b3074b8`. L'intégration testée par la CI est `5c32e68e` (#334), dont `3b3074b8` est la fusion sans autre changement.

| Porte | État | SHA | Commande | Date | Environnement | Résultat observé | Preuve |
|---|---|---|---|---|---|---|---|
| G01 Registre et dépendances | PARTIEL | 5c32e68e | CI `security-audit` (npm audit) | 17/12 | GitHub Actions | Réussi | [job](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/50093480090/job/154445655322) |
| G02 Migrations et refus serveur | PARTIEL | 5c32e68e | CI `server` (suite complète) | 17/12 | GitHub Actions, Linux | Réussi en 38 min | [job](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/50093480090/job/154447201385) |
| G02 Migration sur une copie de la production | PARTIEL | b490447d | `deploy/restore-drill.sh` sur l'archive du 16/12 | 17/12 | Poste local, Docker isolé, sans réseau | 14 contrôles réussis, compteurs identiques à la sauvegarde | `restore-drill-dernier.txt` (privé, hors dépôt) |
| G03 Crédits et abonnements | NON EXÉCUTÉ | — | Recette Paddle sandbox | — | Préprod | — | Attend le compte Paddle sandbox (PLAN-100 1.3, 3.3) |
| G04 Coûts et payeurs | PARTIEL | 5c32e68e | Tests du prix accepté (studio d'images) et des quotas de missions | 17/12 | CI | Réussi, fournisseurs simulés | [PR #322](https://github.com/smokersklubs-dot/grok-sklubs/pull/322) |
| G05 Restauration | PARTIEL | b490447d | `deploy/restore-drill.sh` | 17/12 | Poste local | PASS, RTO 578 s, RPO non mesuré | Ligne G02 ci-dessus |
| G05 Sécurité | PARTIEL | 4629fe3b | `server/test/security-review.test.ts` | 17/12 | Local | 14/14. Correctif de l'adresse derrière Cloudflare fusionné, CI verte | [PR #336](https://github.com/smokersklubs-dot/grok-sklubs/pull/336) |
| G05 Validation indépendante | NON EXÉCUTÉ | — | Audit externe | — | — | — | — |
| G06 Tests sur le même SHA | PARTIEL | 5c32e68e | CI `web-browser`, `mobile`, émulateur Android | 17/12 | GitHub Actions | Réussis | [web-browser](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/50093480090/job/154447201205), [émulateur](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/50093480012/job/154445655383) |
| G06 Distribution | PARTIEL | 3b3074b8 | Android (push), iOS et ordinateur (lancés à la main) | 17/12 | GitHub Actions | Tous réussis : Android, iOS (50116111073), Windows, macOS et Linux (50116117793). Non signés | Actions du dépôt |
| G05 Alerte d'exploitation | PASS | main | `health-monitor.yml` avec une adresse fausse | 17/12 | GitHub Actions | Issue #338 ouverte automatiquement | [exécution](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/50125793166) |
| G06 Rollback | NON EXÉCUTÉ | — | Retour à la version précédente puis retour | — | Préprod | — | PLAN-100 2.4 |
| G07 Pilote et décision | NON EXÉCUTÉ | — | — | — | — | — | PLAN-100 7.3, 7.4 |

La production est saine mais sur `b8594f3d` : aucune porte ne peut être déclarée passée « en production » tant que le candidat n'y est pas déployé.
