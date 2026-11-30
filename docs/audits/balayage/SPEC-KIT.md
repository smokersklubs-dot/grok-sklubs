# Balayage ligne par ligne : AUDIT-SPEC-KIT (github/spec-kit)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de Spec Kit n'a pas été ouvert : tout vient de `AUDIT-SPEC-KIT.md` et du code de Sklubot.

**Résumé.** J'ai relu une par une les **17 lignes** du tableau des mécanismes marquées PARTIEL (10) ou MANQUANT (7). Résultat : **12 FAIT, 4 PARTIEL, 0 MANQUE, 1 ÉCARTÉ**. Les 6 compétences « ADAPTER » du second tableau sont toutes faites (voir § 3). Les 3 écarts et les 10 points « À faire » sont couverts par ces lignes ; seul le point 7 (« étape qui attend ton accord » au milieu d'un objectif) reste en partie ouvert.

En clair : la méthode de Spec Kit est entrée dans Sklubot sous forme de compétences écrites pour un patron (« Cahier des charges », « Clarifier avant d'agir », « Mon idée tient-elle ? », « Vérifier avant de livrer ») et de vraies fonctions : un objectif a maintenant 3 à 7 critères de réussite et ne se ferme qu'avec une preuve par critère et ton « Valider » ; le « Chantier » fait un plan approuvé, des tâches avec dépendances et parallélisme, et des vérifications ; une routine peut demander des valeurs au lancement ; ton compte a un catalogue privé de compétences. Il reste surtout : arrêter un travail **entre deux étapes** pour que tu valides le livrable de l'étape 1, et un vrai enchaînement « si… alors… » que tu décris toi-même.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Workflows : moteur déclaratif (PARTIEL) | Enchaîner « étape 1 → validation → étape 2 → si… alors… » | Routines enchaînées (« seulement si elle a réussi » / « dans tous les cas ») et déclencheurs sur événements (`server/src/automations.ts`) ; Chantier : schéma de tâches avec dépendances, vérifications, réparations (`chantierrunner.ts`, test `chantier.test.ts`) | Pas de condition sur le **contenu** d'un résultat (« si le devis dépasse 1 000 € alors… »), pas de boucle « refaire tant que », pas d'enchaînement que tu écris toi-même avec des étapes de validation | oui | L |
| Workflows : porte de validation entre deux étapes (PARTIEL) | Le bot s'arrête pour que tu approuves le livrable de l'étape 1 avant l'étape 2 | Plan du Chantier à approuver avant de lancer (`chantierplanner.ts`) ; fin d'un objectif à critères : « attend ton accord » puis « Valider » ou « Reprendre » (`agent/goalcriteria.ts`) ; accords sur les actions | Pas de porte **au milieu** d'un objectif ou d'un chantier (point 7 de l'audit) : on valide le plan au début et le résultat à la fin, pas chaque étape | oui | M |
| Préréglages : couche pour toute une organisation (PARTIEL) | Remplacer une méthode de base pour tous les bots d'un coup | Compétences partagées avec portée (tous les bots, sections, exclusions) ; catalogue privé du compte (`skillcatalog.ts`) ; modèles d'équipe | Pas de « couche » qui remplace une compétence de la bibliothèque pour tous les bots à la fois, avec un ordre de priorité clair | peu | M |
| Préréglages : inventaire « d'où vient cette compétence ? » (PARTIEL) | Savoir quelle source fournit une compétence et laquelle gagne | Une compétence installée retient sa source et sa version, puce « Mettre à jour » (`skillcatalog.ts` en-tête, `SkillHealth.tsx:34`) ; la compétence du bot gagne sur la partagée de même nom | Pas d'écran d'inventaire qui liste, pour chaque compétence d'un bot, sa couche (bibliothèque, catalogue, import, apprise) et ce qu'elle remplace | non | S |

## 2. Écarté exprès

| Item | Raison |
|---|---|
| Catalogues : recherche dans les catalogues communautaires | A-FAIRE § 4 : « Catalogues communautaires de Spec Kit — Non audités par leur propre auteur. » (l'audit disait déjà « c'est voulu ») |

## 3. Fait

- Spécification sans technique (récits par priorité, critères mesurables, hors périmètre, questions ouvertes) → compétence `server/skills-library/cahier-des-charges/` (§ 1-2).
- Marques « à clarifier » visibles → section « Questions ouvertes » du cahier ; questions ouvertes sur la carte d'une création (`server/src/agent/creationtypes.ts`, `creationplus.ts`).
- Clarification (une question à la fois, réponse conseillée, réponses gardées) → compétence `clarifier-avant-d-agir`.
- Plan séparé et approuvé → plan du Chantier (`server/src/chantierplanner.ts`, « Approuver et lancer ») ; doc `docs/CHANTIER.md`.
- Tâches ordonnées par dépendances, en parallèle → schéma du Chantier (`chantierrunner.ts`), test `server/test/chantier.test.ts`.
- Analyse de cohérence plan / demande → `cahier-des-charges` § 3 « Relire le plan contre le cahier ».
- Convergence (cocher chaque critère avec sa preuve) → `server/src/agent/goalcriteria.ts`, `agent/goals.ts:299-314` ; test `server/test/wave6-loop.test.ts`.
- Listes de contrôle pour un livrable → compétence `verifier-avant-de-livrer` § 1.
- Entrées demandées au lancement d'une routine → `server/src/clientshared/routineparams.ts`, `web/src/components/RoutineParams.tsx` ; test `server/test/routine-params-ical.test.ts`.
- Catalogue privé de compétences → `server/src/skillcatalog.ts` ; test `server/test/skill-health.test.ts`.
- Évaluer une idée (verdict go / à préciser / stop) → compétence `idee-tient-elle`.
- Corriger un bogue en 3 temps → `verifier-avant-de-livrer` § 5 « Réparer un livrable qui ne marche pas » ; pour le code : `tdd-et-debogage`.
- Les 6 compétences « ADAPTER » (`specify`, `clarify`, `analyze`, `checklist`, `converge`, `assess`) → les quatre compétences ci-dessus et `goalcriteria.ts`.

## 4. Doutes

- Les tests n'ont pas été lancés.
- Les compétences sont des procédures : je n'ai pas vérifié qu'un vrai bot les suit bien (l'audit le notait déjà : pas de test de bout en bout sur une demande floue).
- « Cahier validé en carte » : la compétence dit de le faire valider ; je n'ai pas trouvé de carte dédiée, le bot passe par une question ordinaire (`ask_user`). Compté fait pour la méthode.
- « Catalogue privé avec authentification » : le catalogue est celui du compte (session) ; il n'y a pas de catalogue partagé entre plusieurs comptes d'une même entreprise.
