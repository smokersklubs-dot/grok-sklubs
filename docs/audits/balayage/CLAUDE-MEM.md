# Balayage ligne par ligne : AUDIT-CLAUDE-MEM (thedotmack/claude-mem)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de claude-mem n'a pas été ouvert : tout vient de `AUDIT-CLAUDE-MEM.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu une par une les **37 lignes** du tableau marquées PARTIEL (21) ou MANQUANT (16). Résultat : **12 FAIT, 21 PARTIEL, 4 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu les 5 points de la liste « À faire » qui ne sont pas des lignes du tableau (n° 6, 8, 10, 12, 14) : 4 faits, 1 manquant. Les 6 « Écarts » sont couverts par les lignes.

En clair : la recherche dans les conversations est maintenant rapide, plie les accents, filtre par date et montre les messages autour (index plein texte) ; tu vois « Ce que reçoit ce bot » avec le coût de sa mémoire ; tu peux marquer un message « ne pas retenir » ; l'anti-doublon est corrigé ; une mémoire d'équipe entre personnes existe ; le Docteur explique en mots simples. Ce qui manque surtout : le bot ne garde pas la mémoire de **son propre travail** pour s'en servir ensuite (les leçons sont gardées pour ton bilan de la semaine, mais ne lui sont pas remontrées quand le sujet revient), rien ne propose « reprendre où on en était » après un nouveau départ, et la marque « ne pas retenir » n'empêche pas la recherche de retrouver le message.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Capture, l. 46 (« Observateur ») | Le bot garde « ce que j'ai fait, ce qui a marché, ce qui a raté » | Une leçon par objectif fini, bloqué ou à la limite : demande, issue, résumé, prochaines étapes, raison (`server/src/agent/worklessons.ts` `recordLesson`, test `server/test/teammemory-keep.test.ts`) ; les chantiers ont leurs leçons (`chantiers.ts`) ; compétence « Leçons de mon travail » que le bot suit quand on la lui donne (`server/skills-library/lecons-de-mon-travail/SKILL.md`) | Rien hors objectifs (un tour ordinaire ne laisse rien). Les leçons ne sont **jamais remontrées au bot** quand le sujet revient (aucun usage de `work_lessons` dans `agent/prompt.ts` ni dans le rappel) : elles servent seulement au bilan de la semaine | oui | M |
| Capture, l. 47 | Types d'observations (décision, réglé, bloqué, appris) | Deux issues seulement : `success` / `failure` (`worklessons.ts`) | Pas de type « décision », « découverte », « appris » | peu | S |
| Capture, l. 48 | Résumé de fin de tâche avec « prochaines étapes » montré au tour suivant | Les prochaines étapes sont extraites et gardées (`worklessons.ts` `nextStepsOf`) ; résumé de compaction (`memory.ts`) | Elles ne sont pas montrées au bot au tour suivant ni proposées après un nouveau départ | oui | S |
| Capture, l. 49 | Le métier du bot (secrétariat, prospection…) change ce qu'il retient | Champ « Retiens surtout… » par bot (`agent/memorysave.ts`, `MemoryFocus.tsx`) | Les modèles de bots (`server/templates/*.md`) ne remplissent pas ce champ : pas de réglage par métier | peu | S |
| Capture, l. 52 | « Ne retiens pas ce message » | Marque par message lue par l'apprentissage (`agent/memorykeep.ts`, routes `workroutes.ts:104-107`, `memory.ts` `learnBatch`) | La recherche `conversation_search` (`convsearch.ts`) et l'apprentissage du style (`memory.ts:426`) ne tiennent pas compte de la marque | oui | S |
| Capture, l. 53 | Un tour entièrement privé | Marque message par message (ci-dessus) | Pas de mode « tour privé » : la réponse du bot et ce qu'il a produit restent cherchables | peu | S |
| Capture, l. 54 | Tes propres motifs de secrets à masquer | Détection des secrets intégrée (`agent/sensitive.ts` `looksSecret`, `pastedsecrets.ts`) | Pas de motifs personnels réglables | peu | S |
| Capture, l. 57 | Retrouver plus tard « ce que j'ai vu » à l'écran | Le bot voit l'écran pendant le tour | Les captures ne sont pas gardées comme souvenirs cherchables | peu | M |
| Capture, l. 59 | Importer l'historique de ChatGPT ou Claude | Import Grok (`grokimport.ts`), import d'une liste de notes collée depuis un autre assistant (`memory.ts` `importCandidates`) | Pas d'import des conversations ChatGPT / Claude | oui | M |
| Contexte, l. 65 | Au démarrage, un résumé du travail déjà fait | Récapitulatif global de tous les bots pour le bot principal (`server/src/globalrecap.ts`, outil `global_recap`) ; faits sur l'utilisateur dans chaque consigne | Pas d'index de son propre travail passé donné à chaque bot (voir l. 46) | oui | M |
| Contexte, l. 68 | « Reprendre où on en était » après un nouveau départ | `conversation_search` lit les conversations d'avant un reset (`agent/tools.ts:550`) | Rien ne le propose : pas de carte ni de dernier message repris (grep « reprendre où », « where we left » : rien) | oui | S |
| Contexte, l. 71 | Régler la quantité de mémoire donnée au bot | `autoRecall` oui/non ; budget `PROMPT_MEMORY_CHARS` (4 000) dans `server/src/config.ts:184` | Réglage seulement par variable d'environnement, pas dans l'interface ni par bot | peu | S |
| Contexte, l. 74 | Nettoyer le texte d'une note (caractères invisibles, balises) | Nettoyage à l'apprentissage, à `memory_save`, notes de site, « Retiens surtout » (`memorysave.ts` `cleanInvisible`) | L'import (`memory.ts` `importCandidates`) et la modification par l'utilisateur (`memorybook.ts`) ne nettoient pas ; rien à l'injection dans la consigne ; balises non neutralisées | peu | S |
| Recherche, l. 85 | Recherche mots + sens | Option « par le sens » pour les **notes** (`agent/semantic.ts`) | Rien par le sens dans les conversations (`convsearch.ts` : mots seulement) | peu | M |
| Recherche, l. 88 | « D'après ma note n° 12 » | Les notes ont un id interne ; les messages trouvés ont un « #N » (`convsearch.ts`) | Les notes n'ont pas de numéro montré au bot ni à l'utilisateur (`recall.ts` `recallLines`) | peu | S |
| Gestion, l. 106 | Envoyer ses notes dans Notion | Export Markdown / JSON (`routes.ts:2629`) | Pas d'envoi direct vers un outil | non | S |
| Interface, l. 113 | Voir « ce que le bot a fait », session par session | Écran Mémoire, journal détaillé avec « Pourquoi ? » (`memoryviewroutes.ts`), Aujourd'hui (`today.ts`), tableau de travail (`WorkBoard.tsx`) | Pas de vue par session de travail ; pas de filtre par catégorie de note | peu | M |
| Canaux, l. 135 | « Voici ce que j'ai fait aujourd'hui » envoyé à heure fixe | Possible avec une routine ; récapitulatif global (`globalrecap.ts`) ; commande `/bilan` (`personalcommands.ts`) | Pas de résumé quotidien automatique sur Telegram sans écrire une routine | oui | S |
| Fiabilité, l. 143 | Ne pas payer deux fois un envoi douteux | Budget de nouveaux essais par type d'erreur (`agent/reliability.ts` `retryBudget`, `agent/loop.ts:978`) ; plafonds de dépense | Pas de compteur « au plus 1 renvoi » pour une erreur ambiguë déjà facturée | non | S |
| Fiabilité, l. 146 | Relancer le moteur Claude Code quand il ne démarre plus après une mise à jour | Lecture des erreurs structurées du moteur (`agent/engine-failure.ts`) | Pas trouvé de relance bornée pour ce cas précis (voir Doutes) | peu | S |
| Fiabilité, l. 151 | Rapport de bogue tout prêt pour le support | Texte du Docteur à coller, sans chemin ni secret, avec la version de Node (`server/src/doctor.ts` `pasteText`, `scrub`) | Pas de derniers incidents (échecs récents) joints | oui | S |
| Recherche, l. 87 | « Quel était le prix trouvé hier ? » : relire le résultat brut d'un ancien outil | Les lignes d'étape gardent un résumé | Résultat brut des outils non cherchable | oui | S |
| Recherche, l. 91 | « Tout ce que je sais sur le client X » en un document | Base de documents que **tu** fournis (`agent/memoryplaces.ts` `docs_search`) | Rien ne construit un document à partir des notes et du travail | peu | M |
| Interface, l. 116 | Date de fin estimée seulement avec deux mesures de progrès | Rien trouvé | Tout | peu | S |
| Dev, l. 169 | Chaque exigence de `COUVERTURE.md` reliée à un test, vérifié automatiquement | Contrôle des liens des documents (`scripts/check-docs-links.mjs`) | Rien qui relie exigences et tests | non | M |
| À faire n° 14 | Garder la date de chaque nouvelle confirmation | `confirmed_at` (`store.ts:539`) | Seule la première confirmation est datée (`memory.ts` ne reconfirme pas une note déjà « confirmée ») | non | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Cloud, synchro payante, « TeamBrain » hébergé de claude-mem | A-FAIRE § 4 : « cloud et TeamBrain de claude-mem — licences propriétaires ». (Sklubot a construit sa propre mémoire d'équipe : l. 126 est FAIT.) |
| Compétences « NON » (code, publication, `learn-codebase`, `oh-my-issues`…) | A-FAIRE § 4 : « mem0 / claude-mem pour développeurs — public développeur ». Hors de ce balayage (pas PARTIEL/MANQUANT). |

## 3. Fait

- l. 51 Consignes d'apprentissage à soi (« mode personnalisé ») → `server/src/agent/memorysave.ts` `focusPrompt`, `web/src/components/MemoryFocus.tsx`, test `server/test/memory-l67-l80-l132.test.ts`
- l. 67 et l. 72 Coût et aperçu de ce que le bot voit de sa mémoire → `agent/promptview.ts`, `memoryviewroutes.ts` `/bots/:id/prompt-view`, `web/src/components/MemoryInsight.tsx`, test `memory-context.test.ts` « L137 »
- l. 73 Mémoire hors de la partie stable de la consigne (cache) → `server/src/llm/cachelayout.ts`
- l. 81, 82, 83, 84 Recherche dans les conversations : index plein texte, accents pliés, classement, dates, « messages autour » → `server/src/convsearch.ts`, outil `conversation_search` (`agent/tools.ts:550`, paramètres `since`, `until`, `around_seq`), test `memory-context.test.ts` « L73 »
- l. 100 Anti-doublon avec veto (nom, nombre, jour) → `agent/memory.ts` `similar`, test `memory-fixes.test.ts` « L15 »
- l. 126 Mémoire d'équipe entre personnes d'un espace (invités, liens entre notes) → `server/src/teammemory.ts`, tests `teammemory-keep.test.ts`, `memory-l88.test.ts`
- l. 115 Objectifs et règles tirés de tes seuls messages, avec tes mots datés (sur demande) → compétence `server/skills-library/passation-et-bilan/SKILL.md` § 3 ; règles proposées en carte (`rule_propose`, `agent/authorize.ts`)
- l. 149 « Docteur » en mots simples → `server/src/doctor.ts`, `doctorroutes.ts`
- À faire n° 6 Note de passation (but, état, essais ratés, prochaines étapes) avant un reset ou entre deux bots → compétence `passation-et-bilan` § 1 ; une panne peut aussi être confiée à un autre bot avec une note (`agent/failureroutes.ts` action `handoff`)
- À faire n° 8 `memory_save` signale un doublon → `memorysave.ts` `duplicateOf`, test `memory-l67-l80-l132.test.ts` « L67 memory_save »
- À faire n° 10 Bilan de la semaine de l'équipe de bots → `agent/worklessons.ts` `weekReview`, `workroutes.ts`, `WorkBoard.tsx`, commande `/bilan` (`personalcommands.ts`)
- À faire n° 12 Compétence « Explique simplement » → `server/skills-library/catalog.json` (`explique-simplement`, source et licence Apache-2.0 citées)

## 4. Doutes

- l. 146 : je n'ai pas trouvé de relance automatique du CLI `claude` quand il ne démarre plus après une mise à jour ; elle peut exister ailleurs (supervision des moteurs) sous un autre nom.
- l. 151 : je n'ai pas vérifié l'écran du Docteur ; la carte d'échec (`agent/failures.ts`) pourrait déjà proposer de coller le texte.
- l. 115 et À faire n° 6 : ce sont des compétences (consignes que le bot suit), pas du code qui le fait de lui-même ; je les compte FAIT car l'audit proposait de les « ADAPTER » comme compétences.
- l. 113 : « vue par session » est un jugement ; le journal et « Aujourd'hui » couvrent peut-être assez pour toi.
- Tests non relancés (consigne) : un « FAIT » veut dire « code et test trouvés », pas « test passé aujourd'hui ».
