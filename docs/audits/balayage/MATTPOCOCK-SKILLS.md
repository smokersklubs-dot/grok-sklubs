# Balayage ligne par ligne : AUDIT-MATTPOCOCK-SKILLS (mattpocock/skills)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le dépôt mattpocock/skills n'a pas été ouvert : tout vient de `AUDIT-MATTPOCOCK-SKILLS.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu les 23 lignes marquées PARTIEL (13) ou MANQUANT (9) — dont les 3 compétences d'écriture, comptées une par une —, les 3 lignes DIFFÉRENT qui demandaient une IDÉE (`handoff`, `wayfinder`, `wizard`), les 2 mécanismes qui demandaient une IDÉE (`disable-model-invocation`, `argument-hint`), et les 4 écarts du § « Écarts ». Soit **29 lignes : 20 FAIT, 7 PARTIEL, 0 MANQUE, 2 ÉCARTÉ**. Les 13 points du § « À faire » sont couverts par ces lignes.

En clair : presque tout ce qui servait à un non-développeur est dans Sklubot. Les compétences « Clarifier avant d'agir » (de `grilling`), « Professeur particulier » (de `teach`), « Questionnaire à envoyer », « Écrire un article avec toi » (des 3 `writing-*`), « Cahier des charges », « Tests d'abord et débogage » existent avec la licence MIT et la mention d'origine. Côté code : carte à plusieurs questions avec réponse conseillée, bouton « Explique plus simplement », import GitHub qui joint les annexes, tâches avec « attend que » sur le tableau de travail, option « seulement quand je le demande », `git branch -D` reconnu comme irréversible, secrets retirés d'une passation, bilan de la semaine qui propose des règles. Ce qui reste : un wiki tenu par le bot, une carte « pas à pas » que le bot écrit lui-même pour n'importe quelle tâche, un guide d'écriture des compétences, et quelques finitions.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| in-progress `chief-of-staff`, À faire n° 5 | Un bot qui tient un **wiki** (un sommaire, une page par sujet) relu avant de décider | Rangement quotidien de la mémoire, doublons et contradictions (`server/src/agent/memorytidy.ts`) ; historique des notes (`agent/memorybook.ts`) ; fichiers d'équipe | Pas de wiki structuré (grep « wiki » : seulement Wikimedia Commons). La mémoire reste des phrases courtes | oui | M |
| engineering `wizard`, À faire n° 8 | Une carte « pas à pas » pour ce que seul toi peux faire (ouvrir une page, copier une clé) | Carte « pas à pas » avec « Vérifier » (`server/src/stepguide.ts`, outil `guide_show`) ; `secret_request` pour une clé | `guide_show` n'accepte que `setup` ou `doctor:<ligne>` : le bot ne peut pas écrire ses propres étapes pour une autre tâche (connecter un service, régler une box) | oui | M |
| engineering `wayfinder`, À faire n° 11 | Sous un grand objectif, la liste des décisions encore ouvertes, tranchées une par une | Objectif qui passe « bloqué » quand il faut une décision (`agent/goals.ts` l.130) ; décisions d'un chantier (`chantiertypes.ts` `DECISION_KINDS`) ; page « À toi » | Pas de liste de décisions ouvertes attachée à un objectif ordinaire | peu | M |
| productivity `teach` | Professeur particulier | Compétence `server/skills-library/professeur-particulier/` (MIT, mention d'origine) | Le modèle d'équipe « Professeur particulier » demandé par l'audit n'existe pas (`server/templates/` : rien) | oui | S |
| productivity `writing-for-agents` | Bien écrire une compétence (ce qui change vraiment le comportement, pas de phrases sans effet) | La description de `skill_save` (`agent/tools.ts` l.564) demande prérequis, accords, vérification, rendu | Les règles d'écriture elles-mêmes ne sont nulle part (grep : rien dans le manuel ni les outils) | peu | S |
| in-progress `loop-me` | Le recruteur de bots t'interroge sur le travail à confier avant de proposer un bot | Recruteur (`agent/recruit.ts`) : propose UN bot sur une carte | Aucun entretien en questions avant la proposition | peu | S |
| Mécanisme `argument-hint` | Dans la liste `/skill`, une indication de ce qu'il faut taper après le nom | Liste avec nom et description (`web/src/components/Composer.tsx` l.366-378) ; exemple « Essayer » d'une compétence (`server/src/skillplus.ts`) | Pas d'indice « quoi taper après » dans la liste | peu | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| engineering `pr` (texte de demande de fusion) | A-FAIRE § 4 : « Résumé "pr" de mattpocock — recopié d'un autre dépôt dont la licence n'est pas vérifiée » |
| engineering `domain-modeling` (glossaire et ADR) | A-FAIRE § 4 : « compétences "engineering" de mattpocock — public développeur » ; la note de décision existe déjà au manuel |

## 3. Fait

- `grilling`, Écart n° 1 → compétence `server/skills-library/clarifier-avant-d-agir/` (faits cherchés par le bot, réponse conseillée) ; carte à 2-N questions avec réponse conseillée (`server/src/agent/richquestion.ts` `QUESTION_PROPS.questions`, `recommended`)
- `wait-what` → bouton « Explique plus simplement » sous une réponse et « Plus simple » sur un passage (`web/src/components/PassageComment.tsx`, `web/src/lib/passage`)
- `to-questionnaire` → `skills-library/questionnaire-a-envoyer/`
- `writing-fragments`, `writing-beats`, `writing-shape` → `skills-library/ecrire-un-article-avec-toi/`
- `handoff`, Écart n° 4 → secrets retirés d'une passation (`agent/tools-room.ts` l.24 `scrubHandoff`) ; `skills-library/passation-et-bilan/`
- `code-review` (deux axes) → règles du projet données au relecteur (`server/src/reviewplus.ts` `projectRulesBlock`) et demande de l'utilisateur donnée au relecteur (`peerreviewtypes.ts` `goal`)
- `diagnosing-bugs`, `tdd` → `skills-library/tdd-et-debogage/` ; manuel « Tester une hypothèse à la fois » (`server/templates/methodes/manuel.md` l.204)
- `retro` → bilan de la semaine et règles proposées (`server/src/agent/worklessons.ts`) ; `skills-library/lecons-de-mon-travail/`
- `to-spec` → `skills-library/cahier-des-charges/`
- `to-tickets` → tâches avec dépendances qui attendent le vrai résultat (`server/src/workboard.ts`, table `board_deps`)
- `git-guardrails` → `BRANCH_DELETE` (`server/src/agent/irreversible.ts` l.53)
- `disable-model-invocation` → « seulement quand je le demande » (`server/src/skillhealth.ts` `only_on_request`, `agent/prompt.ts` l.220)
- Annexes, Écart n° 2 → import GitHub qui lit les petits fichiers cités et les joint en « Annex » (`server/src/skillsgithub.ts` `citedFiles`) ; test `server/test/skills-library.test.ts`
- Écart n° 3 (nettoyer la mémoire) → `agent/memorytidy.ts` (le wiki reste manquant, voir tableau)

## 4. Doutes

- `grilling` : la carte à plusieurs questions existe, mais la compétence « Clarifier avant d'agir » choisit exprès « une question à la fois » (et cite « plusieurs questions dans un même message » comme erreur). Je compte FAIT car les deux idées sont là ; le choix diffère de la source.
- `code-review` : les deux axes sont donnés au relecteur, mais je n'ai pas vérifié que le rapport les montre côte à côte.
- `retro` : le bilan part des objectifs et des échecs répétés ; je n'ai pas vérifié qu'il compte aussi le coût des outils ou les consignes inutiles (autres axes de la source).
- Tests non relancés (consigne) : « FAIT » veut dire « code trouvé (et test quand il est cité) ».
