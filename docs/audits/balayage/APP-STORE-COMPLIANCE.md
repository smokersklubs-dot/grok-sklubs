# Balayage ligne par ligne : AUDIT-APP-STORE-COMPLIANCE (mjmirza/app-store-compliance)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'app-store-compliance n'a pas été ouvert : tout vient de `AUDIT-APP-STORE-COMPLIANCE.md` et des fichiers de Sklubot (`mobile/`, `server/`, `docs/BOUTIQUES.md`, `scripts/`).

**Résumé.** J'ai relu une par une les **24 lignes** des tableaux marquées PARTIEL (8) ou MANQUANT (16 ; l'en-tête de l'audit en annonce 17). Résultat : **9 FAIT, 11 PARTIEL, 3 MANQUE, 1 ÉCARTÉ**. J'ai aussi revérifié les deux « ce qui manque » des lignes FAIT C1 et C2 (surveiller le serveur de démo, recontrôler les permissions à chaque version) : les deux sont faits (`mobile/scripts/demo-watch.mjs`, `store-check.mjs --permissions`). Les 3 écarts du § 4 et les 8 points « À faire » du § 5 sont couverts ; le point 4 (statut de commerçant DSA, notes pour la relecture Apple, argumentaire Apple 4.2, « ne jamais renvoyer la même version ») reste **ouvert pour l'appli Sklubot elle-même**.

En clair : pour publier l'appli Sklubot, presque tout est en place : bouton « Signaler cette réponse » (web et mobile), manifeste de confidentialité Apple, questions d'âge Apple, contrôle avant envoi `npm run store:check`, captures sans l'écran de connexion, veille des règles des boutiques, contrôleur de liens des docs, et une compétence « Préparer la publication d'une appli » pour les clients. Ce qui manque, ce sont surtout **quelques paragraphes à écrire dans `mobile/STORE.md`** (commerçant DSA, notes pour la relecture Apple, réponse à la règle 4.2, que faire après un refus) et des outils plus poussés pour les clients (fiche de préparation cochée, audit de la fiche, accessibilité d'une appli).

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| C11 et F25 (PARTIEL) | Un modèle de « notes pour la relecture » Apple | `mobile/STORE.md:93-99` dit de copier la colonne « Pourquoi » des permissions dans ces notes ; compte de démo cité (`STORE.md` § iPhone) | Pas de modèle prêt à coller (compte de démo, adresse du serveur, où trouver chaque fonction, permissions) | oui | S |
| C12 (PARTIEL) | Règles européennes : dire qu'on parle à une IA, accessibilité, statut de « commerçant » | Les bots sont présentés comme des IA ; la compétence client rappelle les règles locales (`publier-une-appli` § 3) | Le statut de commerçant DSA (nom, adresse, contact à déclarer dans les boutiques) n'est écrit ni dans `STORE.md` ni dans `docs/BOUTIQUES.md` ; accessibilité de l'appli non auditée | oui | S |
| C13 (PARTIEL) | Expliquer à Apple pourquoi l'appli a besoin d'un serveur (règle 4.2) | Fiche : « Il te faut un serveur Sklubot » ; serveur de démo surveillé | Pas d'argumentaire écrit contre un refus « appli trop mince » (grep `4.2` vide dans `STORE.md` et `BOUTIQUES.md`) | oui | S |
| F2 (PARTIEL) | Un contrôle qui reconnaît le type de projet du client et dit « non vérifié » s'il ne trouve rien | La compétence dit « ce que tu n'as pas pu vérifier est dit comme tel, jamais compté comme bon » (`publier-une-appli` § 5) | Pas d'outil de contrôle pour les projets des clients (Xcode, Flutter, Capacitor…) : seulement la lecture par le bot | peu | M |
| F4 (PARTIEL) | Une fiche de préparation cochée par la personne | La compétence pose les questions humaines et les met dans le rapport (§ 3) | Pas de fichier gardé et relu d'une version à l'autre | peu | S |
| F5 (PARTIEL) | Relire la fiche de boutique (textes) | Limites de caractères pour Sklubot (`mobile/scripts/store-listing.mjs`, test `store-listing.test.mjs`) | Pas de recherche des mentions d'autres plateformes, fonctions futures, prix ou classements ; pas de propositions de corrections ; rien pour la fiche d'un client | peu | S |
| F7 (PARTIEL) | Un verdict « prêt / bloqué / incomplet » | `store:check` : OK / ATTENTION / ÉCHEC, code 1 s'il reste un ÉCHEC ; la compétence : « prête » / « bloquée » / « non vérifié » | Pas de code distinct « incomplet » (contrôle qui n'a pas pu tourner) dans `store:check` | non | S |
| F13 (PARTIEL) | Chaque règle citée doit venir d'une source officielle | Citations vérifiées mot pour mot dans la recherche (`researchevidence.ts`) ; la compétence demande les pages officielles d'Apple et Google | Pas de liste d'adresses « sources officielles » pour les sujets juridiques et réglementaires | peu | S |
| F20 (PARTIEL) | Après un refus : ne jamais renvoyer la même version | Écrit dans la compétence client (`publier-une-appli` § 6) | Pas pour l'appli Sklubot : `docs/BOUTIQUES.md:140` dit seulement « on corrige et on renvoie » ; pas de section « Si Google / Apple refuse » dans `STORE.md` | oui | S |
| F22 (PARTIEL) | Fiches par type d'appli (jeu, santé, finance, enfants…) | La compétence demande le type d'appli (§ 1) | Pas de règles particulières par type | peu | S |
| F8 (MANQUE) | Audit d'accessibilité d'une appli mobile | Compétence `accessibilite-mesuree`, mais pour des pages web | Rien pour une appli (tailles de police, étiquettes, contrastes des écrans) | peu | S |
| F14 (MANQUE) | Déroger à un contrôle par écrit, avec une raison | Rien trouvé (grep `waiver`, `dérogation`) | Tout | non | S |
| F15 (MANQUE) | Cas de référence pour noter la compétence | Rien pour `publier-une-appli` | Tout | non | M |

## 2. Écarté exprès

| Item | Raison |
|---|---|
| F11 — 111 échéances réglementaires datées | A-FAIRE § 4 : « Version actuelle d'app-store-compliance (2.x) — Licence OpenRoots non libre ; seule la version MIT/CC BY d'avant le 24/08/2026 serait réutilisable. » L'audit dit que ces données sont sous ORA. Une liste écrite par nous reste possible. |

## 3. Fait

- C6 captures sans l'écran de connexion en premier → `mobile/scripts/store-shots.mjs` (part de `01-bots.png`), `mobile/store/shots/<langue>/` ; contrôlé par `store-listing.mjs`.
- C8 « Signaler cette réponse » → `server/src/reports.ts`, `web/src/components/ReportMessage.tsx`, `mobile/src/components/ReportSheet.tsx` ; tests `server/test/message-reports.test.ts`, `mobile/__tests__/report.test.ts`.
- C9 questions d'âge Apple → `mobile/STORE.md` § « Classification par âge (App Store) ».
- C10 et F9 manifeste de confidentialité Apple (créé et vérifié) → `mobile/store/privacy-manifest.json`, `store/PrivacyInfo.xcprivacy`, `app.config.ts:79`, `scripts/store-check.mjs`.
- C15 contrôle avant envoi → `mobile/scripts/store-check.mjs` (`npm run store:check`), test `store-check.test.mjs` ; étape écrite dans `docs/BOUTIQUES.md`.
- F1 compétence client → `server/skills-library/publier-une-appli/` (depuis le commit MIT/CC BY du 12/08/2026).
- F10 veille des règles des boutiques → `mobile/scripts/store-rules-watch.mjs` (`npm run store:rules`), `mobile/store/rules-watch.json`.
- F16 contrôleur des docs → `scripts/check-docs-links.mjs` (`npm run check:docs`), test `scripts/check-docs-links.test.mjs`.
- (C1) surveillance du serveur de démo → `mobile/scripts/demo-watch.mjs`, test `demo-watch.test.mjs`.

## 4. Doutes

- Les tests et les scripts n'ont pas été lancés.
- F10 : le script de veille existe, mais il faut le lancer soi-même ou par une tâche planifiée ; je n'ai pas trouvé de tâche déjà réglée.
- C15 : `store:check` n'est pas branché pour bloquer `eas submit` tout seul : c'est une étape à lancer à la main (écrite dans `docs/BOUTIQUES.md`). Compté fait parce que c'était la demande de l'audit.
- La conformité réelle (règle Google Play sur le contenu IA, ORA 2.3) n'a pas été relue à la source. Ce n'est pas un avis juridique.
