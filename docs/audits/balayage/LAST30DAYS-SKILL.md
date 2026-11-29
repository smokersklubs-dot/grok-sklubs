# Balayage ligne par ligne : AUDIT-LAST30DAYS-SKILL (mvanhorn/last30days-skill)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de last30days n'a pas été ouvert : tout vient de `AUDIT-LAST30DAYS-SKILL.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** L'audit annonce 17 PARTIEL et 24 MANQUANT, mais ses tableaux n'en contiennent que **36** (16 PARTIEL, 20 MANQUANT) : j'ai relu ces 36 lignes une par une. Résultat : **16 FAIT, 12 PARTIEL, 8 MANQUE, 0 ÉCARTÉ**. Les 12 points du § 5 « À faire » et les 5 « Écarts » sont couverts par ces lignes (le n° 10, requête X `from:`, existe : `server/src/xsearch.ts:68`).

En clair : la recherche approfondie a beaucoup progressé. Elle sait maintenant chercher **sur une période** (semaine, mois, année) et écarter les pages trop vieilles, interroger Hacker News, Polymarket, Reddit et YouTube (par Agent Reach), OpenAlex et PubMed, classer par engagement réel (votes, vues), écarter les pages hors sujet, dire honnêtement « pas de conclusion possible, cela ne veut pas dire que personne n'en parle » quand une source est en panne, suivre un sujet (veille avec « ce qui a changé »), chercher dans tes anciens rapports, et publier un flux Atom. Des compétences existent pour comparer deux offres, préparer un rendez-vous, lire les signaux d'embauche et étudier un marché. Ce qui manque : regrouper les résultats en « histoires », lire les transcriptions YouTube et les meilleurs commentaires Reddit, quelques sources (GitHub dans la recherche, Techmeme, brevets, Wikidata), le mode « tendances », et un vrai test de qualité.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| S1 | Reddit comme source de la recherche | Reddit par Agent Reach dans la recherche approfondie, avec votes et nombre de commentaires, état « limite / connexion / panne » (`server/src/researchsources.ts` `searchReach`, l. 119-145) | Les **meilleurs commentaires** ne sont pas lus (seulement le titre et le texte du fil) ; pas de suivi de santé du canal dans le temps | oui | S |
| S5 | YouTube : phrases qui comptent dans les transcriptions | YouTube par Agent Reach dans la recherche, avec vues (`researchsources.ts`) | Le texte gardé est le titre et la description, **pas la transcription** ; pas d'extraction des phrases citables | oui | M |
| S9 | GitHub comme source de la recherche | Connecteur GitHub (`githubsearch.ts`, `githubactivity.ts`) | Pas proposé dans les sources de `deep_research_start` (`researchsources.ts` `searchExtra` : openalex, pubmed, hn, polymarket, reddit, youtube) | peu | S |
| S11 | arXiv | OpenAlex (qui indexe beaucoup de prépublications) et PubMed (`server/src/researchscholar.ts`, test `research-l87-l118.test.ts` « L118 ») | Pas d'appel direct à arXiv | peu | S |
| R2 | Le bot écrit un plan **par source** (requêtes, comptes à suivre) | Plan par questions, adresses de départ, période et choix des sources (`researchroutes.ts:71-108`) | Une seule requête pour toutes les sources ; pas de requête ni de compte propre à chaque source | peu | M |
| R4 | Budget de temps global pour une question | Délai par appel : recherche 25 s, page 16 s, sources en plus 100 s, X 30 s (`researchsection.ts:55-83`) | Pas de plafond total par section | non | S |
| R5 | Regrouper les résultats en « histoires » et varier les sources | 8 résultats web (au lieu de 4), doublons d'adresse écartés, classement pertinence + fraîcheur + engagement (`researchsection.ts`, `researchsignals.ts`) | Pas de regroupement en histoires, pas de règle de diversité des sources | oui | M |
| R12 | Ne pas relire la même page pendant une recherche | Cache pour Agent Reach (`thirdparty.ts`) | Pas de cache des pages dans la recherche approfondie | non | S |
| R20 | « Creuse ce point », « est-ce encore vrai ? » | Rapports reprenables, veille qui relance le même plan, « ce qui a changé depuis le rapport du… » (`server/src/researchwatch.ts`, test « L87 ce qui a changé ») | Pas de bouton « creuser ce point » sur une affirmation, ni « vérifie si c'est encore vrai » | oui | S |
| R21 | Liste de contrôle avant de rendre le rapport | Citations vérifiées mot pour mot (`researchevidence.ts` `checkedFindings`), consigne « jamais une vieille source comme actuelle », « cotes = paris, pas des faits » (`researchsection.ts:126`) | Pas de liste de contrôle de rédaction (nombre de citations, pas de méta-commentaire…) | peu | S |
| R24 | Mesurer la qualité des recherches | Banc local qui compte les questions couvertes sur des adresses fournies (`scripts/research-benchmark.mjs`), tests de mécanique | Pas d'évaluation de la qualité réelle (pertinence, couverture) sur des sujets type | non | M |
| I1 | Santé de chaque source | État par source dans chaque section (« Sources : web ok (5) · Reddit limite… », `researchsection.ts` `sourcesLine`) ; `agent-reach doctor` (`reach.ts`) | Pas de page « santé des sources » hors d'un rapport | peu | S |
| S12 | Techmeme (actualité tech datée) | Rien trouvé | Tout (flux RSS possible) | peu | S |
| S19 | Brevets (USPTO) | Rien trouvé | Tout | non | M |
| S22 et R3 | Savoir que « Apple » est l'entreprise (site, comptes) | Rien trouvé (grep `wikidata`, `entity`) | Tout : pas de résolution d'entité | peu | M |
| R16 | « Qu'est-ce qui monte en ce moment ? » (tendances) | Rien trouvé (ni outil ni compétence) | Tout | oui | M |
| R18 | Classer et présenter des recommandations | Rien trouvé | Tout (texte de compétence) | peu | S |
| R22 | Parler du sujet, pas de l'outil (« j'ai cherché sur Reddit… ») | Rien dans la consigne de synthèse (`researchsection.ts:126`) | Une phrase de consigne | peu | S |
| R25 | Rappels de qualité automatiques | Rien trouvé | Tout | non | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| X par cookies de session (`bird-search`, S4), Reddit « avec ton compte » (S2), lecture des cookies du navigateur | A-FAIRE § 4 : « Client X par cookies de session (`bird-search` de last30days) — API non officielle avec cookies personnels » et « Copie des cookies d'un navigateur personnel ». Lignes déjà NON REPRIS, hors de ce balayage. |
| TikTok / Instagram par ScrapeCreators, Bright Data, Perplexity payant, envoi à Deepline (mode personne) | A-FAIRE § 4 : « Services payants ou tiers ». |
| Installation automatique de CLIs tiers (I9) | Lignes NON REPRIS de l'audit (binaires non vérifiés). |

## 3. Fait

- S7 Hacker News et S8 Polymarket (sans clé, classés par points / cotes) → `server/src/researchsources.ts`, test `server/test/research-reliable.test.ts`
- S18 Signaux d'embauche → compétence `server/skills-library/signaux-d-embauche/SKILL.md`
- R1 Fenêtre de temps et date de publication par source → `researchsignals.ts` (`inWindow`), `researchroutes.ts:78` (`window`), `researchsection.ts` (`outOfWindow`, `undated`)
- R6 Classement par engagement → `researchsignals.ts` `rankScore`, `engagementLabel`
- R7 Seuil de pertinence + état vide honnête → `researchsignals.ts` `RELEVANCE_FLOOR`, `researchsection.ts` (`offTopic`)
- R8 État par source, jamais « personne n'en parle » après une panne → `researchsection.ts:152-154` et consigne `sources_that_failed`, test `research-reliable.test.ts`
- R14 Comparer A et B → `server/skills-library/comparer-a-et-b/SKILL.md`
- R15 Concurrents → `server/skills-library/etude-de-marche/SKILL.md`
- R17 Avant un rendez-vous (personne) → `server/skills-library/avant-un-rendez-vous/SKILL.md` ; X filtré par comptes (`xsearch.ts:68`, `from:`)
- R23 Pied de statistiques par source → `researchsection.ts` `sourcesLine`, « {covered}/{total} questions » (l. 174)
- L2 Chercher dans mes rapports → `researchwatch.ts`, test `research-l87-l118.test.ts` « L87 rapports passés »
- L3 Veille et L4 brief « ce qui a changé » → `researchwatch.ts`, tests « L87 veille » et « L87 ce qui a changé »
- L5 Flux Atom privé → `researchwatch.ts`, tests « L87 flux Atom »
- I4 « Ce que ce bot peut lire et écrire » → `web/src/components/BotCare.tsx:217` (`BotReachCard`), `server/src/botreach.ts`

## 4. Doutes

- Comptes de l'audit : l'en-tête annonce 41 lignes PARTIEL/MANQUANT, ses tableaux en ont 36. J'ai balayé les 36 lignes réelles.
- S1 / S5 : ce que rend Agent Reach (champs `score`, `view_count`, transcription) dépend de sa version sur le bureau du bot ; je n'ai rien lancé.
- S18, R14, R15, R17 sont des compétences (méthode que le bot suit), pas du code dédié ; elles s'appuient sur la recherche web et `web_fetch`.
- Tests non relancés (consigne) : un « FAIT » veut dire « code et test trouvés », pas « test passé aujourd'hui ».
