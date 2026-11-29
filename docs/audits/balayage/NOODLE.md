# Balayage ligne par ligne : AUDIT-NOODLE (poteto/noodle)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de Noodle n'a pas été ouvert : tout vient de `AUDIT-NOODLE.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu une par une les **17 lignes** du tableau marquées PARTIEL (13) ou MANQUANT (4). Résultat : **9 FAIT, 7 PARTIEL, 1 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu les 10 points de « À faire » : ils sont couverts par les lignes, sauf trois points en plus : « Écrire comme un humain » (fait), « Clarifier une demande floue » (fait) et le format de relecture « problèmes numérotés + deux options » (manquant). Les 5 « Écarts » sont couverts.

En clair : la plupart des idées de Noodle sont maintenant dans Sklubot. Une routine peut avoir une **condition en langage courant** vérifiée par un petit modèle avant de réveiller le bot ; un « chantier » a un bot planificateur qui répartit les tâches entre bots ; tu vois « ce que le bot savait quand il a décidé » ; après un Stop, le tour suivant reprend ce qui était fait ; une page « À toi » réunit tout ce qui attend ta réponse ; les relecteurs d'un autre fournisseur passent en premier ; la mémoire est rangée chaque jour et les leçons du travail sont gardées. Ce qui manque : une condition qui surveille un **état dans le temps** (« un client n'a pas répondu depuis 5 jours »), une compétence qui se lance toute seule, une relecture automatique à la fin d'une tâche de fond ordinaire, et la raison d'un changement de mode.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Planif, l. 59 | « Préviens-moi quand une facture a plus de 30 jours de retard » | Condition en langage courant sur une routine, jugée par un petit modèle en lecture seule quand un élément arrive (page ou fichier surveillé, e-mail, Slack, agenda, webhook) ; « non » = exécution sautée avec la raison (`server/src/agent/routinecondition.ts`, `server/src/routineoptions.ts`) | La condition ne juge que l'**élément nouveau** : pas de vérification périodique d'un **état** (rien n'arrive quand un client ne répond pas) | oui | M |
| Planif, l. 67 | Brancher ton backlog (Linear, Trello, Jira) et « marquer fait là-bas » | Connecteur Linear (lire, créer, mettre à jour un ticket, `server/src/catalog.ts:127-132`), modèle d'API Trello (`server/src/apipresets.ts:57-62`), Notion, tickets GitHub | Pas de Jira ; pas de synchronisation automatique avec les tâches du bot ou le tableau de travail | peu | M |
| Exécution, l. 76 | Petit modèle pour trier, gros modèle pour rédiger | Petit modèle pour les passes à côté : résumés et pages longues (`server/src/agent/sidemodel.ts`), modes de modèle par bot (`agent/modelmodes.ts`) | Un tour ne change pas de modèle entre ses étapes — **voulu** (cache et raisonnement du fournisseur, dit dans `sidemodel.ts`) | non | S |
| Confiance, l. 91 | Savoir pourquoi le mode d'un bot a changé | Révisions du bot avant / après (`server/src/store.ts:991`, table `bot_revisions`), journal | Pas de champ « pourquoi » saisi au changement | peu | S |
| Confiance, l. 94 | Contrôle qualité automatique à la fin d'une tâche | Chantiers : contrôles par le code puis bot relecteur sur chaque tâche (`server/src/chantierchecks.ts`) ; relecture sur demande (`peerreview.ts`) | Rien d'automatique à la fin d'une tâche de fond ordinaire (`agent/bgtasks.ts`), même en option | oui | S |
| Mémoire, l. 103 | Relire tes anciennes conversations pour ce qui n'a jamais été noté | Apprentissage depuis la marque, par paquets, sans perte (`agent/memory.ts`) ; `conversation_search` dans les conversations d'avant un reset | Pas de passe qui relit l'historique **ancien** (avant la marque, ou d'avant un nouveau départ) pour en tirer des notes | peu | S |
| Interface, l. 111 | Savoir pourquoi une routine ou un coup de coude a été lancé (ou sauté) | Raison gardée quand une condition fait sauter une routine (`routinecondition.ts`) ; « Pourquoi ? » sur une ligne du journal (`agent/turnknow.ts` `whyEntry`) | Rien trouvé qui montre pourquoi un coup de coude a été choisi (`agent/nudges.ts`) | peu | S |
| Planif, l. 64 | Une compétence qui dit « lance-moi toute seule quand… » | Les compétences ont un « quand » lu par le bot quand la situation correspond (`server/src/skillscan.ts:224`) | Aucune compétence ne devient une routine d'elle-même | peu | M |
| À faire n° 4 (pas de ligne) | Relecture : chaque problème numéroté avec deux options et leurs compromis | Relecture à plusieurs, règles par projet, « faire corriger par l'auteur » (`server/src/reviewplus.ts`) | Pas de format « problème n° 1 : option A / option B » demandé au relecteur | peu | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Compétences « NON » de Noodle (commit, worktree, testing, best-practices Go / React / TS, ast-grep…) | A-FAIRE § 4 : compétences de développeur (« Public développeur »). Hors de ce balayage (pas PARTIEL/MANQUANT). |
| `find-skills` (installation sans contrôle) | Ligne « NON » de l'audit ; Sklubot passe par l'import GitHub contrôlé. |

## 3. Fait

- l. 60 Bot planificateur qui répartit le travail entre bots → chantiers : `server/src/chantierplanner.ts` (plan proposé, approuvé par toi), tâches avec leur bot et leur relecteur (`chantiertypes.ts:77-79`), `chantierrunner.ts` ; test `server/test/chantier.test.ts`
- l. 61 « Ce que le bot savait quand il a décidé » → `server/src/agent/turnknow.ts`, route `/journal/:id/why` (`memoryviewroutes.ts:46`) ; test `server/test/memory-l137.test.ts`
- l. 81 Après « Stop », le tour suivant reprend ce qui était fait → `server/src/agent/stoprecap.ts` (aussi pour les moteurs Claude Code / Codex) ; messages glissés pendant un tour API (`agent/loop.ts`)
- l. 82 Panne du service ou erreur du bot, montré à part → classes d'échec `provider_down`, `server_fault`, `rate_limited` / `tool_error`, `loop_detected`, `bad_input` (`server/src/failuretypes.ts:12`), carte avec remèdes (`agent/failures.ts`)
- l. 92 Une seule vue de tout ce qui attend ta réponse → « À toi » (`web/src/components/InboxView.tsx`, serveur `inboxroutes.ts`)
- l. 93 Relecteur d'un autre fournisseur en premier → `server/src/reviewplus.ts`, `web/src/components/PeerReviewPlus.tsx` ; test `server/test/review-l77.test.ts`
- l. 101 Leçons de mon travail → `server/src/agent/worklessons.ts` (bilan de la semaine, règles proposées), compétence `server/skills-library/lecons-de-mon-travail/SKILL.md` (adaptée de `reflect`, MIT) ; test `server/test/teammemory-keep.test.ts`
- l. 102 Ranger la mémoire (doublons, contradictions, notes finies) → rangement quotidien `server/src/agent/memorytidy.ts` (avec « Annuler », carte pour les notes sensibles) ; test `server/test/dsbot-memory.test.ts`
- l. 104 Rendre une demande floue précise → compétences `server/skills-library/clarifier-avant-d-agir/` et `preciser-une-demande-de-page/`
- À faire n° 3 « Écrire comme un humain » → `server/skills-library/ecrire-comme-un-humain/`
- À faire n° 2, condition de routine en langage courant (pour les éléments nouveaux) → voir l. 59 ; test trouvé dans `server/test/wave6-loop.test.ts` (voir Doutes)

## 4. Doutes

- l. 81 : la reprise après Stop est faite ; je n'ai pas vérifié si un message tapé **pendant** un tour de moteur Claude Code / Codex l'interrompt en direct (l'audit ne l'avait pas vérifié non plus).
- l. 82 : je compte FAIT parce que le titre de la carte dit la classe (« service en panne » contre « boucle détectée ») ; Sklubot ne distingue pas « le planificateur s'est trompé » de « l'exécutant s'est trompé ».
- Tests cités pour la condition de routine, « À toi » et `stoprecap` : je les ai repérés par recherche de mots ; un incident de disque plein pendant la vérification m'a empêché de relire les noms exacts des tests (`wave6-loop.test.ts`, `apps.test.ts`). Le code, lui, a bien été lu.
- Tests non relancés (consigne) : un « FAIT » veut dire « code trouvé (et test quand il est cité) », pas « test passé aujourd'hui ».
