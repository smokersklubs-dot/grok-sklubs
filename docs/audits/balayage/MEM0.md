# Balayage ligne par ligne : AUDIT-MEM0 (mem0ai/mem0)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de mem0 n'a pas été ouvert : tout vient de `AUDIT-MEM0.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu une par une les **40 lignes** du tableau marquées PARTIEL (17) ou MANQUANT (23). Résultat : **19 FAIT, 12 PARTIEL, 9 MANQUE, 0 ÉCARTÉ**. Les points de la liste « À faire » (0 à 21) et les 9 « Écarts » sont tous couverts par ces lignes, sauf l'écart n° 7 (une panne de l'apprentissage n'est jamais montrée à l'utilisateur), ajouté en fin de tableau.

En clair : les gros bogues de l'audit sont corrigés et testés (anti-doublon « Dupont / Durand », rappel déclenché par une vieille phrase lors d'une routine, messages perdus au-delà de 60, réponse illisible qui faisait perdre un passage, dates relatives). Le bot sait maintenant oublier sur demande, tu peux corriger le texte d'une note, voir son historique, l'« Annuler » rend la même note, et une « fiche sur moi » est partagée par tous tes bots. Ce qui reste : l'écran Mémoire ne montre que 500 notes avec une recherche simple, il n'y a pas de bouton « tout oublier », pas de filtres dans `memory_search`, et la recherche par le sens reste une option limitée à `memory_search`.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Écriture, l. 42 (« Contexte des 10 derniers messages ») | Comprendre « oui, mardi » en lisant aussi la question du bot | Apprentissage depuis tes seuls messages, chacun avec sa date (`server/src/agent/memory.ts` `learnBatch`, l. 258-283) | Les réponses du bot ne sont jamais envoyées, même comme simple contexte : « oui, celle-là » ne devient toujours pas un fait | oui | S |
| Écriture, l. 46 | Un petit assistant qui écrit tes consignes « retiens surtout… » depuis ton métier | Le champ « Retiens surtout… » existe (`agent/memorysave.ts` `focusPrompt`, `web/src/components/MemoryFocus.tsx`) | Rien ne propose ces consignes à partir d'une description du cas d'usage | peu | S |
| Écriture, l. 50 | Liens « voir aussi » entre notes | Les notes de la mémoire d'équipe ont des liens (vers une autre note, un bot, une tâche…) et « liée depuis » (`server/src/teammemory.ts`) | Rien pour les notes personnelles d'un bot (`memories`) | peu | M |
| Écriture, l. 51 | Repérer les noms (personnes, marques) dans les notes | `keyWords` sert seulement au veto de l'anti-doublon (`memory.ts` `similar`) | Pas d'index d'entités | peu | M |
| Écriture, l. 54 | Apprendre un fait d'une image partagée | L'apprentissage ne lit que le texte | Tout (l'audit le juge peu utile et coûteux) | non | S |
| Lecture, l. 67 | Retrouver une note par le sens (« ma voiture » → « la Clio ») | Option « Mémoire par le sens », coupée par défaut, par le fournisseur IA déjà branché (OpenAI ou Mistral) (`agent/semantic.ts`, `memoryviewroutes.ts`, test `memory-context.test.ts` « L71 ») | Seul `memory_search` l'utilise : le rappel automatique avant chaque tour reste par mots-clés (`recall.ts` `recallForTurn`). Pas de petit modèle local (décision n° 6 du § 5 encore ouverte). Sans clé OpenAI/Mistral, rien | oui | M |
| Lecture, l. 68 | Reconnaître « payer » et « payé » comme le même mot | Pluriels, accents, « e » muet (`recall.ts` `stem`) | « No verb forms » (commentaire `recall.ts:64`) : pas de racinisation des verbes (Snowball) | oui | S |
| Lecture, l. 71 | Mélanger plusieurs signaux pour classer | Fusion mots-clés + sens par rangs (`recall.ts` `fuseRankings`, test « L71 ») quand l'option est active | Pas de signal « entité » ; rien pour le rappel automatique | peu | M |
| Lecture, l. 73 | Voir pourquoi une note est remontée | `memory_search` montre les mots trouvés ; « Ce que reçoit ce bot » montre la mémoire vue et son coût (`agent/promptview.ts`, `MemoryInsight.tsx`) | Aucun score ni détail par signal | peu | S |
| Lecture, l. 87 | L'écran Mémoire montre toutes les notes | La consigne du bot compte bien toutes les notes (`recall.ts` `usableCount`) | L'écran charge toujours 500 notes au plus (`routes.ts:1087` `memories.list(bot.id)`, limite 500 dans `store.ts:525`) : pas de page suivante, compteurs faux au-delà | oui | S |
| Lecture, l. 88 | Rechercher dans l'écran Mémoire | Filtre « contient » dans le navigateur (`web/src/components/BotSettings.tsx:577`) | Ne passe pas par le classement du serveur, ne plie pas les accents, ne voit que les 500 notes chargées | oui | S |
| Gestion, l. 104 | Exporter ses notes pour un tableur | Export Markdown et JSON (`routes.ts:2629`) | Pas de CSV | peu | S |
| Gestion, l. 108 | Statistiques d'usage de la mémoire | Ligne « Notes recalled… » dans l'activité (`recall.ts`), dates d'apprentissage et de résumé (`memory.ts` `memoryStatus`) | Pas de compteur « notes utilisées cette semaine » à l'écran | peu | S |
| Dev, l. 132 | La mémoire dans l'API pour programmes | `GET /api/v1/bot/memories`, droit « memory » (`botopenai.ts:94`, test `wave6-open.test.ts:233`) | Lecture seule : ni recherche, ni ajout, ni modification, ni suppression par l'API | non | S |
| Dev, l. 142 | Choisir le modèle de la mémoire et celui du « sens » | Petit modèle d'appoint automatique (`agent/sidemodel.ts`), le fournisseur du sens est affiché (`semantic.ts` `embedderFor`) | Aucun choix dans l'interface | non | S |
| Lecture, l. 70 | Une note sur « D. Dupont SARL » remonte pour « Dupont » même écrit autrement | Rien trouvé | Tout (dépend de l'index d'entités, l. 51) | peu | M |
| Lecture, l. 74 | Reclassement par un second modèle | Rien trouvé | Tout (l'audit : optionnel, coûteux) | non | M |
| Lecture, l. 75 | « Ce que je t'ai dit ce mois-ci » : filtres de recherche | `memory_search` n'a qu'un paramètre `query` (`agent/tools.ts:688`) | Filtres date, statut, source ; plafond de caractères du résultat | oui | S |
| Gestion, l. 99 | « Tout oublier » pour un bot | Note par note : corbeille 30 jours (`agent/memorybook.ts`) | Aucun bouton ni route pour tout effacer d'un coup (grep `forget all`, `tout oublier` : rien) | oui | S |
| Gestion, l. 106 | Ranger ses notes par thème (travail, préférences…) | Seules les catégories « sensibles » existent (`agent/sensitive.ts`, puce dans `BotSettings.tsx:674`) | Catégories libres et filtre par catégorie | peu | S |
| Gestion, l. 107 | Prévenir un autre service quand une note change | Rien trouvé | Tout (l'audit : peu utile, avant-goût de la version payante) | non | S |
| Écarts n° 7 (pas de ligne) | Savoir que l'apprentissage est en panne | La marque n'avance pas, on réessaie (`memory.ts`) | L'erreur part seulement dans la console (`console.error("[consolidation]")`) : rien n'est montré au propriétaire | peu | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Compétences `skills/` de mem0 (6 « NON ») et lignes « NON REPRIS » | A-FAIRE § 4 : « mem0 / claude-mem pour développeurs » (public développeur) et « plateforme payante de mem0 » (licence propriétaire). Hors du périmètre de ce balayage (pas PARTIEL/MANQUANT). |
| Chiffres de qualité de mem0 | A-FAIRE § 4 : « Chiffres de banc d'essai annoncés (Ponytail, mem0) — non vérifiés : ne pas les citer ». |

## 3. Fait

- l. 43 Dates relatives changées en vraies dates → `server/src/agent/memory.ts` (consigne l. 280), test `server/test/memory-fixes.test.ts` « L28 … each message goes with its day »
- l. 44 Date à côté de chaque note dans la consigne → `agent/recall.ts` `notedOn`, `agent/prompt.ts` `pickMemories`, test `memory-fixes.test.ts` « L28 … each note shows its day »
- l. 45 Consignes « Retiens surtout… » → `agent/memorysave.ts` `focusPrompt`, `memoryviewroutes.ts` `/bots/:id/memory-focus`, `web/src/components/MemoryFocus.tsx`, test `memory-l67-l80-l132.test.ts`
- l. 47 Anti-doublon (veto nom / nombre / jour) + 20 notes les plus proches → `memory.ts` `similar`, `memorysave.ts` `nearbyNotes`, tests `memory-fixes.test.ts` « L15 », `memory-l67-l80-l132.test.ts` « L67 learning »
- l. 56 Réponse illisible : la marque n'avance pas → `memory.ts` `LEARN_UNREADABLE_LIMIT`, test `memory-fixes.test.ts` « L28: an unreadable answer »
- l. 57 Longue conversation lue en entier, par paquets du plus ancien → `memory.ts` `LEARN_BATCH`, `LEARN_BATCHES_PER_PASS`, test « L28: a long conversation is read in full »
- l. 78 « Valable jusqu'au… » → `agent/memorymarks.ts` (`until`), `agent/memorytidy.ts`, `store.ts` `memories.usable`
- l. 80 et l. 120 Rappel seulement pour ce que tu as tapé (jamais routine, salon, reprise) → `recall.ts` `turnUserMessage`, test `memory-fixes.test.ts` « L16 »
- l. 81 Notes rappelées hors de la partie stable de la consigne (cache gardé) → `server/src/llm/cachelayout.ts`
- l. 83 « Fiche sur moi » commune à tous les bots → `memoryviewroutes.ts` `/memories/:id/to-profile`, test `memory-context.test.ts` « L88 Ajouter à ma fiche »
- l. 84 Mémoire de projet → `agent/memoryplaces.ts` (`project_memory_save`), `server/src/teammemory.ts`, test `memory-l88.test.ts` « L88 project memory »
- l. 95 Modifier le texte d'une note → `memoryroutes.ts` `PATCH /memories/:id`, `web/src/components/MemoryEdit.tsx`, test `memory-fixes.test.ts` « notes: the owner edits the text »
- l. 96 Historique de chaque note → `agent/memorybook.ts` (table `memory_history`), `GET /memories/:id/history`
- l. 98 « Annuler » rend la même note → corbeille `memory_trash` 30 jours (`memorybook.ts`), `POST /memories/:id/restore`
- l. 100 Le bot oublie sur ta demande → outil `memory_forget` (`agent/tools.ts:684`), test `memory-fixes.test.ts` « memory_forget »
- l. 101 Pause de l'apprentissage par bot → « Ne rien retenir » (`agent/memoryprefs.ts` `noLearn`), test `memory-context.test.ts` « L88 Ne rien retenir »
- l. 137 Leçons tirées des échecs, proposées comme règle → `agent/worklessons.ts` (bilan de la semaine, proposition à accepter), test `server/test/teammemory-keep.test.ts`
- l. 144 Petit banc d'essai français du rappel → `server/test/bench-memory-recall-fr.test.ts`, `server/test/fixtures/bench/memoire-fr.json`
- Écart n° 4 (deux classements) → `pickMemories` passe par `rankNotes` et `usableCount` (`prompt.ts:27`)

## 4. Doutes

- l. 137 : `worklessons.ts` couvre les objectifs finis ou bloqués (bilan hebdomadaire). Je n'ai pas vérifié qu'une simple commande ratée dans un tour, hors objectif, produit aussi une leçon.
- l. 81 : la mise en cache est décrite dans `cachelayout.ts` ; je n'ai pas vérifié chez chaque moteur (Claude Code, Codex sur abonnement) que le bloc « pour ce tour » est bien envoyé hors de la consigne stable.
- La suppression d'un bot efface ses notes : les tables nouvelles ont `ON DELETE CASCADE` (`memorybook.ts`, `memorykeep.ts`, `semantic.ts`), mais je n'ai pas relu la table `memories` elle-même ni lancé de test.
- Tests non relancés (consigne) : un « FAIT » veut dire « code et test trouvés », pas « test passé aujourd'hui ».
