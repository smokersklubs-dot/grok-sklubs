# C01–C04.7–.9 — Unified SKLUBOT Studio, réception et relais DeepSeek

Date 2026-12-09. Reprendre sur la PR #124 et vérifier sa tête avant tout changement. Ce document est un registre de livraison, pas une preuve de production. Les interfaces restent natives, dans le centre de commandement, avec les couleurs et les avatars du propriétaire.

## Livré dans cette tranche

UnifiedStudio.tsx/CSS, intégré dans CommandView : conversation, missions, tableau de travail, montage vidéo, réglages d'apparence, automatisations et flux natifs, bibliothèque du bot, documents collaboratifs, ordinateur, connecteurs, rapport d'activité et Intelligence Center (opérateur). Les boutons ouvrent des vues existantes ; aucun travail ou appel fournisseur au montage. Les agents partagés et groupes ne sont pas proposés comme agents propriétaires. Le sélecteur est scoped au compte ; la cible est revérifiée au clic. Les permissions serveur restent l'autorité. Le centre de commandement garde ses panneaux Chief of Staff et ses indicateurs. Le montage vidéo conserve son propre sélecteur de bot ; le choix du Studio n'est pas une attribution automatique de toutes les opérations. Les libellés de cette tranche sont FR/EN, anglais par défaut. Les nouveaux connecteurs n8n/Postiz ne sont pas inventés.

Preuve ciblée : Node 22.16.0, les trois tests web/scripts/studio-navigation.test.mjs réussissent. Les octets de studioNavigation.ts (blob 5b12c6bd3ac03ab9e921d996f730db9ecee70139) et studio-navigation.test.mjs (fa324b203fbba6e956bf69f0414ce3925e37b3e5) ont été contrôlés par git hash-object avant exécution. Ce test n'exécute ni React ni les routes ou le navigateur. Typecheck, intégration UI, CI et déploiement restent requis.

## Backlog de finition et critères de réception

| ID | Travail restant | Preuve obligatoire |
| --- | --- | --- |
| US01 | Qualification du lanceur natif, navigation clavier, responsive 320–1440 px, thèmes, changement compte/bot, permissions et dialogues | tests navigateur sur le vrai App, pas de galerie simulée seule |
| US02 | Fusion de travail contrôlée des branches C01–C04, CM07, Product Master, OSA, Creative Studio et pile avatars (#84/#89/#90/Tripo), avec inventaire des autres PR | intégration dédiée, conflits résolus fichier par fichier, aucune migration dupliquée, npm ci, typecheck, CI |
| US03 | n8n : inventaire, création/édition de flux et exécutions, logs, reprise, désactivation ; utiliser l'instance autorisée et les API effectivement disponibles | authentification côté serveur, tests de contrats avec réponses réelles, un flux de test non destructif, permissions et journal |
| US04 | Postiz : connexions sociales, brouillons, médias, calendrier, programmation, statut, annulation et rapports | compte de test autorisé, publication non automatique, validation explicite, idempotence, preuve d'annulation et d'échec |
| US05 | Resource Guardian : raccorder l'autorité CM07, Power Manager et supervision des capacités à l'interface opérateur | mesures réelles, fraîcheur, refus sur panne, leases atomiques et charge sur Contabo ; aucune capacité fictive |
| US06 | Supervision et Chief of Staff : reprise réelle, rapports programmés, délais, priorités et délégation autorisée, contrôle qualité indépendant | cas multi-agent, reprise sans doublon, accès inter-comptes refusé, coûts mesurés |
| US07 | Developer Studio : SSH/SFTP et terminal réellement persistant, accès aux PC, annulation, reconnexion et sécurité | test Linux Docker et SSH réels, coupure, redémarrage, protection des secrets et autorisations |
| US08 | Creative Studio : raccorder les moteurs de création existants et l'export réel, pas une seconde usine de jobs | fichiers vérifiés, annulation, budgets, non-régression des sites et services |
| US09 | Avatars : consolider les 216 portraits et Boule 01, 17 masters restants, rig/LOD, phonèmes/audio et personnalisation | réception artistique, mesures GPU et mobile physique, vrai appel autorisé, conservation du choix et du repli |
| US10 | Qualification complète, sécurité, sauvegardes, rollback, migrations, observabilité, documentation de prise en main | CI et Android verts, scénarios E2E, rapport signé par la révision testée, échec bloquant documenté |
| US11 | Coolify : préproduction puis mise en service autorisée | sauvegarde restaurée, test de santé, charge contrôlée, rollback vérifié, aucune perte des données |

## Relais salle blanche — DeepSeek REA

Pour une fonction concurrente dont le code n'est pas réutilisable : rédiger une spécification de comportement observable (entrées, états, sorties, erreurs, permissions, performances et critères de réussite). Ne pas transmettre de code, prompts internes, assets, secrets ou données non autorisés au développeur chargé de l'implémentation indépendante. Le développeur produit son propre code et ses propres tests à partir de cette spécification et des contrats SKLUBOT. Consigner provenance, licences, dépendances et preuve de non-réutilisation incompatible ; ne pas présenter cette procédure comme une garantie juridique. Ne jamais contourner des contrôles d'accès ou des restrictions techniques pour récupérer des sources. Respecter AGENTS.md et la règle de données privées SKLUBS (aucune collecte Deep Scanner ni contribution mémoire collective).

Ne pas demander à DeepSeek de reconstruire les modules déjà présents sans audit du delta. Priorité P0 : US01, US02, US05, US06, US07 et US10 ; P1 : US03, US04, US08, US09 ; US11 uniquement après réception. Chaque lot doit fournir SHA, fichiers, commandes exécutées, sorties de tests, limitations et preuve réelle. Ne pas annoncer la finalité avant que les critères soient remplis. Aucune nouvelle dépense ni fusion main dans cette tranche.
