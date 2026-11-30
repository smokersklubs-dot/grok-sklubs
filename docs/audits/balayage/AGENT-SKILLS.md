# Balayage ligne par ligne : AUDIT-AGENT-SKILLS (addyosmani/agent-skills)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'agent-skills n'a pas été ouvert : tout vient de `AUDIT-AGENT-SKILLS.md` et du code de Sklubot tel qu'il est aujourd'hui.

**Résumé.** J'ai relu une par une les **27 lignes** marquées PARTIEL ou MANQUANT (16 PARTIEL, 10 MANQUANT, plus la liste `performance-checklist.md` sans statut mais sans équivalent). Résultat : **22 FAIT, 3 PARTIEL, 0 MANQUE, 2 ÉCARTÉ**. Les 12 points « À faire » et les 4 « Écarts » sont couverts par ces lignes, sauf le point 9 (import d'une compétence de plus de 20 000 caractères) : il est **fait** (`splitLongSkill`, `server/src/skillsgithub.ts:261`, `:300`).

En clair : ce pack, très « développeur », est presque entièrement repris en mots à nous : « Clarifier avant d'agir » (hypothèse + confiance, jamais en routine), « Mon idée tient-elle ? », « Cahier des charges », TDD et débogage, relecture de code, audit Lighthouse + axe des pages, erreurs de la console, plans de chantier avec dépendances, alerte « compétence presque identique ». Ce qui reste : faire relire par une aide neuve avant une affirmation risquée, un vrai « tour de table » à avis indépendants avec une décision, et une « barre de qualité » écrite qu'on surveille.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| `doubt-driven-development` (l. 42) | Avant une action sans retour ou une affirmation qu'on ne peut pas vérifier (« c'est sûr »), la faire relire par une aide neuve | Deux relecteurs indépendants avant un envoi public (`verifier-avant-de-livrer/SKILL.md:23`) ; accord avant l'irréversible (`methode-de-travail` § 4) | Aucune règle ni mécanisme qui fait relire **avant** une action risquée ou une affirmation non vérifiable | peu | S |
| Commande `ship` (l. 95) et écart n° 3 | Plusieurs bots donnent leur avis sans voir les autres, puis une synthèse « on lance / on ne lance pas » | « Tour de table » d'un groupe (`server/src/agent/roundtable.ts`) : chacun répond une fois, mais **voit** les réponses d'avant ; « Conseil à trois voix » fait des avis indépendants, mais par des aides du même bot | Dans un groupe : pas d'avis cachés les uns aux autres, pas de synthèse go / no-go par un bot | oui | M |
| Commande `constraints` (l. 98) et `constraint-driven-development` | Écrire la barre de qualité (chiffres) et voir si un bot la baisse | Consigne « Never lower the bar or quietly change what was asked » (`server/src/agent/conversationrules.ts:24`) | Pas de fichier de contraintes écrit avec le propriétaire ; aucun signalement quand un bot baisse un chiffre ou désactive un test | peu | M |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| `documentation-and-adrs` (l. 72) | A-FAIRE § 4 : « la plupart d'agent-skills » (public développeur). Le manuel « Rédiger une note de décision » (`manuel.md:42`) couvre la partie utile. |
| Cache « SDD » (l. 118) | A-FAIRE § 4 : « la plupart d'agent-skills » (script de développeur) ; la recherche a déjà son propre cache (`fresh` de `search_web`). |

## 3. Fait

- `interview-me` (hypothèse + confiance, une question, arrêt, jamais en routine) → `skills-library/clarifier-avant-d-agir/SKILL.md:3`, `:18`
- `idea-refine` → `skills-library/idee-tient-elle` (test `skills-library.test.ts`)
- `spec-driven-development`, commande `spec` → `skills-library/cahier-des-charges` (lancée par `/skill`)
- `planning-and-task-breakdown`, commande `planning` → chantiers : plan avec liens entre tâches (`server/src/chantierplanner.ts`, `chantiers.ts`, `PlanEdge`), test `chantier.test.ts`
- `test-driven-development`, `debugging-and-error-recovery` → `skills-library/tdd-et-debogage`
- `constraint-driven-development` (l'idée « ne pas baisser la barre en silence ») → `agent/conversationrules.ts:24`
- `code-review-and-quality`, persona `code-reviewer` → grille bogue / risque / charge / test manquant (`server/src/peerreview.ts:17`, `peerreviewtypes.ts`), `skills-library/relecture-de-code`, tests `peer-review.test.ts`, `review-l77.test.ts`
- `accessibility-engineering`, `accessibility-checklist.md`, commande `a11y` → `skills-library/accessibilite-mesuree` + `page_audit` (Lighthouse + axe, `server/src/agent/tools-pageaudit.ts`)
- `browser-testing-with-devtools` → `server/src/browser-devtools.ts` (console, requêtes échouées), `pagecheck.ts`
- `performance-optimization`, persona `web-performance-auditor`, commande `webperf`, `performance-checklist.md` → `page_audit` (score performance) + `skills-library/seo-methode-et-audit` (vitesse)
- `shipping-and-launch` → `skills-library/verifier-avant-de-livrer` (liste « avant de lancer »)
- persona `accessibility-auditor` → modèle d'équipe `server/templates/controle-qualite-pages.md`
- Évaluations de déclenchement (alerte « presque identique ») → `server/src/skillhealth.ts:150` `nearDuplicates`, `agent/skilltools.ts:43`, test `skill-health.test.ts`
- À faire n° 9 (compétence trop longue découpée) → `server/src/skillsgithub.ts:261`, `:300`
- À faire n° 12 (famille « Développeur ») → `tdd-et-debogage`, `code-sobre`, `relecture-de-code`, `carte-du-depot`

## 4. Doutes

- Écart n° 1 : la compétence « Clarifier avant d'agir » dit « jamais en routine », mais je n'ai pas trouvé dans `agent/loop.ts` un blocage de `ask_user` pendant une routine (seule la surveillance du tour sait qu'il est sans témoin, `loop.ts:566`). C'est donc une consigne, pas une garantie du code.
- Évaluations du dépôt (niveau 2) : seule l'alerte « presque identique » a été reprise ; le contrôle « pour telle phrase, la bonne compétence sort en tête » n'existe pas. Compté FAIT parce que l'idée retenue par l'audit était l'alerte.
- Les compétences sont vérifiées sur leur texte, pas sur le comportement d'un bot (aucun test lancé).
