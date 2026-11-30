# Rapport final de qualification

Ce rapport se remplit **à chaque version candidate**. Il ne contient que des faits prouvés (fichier, test, mesure,
date) ; ce qui n'est pas prouvé est écrit « inconnu » ou « non ». Il s'appuie sur [RECETTE.md](RECETTE.md),
[ETAT.md](ETAT.md) et [EXPLOITATION.md](EXPLOITATION.md).

## Format du verdict

Un seul des trois, avec ses raisons :

| Verdict | Il faut, au minimum |
|---|---|
| **PRÊT POUR LE PÉRIMÈTRE ANNONCÉ** | toutes les fonctions annoncées à ①②③④⑤ « oui » (ou « s.o. »), ⑥ « oui » sur la production ; aucun défaut critique ou majeur ouvert ; sauvegarde de production restaurée par l'exercice ; alertes branchées ; capacité de l'objectif (20 personnes) mesurée avec un usage réaliste |
| **PRÊT POUR UN PILOTE LIMITÉ** | la version en production est **connue** ; les fonctions du pilote ont ①②⑤ « oui » et ③ « oui » ; aucun défaut **critique** ouvert dans ce que le pilote utilise ; sauvegarde de production prouvée et restaurée ; une alerte arrive quand le serveur tombe ; les limites sont écrites et dites aux personnes du pilote |
| **NON PRÊT** | sinon |

## Verdict du 30/11/2026

### NON PRÊT

Raisons (chacune prouvée dans les pages citées) :

1. **On ne sait pas quelle version tourne en production.** `/api/health` en ligne ne donne ni version ni commit
   ([ETAT.md](ETAT.md#version)) : aucune fonction ne peut être dite « vérifiée après déploiement ».
2. **Un défaut critique est ouvert pour l'objectif de 20 personnes** : avec des routines toutes les 15 minutes ou
   toutes les heures, le serveur se bloque jusqu'à 62 s et répond en 10 à 158 s (D-01, en cours de correction ;
   [../CAPACITE.md](../CAPACITE.md)).
3. **Aucune sauvegarde de production n'est prouvée**, et `/api/health` dit `ok` même sans aucune sauvegarde (D-12).
4. **Aucune alerte ne sort du serveur** (B-05) : une panne passerait inaperçue.
5. **Aucun service réel n'a été essayé** : modèles par clé, canaux, e-mail, Google, images, voix, Paddle — toutes les
   colonnes ④ sont « non » ou « inconnu » ([RECETTE.md](RECETTE.md#matrice)).
6. **La CI de `main` est rouge** (test de double authentification) et `main` n'est pas protégée (D-11).
7. **Promesses à ne pas faire tant que c'est vrai** : il n'existe **aucun abonnement payant automatique** (seul le
   paiement noté à la main par l'opérateur existe, PAY-2) ; l'**APK proposé au téléchargement n'est pas l'appli testée**
   (D-09) ; **pas d'appli iPhone** construite ni essayée (DIS-5) ; applis de bureau **non signées** (D-16).

### Ce qui permettrait un « PILOTE LIMITÉ » (quelques personnes de confiance, web seulement, routines quotidiennes)

| Condition | Contrôle |
|---|---|
| D-01 à D-08 corrigés, CI verte, `npm run load -- --scenario soak --minutes 45` : 20 personnes, réponse p95 < 3 s | rapport ajouté à [../CAPACITE.md](../CAPACITE.md) |
| Branche fusionnée, Coolify réglé (B-06), `npm run release:check -- https://sklubot.sklubs.fr` vert | sortie de la commande, commit noté ici |
| Sauvegarde de production avec copie hors du serveur (B-08), `deploy/restore-drill.sh` vert sur la vraie archive | rapport `restore-drill-dernier.txt` daté |
| Une alerte reçue quand le service est arrêté une minute (B-05) | date et canal notés ici |
| Le modèle utilisé par le pilote essayé avec sa vraie clé ou son abonnement (CNV-6 ou CNV-8 à ④ « oui ») | ligne remplie dans [../RECETTE.md](../RECETTE.md) § 3 |

## 1. Version

| | |
|---|---|
| Version candidate | branche `claude/trusting-knuth-awqogb`, `a78dd62` (30/11/2026) — `0.1.0` |
| `main` | `df07d43` (CI rouge) |
| En production | inconnue (antérieure à `7739621`) |
| Schéma de base | 29 migrations |

## 2. Corrections incluses

| Correction | Commit | Preuve |
|---|---|---|
| Version traçable dans `/api/health`, `release:check`, CI sans test sauté | `7739621` | `server/test/buildinfo.test.ts`, `scripts/release-check.test.mjs` |
| Commandes « / » et listes de choix plus sûres | `cc9d8f6`, `aa81e53`, `f87f14b` | CI verte sur `f06658c` |
| Suite de charge et rapport de capacité | `f06658c` | [../CAPACITE.md](../CAPACITE.md) |
| CI de bureau et Android plus stricte | `a78dd62` | CI en cours à la rédaction |
| Défauts de charge D-01 à D-08 | **en cours** (autre session) | à compléter |

## 3. Tests automatiques

| Suite | Résultat | Preuve |
|---|---|---|
| `ci / server` (types, tailles, 7 langues, liens des docs, build, tests web avec navigateur, tests serveur avec Docker, sauvegarde et restauration, image de production) | vert sur `f06658c` | run 46403398970 |
| `ci / web-browser` (galerie à 4 largeurs, accessibilité) | vert sur `f06658c` | run 46403398970 |
| `ci / mobile` | vert sur `f06658c` | run 46403398970 |
| `android / emulator` (mode démo, sans son, clé de débogage) | vert sur `f06658c` | run 46403407132 |
| `desktop` (applis de bureau) | dernier passage vert le 18/11/2026 (`0b0d930`) : **pas lancé sur ce code** | historique du workflow |
| `ci` sur `main` | **rouge** (1 test sur 1 977) | run 46384265346 |
| `npm run check:docs` | vert le 30/11/2026 avec ce dossier | commande locale |

## 4. Parcours essayés

| Parcours | Résultat | Date |
|---|---|---|
| Sauvegarde serveur en marche → perte → restauration dans une installation vide → connexion, coffre, pages, fichiers, ordinateurs | **réussi**, tout identique | 30/11/2026 ([EXPLOITATION.md](EXPLOITATION.md#5-exercice-de-restauration-fait-le-30112026)) |
| Mise à jour v28 → v29 et v0 → v29 sur des données ; retour arrière naïf refusé ; retour par la copie d'avant migration (avec perte attendue) | **réussi** | 30/11/2026 ([EXPLOITATION.md](EXPLOITATION.md#6-migrations-et-retour-arrière)) |
| Discussion, pages, routines, ordinateurs sous charge (modèle de démonstration) | mesuré : voir § 5 | 30/11/2026 |
| Services réels (§ 3 de [../RECETTE.md](../RECETTE.md)) | **aucun** | — |
| Vrais téléphones (Android, iPhone), applis de bureau installées | **aucun** consigné | — |

## 5. Capacité

Source : [../CAPACITE.md](../CAPACITE.md) (30/11/2026, machine de test 4 processeurs, 16 Go, modèle de démonstration).

- 20 à 25 personnes qui discutent : réponse complète en 2,1 s (95 %) — **oui**.
- 20 personnes avec une routine toutes les 15 min : blocages de 18 à 62 s, réponses en 10 à 158 s — **non** (D-01).
- 20 personnes avec des routines quotidiennes, 4 ordinateurs allumés, 45 min : 2,3 s (95 %), aucune erreur — **oui**.
- Endurance 12 h : **pas faite** (B-07). Vrais modèles, vrai réseau, HTTPS : **pas mesurés**.

## 6. Restauration et retour arrière

- Exercice réel du 30/11/2026 : sauvegarde de 23 Mo en 3,7 s ; remise en service en **3,5 s** ; 326 tables, 20/20
  fichiers, 2/2 ordinateurs, 6/6 secrets, 3/3 connexions identiques ; archive abîmée refusée sans dégât.
- Perte possible (RPO) : **24 h** avec une sauvegarde par nuit ; alerte seulement après 26 h.
- Retour arrière après une migration : l'ancien code refuse la base migrée ; revenir = remettre la base d'avant et
  **perdre** ce qui a été écrit depuis.
- Non fait : `deploy/restore-drill.sh` sur une vraie archive de production ; sauvegarde S3 réelle.

## 7. Défauts, limites, dépendances

Liste complète : [RECETTE.md](RECETTE.md#défauts-connus) (D-01 à D-16) et [ETAT.md](ETAT.md#blocages-qui-demandent-le-propriétaire)
(B-01 à B-11). Les plus graves : D-01 (routines fréquentes), D-10 (version en ligne inconnue), D-12 (santé `ok` sans
sauvegarde), D-09 (APK distribué ≠ appli testée), D-13 (`restore.sh` efface trop), D-11 (CI de `main` rouge).

## 8. Liens

- [RECETTE.md](RECETTE.md) — la matrice fonction par fonction et les défauts
- [ETAT.md](ETAT.md) — version, décisions, blocages, prochaine action
- [EXPLOITATION.md](EXPLOITATION.md) — mise en ligne, santé, alertes, sauvegarde, incidents, retour arrière
- [../RECETTE.md](../RECETTE.md) — la liste à suivre à chaque mise en ligne
- [../CAPACITE.md](../CAPACITE.md), [../SAUVEGARDE.md](../SAUVEGARDE.md), [../DEPLOIEMENT.md](../DEPLOIEMENT.md)
- Scripts de l'exercice : `scripts/release/restore-drill-local.sh`, `scripts/release/migration-drill.sh`,
  `scripts/release/drill-data.mjs`, `scripts/release/prepare-code.sh`
