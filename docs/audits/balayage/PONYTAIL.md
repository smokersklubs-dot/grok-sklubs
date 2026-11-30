# Balayage ligne par ligne : AUDIT-PONYTAIL (DietrichGebert/ponytail)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de Ponytail n'a pas été ouvert : tout vient de `AUDIT-PONYTAIL.md` et du code de Sklubot tel qu'il est aujourd'hui.

**Résumé.** J'ai relu une par une les **8 lignes** des tableaux marquées PARTIEL (4) ou MANQUANT (4), plus 2 points de la liste « À faire » qui n'ont pas de ligne PARTIEL/MANQUANT (n° 7 réglage de style, n° 8 graphique 30 jours ; leurs lignes sont « DIFFÉRENT »). Résultat sur ces **10 éléments** : **4 FAIT, 6 PARTIEL, 0 MANQUE, 0 ÉCARTÉ**. Les autres points « À faire » et les 4 « Écarts » sont couverts par ces lignes.

En clair : chaque fin de travail dit maintenant « ce que je n'ai pas vérifié / les risques », il existe une compétence « Code sobre », la relecture suit la grille « pas de cas concret, pas de constat », les bots notent leurs « raccourcis à revoir », et chaque bot a un style « plus simple / normal / me contredire ». Ce qui reste est à moitié fait : le coût en direct d'une routine, un graphique par bot, les compétences transmises aux aides, et un vrai banc d'essai sur plusieurs tâches.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Bandeau au-dessus de la saisie (l. 74) + à faire n° 3 | Voir pendant le travail ce que coûte la tâche en cours | Coût et durée sur la carte d'une tâche de fond, mis à jour pendant qu'elle tourne (`web/src/components/StepDetail.tsx:88` `TaskCostLine`, utilisé dans `RulesAndNudges.tsx:118`) ; coût d'un lot (`BatchCard.tsx`) ; coûts des routines dans le journal | Pas de coût en direct pour une **routine** en cours, ni sous une longue réponse du chat | oui | S |
| À faire n° 8 (ligne « Tableau », l. 75) | Graphique « coût et temps par bot sur 30 jours » | Graphique des dépenses du compte, une barre par jour sur 30 jours (`web/src/components/UsageChart.tsx`, Réglages → Consommation) | Pas de découpage par bot, pas de temps de travail | oui | S |
| `ponytail-subagent.js` (l. 63) + à faire n° 6 | Une aide (helper) hérite des compétences et règles de son bot | Les aides et tâches de fond héritent des consignes et des règles du bot parent (`server/src/agent/helperinherit.ts`, `agent/prompt.ts:110`) | Les **compétences** du bot parent ne sont pas transmises (rien sur `skill` dans `helperinherit.ts`) | peu | S |
| `ponytail-audit` (l. 43) | Contrôler tout un dépôt de code, pas seulement un changement | Carte du dépôt (`skills-library/carte-du-depot`), relecture d'un changement (`relecture-de-code`, `server/src/peerreview.ts`) | Pas de méthode « audit du dépôt entier » avec constats classés « à corriger d'abord » | non | M |
| `ponytail-map.js` (l. 64) + à faire n° 9 | Liste de ce qui existe déjà dans le code, jointe au contexte | `carte-du-depot` écrit une carte d'une page (dossiers, points d'entrée, règles) dans les notes du dépôt | Pas de liste automatique des fonctions existantes donnée au bot | non | M |
| `benchmarks/` (l. 82) + à faire n° 10 | Banc d'essai « avec / sans compétence » sur 10 tâches types | Essai « avec / sans » sur **une** demande, pour une compétence du bot ou de la bibliothèque (`server/src/skillhealthroutes.ts:22-23`, L134) | Pas de série de tâches types, pas de juge ni de note | peu | M |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Nom « Ponytail », logo, images, carte de partage | A-FAIRE § 4 : « Noms, logos, marques (… Ponytail …) — jamais dans un nom de compétence ni dans l'interface ». |
| Chiffres du banc d'essai du README | A-FAIRE § 4 : « Chiffres de banc d'essai annoncés (Ponytail, mem0) — non vérifiés : ne pas les citer ». |

(Ces lignes étaient déjà NON REPRIS dans l'audit : hors du compte ci-dessus.)

## 3. Fait

- `ponytail` (consigne principale) et écart n° 1 : fin de travail « ce que je n'ai pas pu vérifier ou les risques » → `server/src/agent/conversationrules.ts:27` (bloc « Method » de tous les bots) ; échelle « réutiliser d'abord, ne jamais couper la sécurité » → `server/skills-library/code-sobre`
- `ponytail-review` et écart n° 2 : grille et « pas de cas concret, pas de constat » → `server/skills-library/relecture-de-code/SKILL.md:39`, grille bogue / risque / charge / test manquant dans `server/src/peerreview.ts:17` ; tests `peer-review.test.ts`, `review-l77.test.ts`
- `ponytail-debt` et écart n° 3 : « raccourcis à revoir » → outil `shortcut_note` (`server/src/agent/caretools.ts:76`), liste `server/src/botcarework.ts` ; test `botcare.test.ts:115` (y compris « pas de moment pour revoir » signalé)
- À faire n° 7, style par bot (« Plus simple / Normal / Me contredire ») → `server/src/botstyle.ts`, ligne dans `agent/prompt.ts` ; test `loop-plus.test.ts`

## 4. Doutes

- Le coût en direct d'une routine : je n'ai pas trouvé de ligne de coût sur la carte d'une routine en cours, seulement dans le journal (`SpendSkillsFiles.tsx`). Il se peut qu'une routine lancée comme tâche de fond montre `TaskCostLine` ; non vérifié.
- Compétences des aides : les compétences du compte partagées entre coéquipiers (`sharedForPrompt`, `agent/prompt.ts:225`) arrivent peut-être aussi aux aides ; je n'ai pas suivi ce chemin jusqu'au bout.
