# Plan vers 100 % — SKLUBOT V1.0

Point de départ : audit du 17/12 au soir, environ 53 %. Le code couvre environ 90 % du périmètre, les preuves réelles environ 20 %.

**100 % veut dire :** produit en production sur le dernier `main`, recettes réelles passées, paiement prouvé, applications signées et publiées, pilote réussi, lancement signé par le propriétaire.

## Suivi (17/12, 19 h)
| Étape | État | Preuve |
|---|---|---|
| 0.5 Tri des PR | FAIT | #332 et #333 fusionnées, #309 fermée (déjà dans `main`). #312 laissée en brouillon : conflits, nouvelle disposition hors gel. |
| 2.2 Moniteur externe | FAIT | `health-monitor.yml` (#337). Alerte prouvée : issue #338 ouverte automatiquement sur une adresse volontairement fausse (exécution 50125793166), puis fermée. Contrôle réel de la production réussi (50125834633). |
| 2.3 Contrôle externe | PARTIEL | TLS 1.1 refusé, HSTS, CSP, X-Frame-Options et nosniff présents en production et en préprod. Corrigé : derrière Cloudflare, les limites par adresse comptaient le relais Cloudflare au lieu du visiteur (#336). Redirection HTTP → HTTPS ajoutée le 17/12 : règle Cloudflare « Sklubot HTTP vers HTTPS (prod et preprod) », limitée à `sklubot*.sklubs.fr`. Vérifié : `http://sklubot.sklubs.fr/tarifs?x=1` et la préprod répondent 301 vers HTTPS en gardant les paramètres. Reste : l'admin Coolify est publique (la protéger par Cloudflare Access ou une liste d'adresses). |
| 6.x Builds sur `main` | FAIT (non signés) | Android (push), iOS (exécution 50116111073), ordinateur Windows, macOS et Linux (50116117793), tous réussis. |
| 7.2 Registre G01-G07 | FAIT | [REGISTRE-PREUVES.md](REGISTRE-PREUVES.md) |
| 0.2 Déploiement production | FAIT | `/api/health` : commit `6df1ad86`, construit le 17/12 à 19:15 UTC, après une CI de `main` verte. L'accueil, `/tarifs`, `/cgu` et `/confidentialite` répondent 200, et `/api/auth/me` répond 401 sans session. Cause du retard : le champ « Commit SHA » du service était figé sur `b8594f3d` ; il est maintenant sur `6df1ad86`. À chaque déploiement, mettre le commit voulu dans ce champ, ou revenir à `HEAD` pour suivre `main`. |
| 0.3 Préprod | RESTE | La préprod (`45596d3e`) n'est pas un service de ce Coolify. Elle est à aligner là où elle est hébergée. |
| 3.4 Bloc Agent direct | ATTEND 1.4 | Le bloc Agent s'exécute déjà par « Préparer un chantier ». |

Chaque étape a un responsable et une preuve. Une étape n'est faite que lorsque sa preuve existe.
- **Claude** : code, tests, déploiement une fois l'accès donné, rapports.
- **Toi** : décisions, comptes, paiements, connexions, appareils physiques.

Ce qui est hors de nos mains (délais de validation des boutiques, certificats) peut prendre plusieurs jours après que tout le reste est fini.

## Phase 0 — Mettre en ligne ce qui est fait (ce soir)
| # | Étape | Qui | Preuve |
|---|---|---|---|
| 0.1 | Se connecter à Coolify (coolify.sklubs.fr) dans le navigateur de l'app | Toi | Tableau de bord visible |
| 0.2 | Déployer `main` en production | Claude | `/api/health` donne le commit de `main` |
| 0.3 | Déployer le même commit en préprod | Claude | `/api/health` préprod identique |
| 0.4 | Geler `main` : seules les corrections de recette entrent | Toi (décision) | Règle notée dans AGENTS.md |
| 0.5 | Trier les PR ouvertes : #332, #333 (à relire), #312 (brouillon), #309 (à fermer, déjà dans `main`) | Claude, accord pour fusionner : toi | Plus aucune PR ouverte sans décision |

## Phase 1 — Décisions (une séance, toi)
| # | Décision | Débloque |
|---|---|---|
| 1.1 | Grille tarifaire, plans, abonnements vendus en V1 ou non | Paddle, boutiques |
| 1.2 | Nom commercial et domaine | TLS, boutiques, emails |
| 1.3 | Comptes : Google Play (25 $), Apple Developer (99 $/an), Expo, Paddle sandbox puis live, jeton Cloudflare R2 dédié, certificats de signature Windows et Apple Developer ID | Phases 4 et 6 |
| 1.4 | Bloc Agent du Workflow Studio : oui ou non, et plafond de coût par exécution | 3.4 |
| 1.5 | Ancienne appli `android/` WebView et extension navigateur : garder ou retirer | Phase 6 |
| 1.6 | Clé de données dédiée (DATA_KEYS) en production : oui ou non | 2.1 |
| 1.7 | Budget de la campagne avec un vrai modèle et de la comparaison avec Grok Bot | Phase 5 |
| 1.8 | Qwen sur Contabo et matériel CM07 : dans la V1 ou reportés | 7.1 |

## Phase 2 — Exploitation (Claude, accès VPS et Coolify)
| # | Étape | Preuve |
|---|---|---|
| 2.1 | Sauvegarde planifiée avec copie hors serveur ; restauration sur un serveur isolé avec mesure RPO/RTO | Rapport de restauration serveur |
| 2.2 | Moniteur externe sur `/api/health` | Alerte reçue lors d'une panne provoquée en préprod |
| 2.3 | TLS strict, WAF, limites de débit, admin Coolify protégé | Rapport de contrôle |
| 2.4 | Rollback réel testé (version précédente puis retour) | Deux `/api/health` successifs |
| 2.5 | Test de charge et endurance 12 h en préprod | Rapport de charge |

## Phase 3 — Recettes produit en préprod
| # | Étape | Qui | Preuve |
|---|---|---|---|
| 3.1 | Créer le compte de recette (SKLUBOT_SETUP_CODE) | Toi | Connexion réussie |
| 3.2 | Recettes Social Studio, Canvix et Workflow Studio, avec données fictives | Claude | Rapport avec captures |
| 3.3 | Paddle sandbox : achat de crédits, remboursement, abonnement, renouvellement, annulation | Claude, compte Paddle : toi | Webhooks reçus et soldes justes |
| 3.4 | Bloc Agent du Workflow (si 1.4 = oui) : code et tests | Claude | CI verte et essai en préprod |
| 3.5 | Workflow WF08 : vrai connecteur OAuth en préprod | Claude, connexion : toi | Exécution réussie |

## Phase 4 — Compagnons
| # | Étape | Qui | Preuve |
|---|---|---|---|
| 4.1 | Envoyer les 40 archives dans R2 avec relecture SHA | Claude (jeton 1.3) | Reçu 40/40 |
| 4.2 | Jeton de lecture côté serveur ; 177 compagnons animés en production | Claude | Contrôle automatique des 177 |
| 4.3 | Validation artistique, dont le cas ninja_poof | Toi | Liste validée |

## Phase 5 — Intelligence
| # | Étape | Qui | Preuve |
|---|---|---|---|
| 5.1 | Campagne complète B01-B12 et C01-C09 avec un vrai modèle | Claude | Rapport et seuils atteints |
| 5.2 | Comparaison avec Grok Bot sur les mêmes missions | Claude | Tableau comparatif |

## Phase 6 — Distribution
| # | Étape | Qui | Preuve |
|---|---|---|---|
| 6.1 | Android : AAB signé et test interne Play | Claude, compte Play : toi | Build installé sur un Samsung |
| 6.2 | iOS : TestFlight | Claude, compte Apple : toi | Build installé sur un iPhone |
| 6.3 | Ordinateur : builds signés Windows et macOS, test Linux | Claude, certificats : toi | Installation sans alerte sur chaque système |
| 6.4 | Fiches des boutiques, politique de paiement par plateforme, pages légales au nouveau nom | Claude, validation : toi | Fiches soumises |
| 6.5 | Validation des boutiques | Apple, Google | Applications publiées |

## Phase 7 — Réception
| # | Étape | Qui | Preuve |
|---|---|---|---|
| 7.1 | Qwen sur Contabo et matériel CM07, si 1.8 les garde dans la V1 | Claude | Vraie réponse et inventaire |
| 7.2 | Registre de preuves G01 à G07 à jour | Claude | Registre |
| 7.3 | Pilote limité avec quelques comptes réels | Toi et Claude | Rapport du pilote |
| 7.4 | Décision de lancement signée | Toi | Document signé |

## Avancement attendu
| Après la phase | Avancement |
|---|---|
| 0 | ~55 % |
| 1 et 2 | ~65 % |
| 3 | ~75 % |
| 4 et 5 | ~85 % |
| 6 | ~95 % |
| 7 | 100 % |
