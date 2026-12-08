# Système d'apprentissage

## Existant (lu)

- Leçons de fin d'objectif et bilan de la semaine : les échecs revenus au moins deux fois deviennent des **règles
  proposées** ; rien n'est appliqué sans l'accord du propriétaire (`worklessons.ts`).
- Leçons rappelées avant une tâche semblable (`workrecall.ts`), leçons des chantiers avec preuves (`chantiers.ts`).
- Compétences proposées par un bot ou par l'accès d'équipe, en brouillon (PR 46) ; import de compétences GitHub.
- Avis discret après des échecs d'apprentissage répétés (`learnfail.ts`).

## Manque principal

Aucun lien entre une leçon et un résultat mesuré : on ne sait pas si une règle acceptée améliore la suite.

## Cible (I06)

- Chaque règle ou compétence acceptée garde une mesure « avant » (scénarios du domaine) et une mesure « après » ;
  le bilan hebdo affiche l'effet, côté propriétaire seulement.
- Pas d'apprentissage automatique sans accord (règle actuelle conservée).

## Centre d'apprentissage avec le Qwen du propriétaire (`learningcenter.ts`)

Chaque nuit (02:00–06:00, heure du serveur), ou tout de suite avec « Lancer maintenant » dans « Bilan de la semaine » :

- **Savoir-faire du jour** : Qwen relit les objectifs terminés du jour de chaque bot (`work_lessons`, 6 au plus par bot) et
  propose au plus 2 fiches courtes par bot, chacune rattachée aux tâches dont elle vient. Rien n'est appliqué seul :
  « En faire une règle » crée une règle de ce bot (`rules.ts`), « Écarter » ne la repropose jamais. C'est une mémoire,
  pas un entraînement : aucune sortie d'un modèle ne sert à entraîner un autre modèle.
- **Examen du jour** : 30 questions, une par modèle du banc (`scripts/intelligence/benchmark.mjs`, copie gardée identique
  par `server/test/learning-center.test.ts`), avec une variante qui change chaque jour. Même règle de note que le banc.
  La note de chaque jour est gardée : courbe des 14 derniers jours et détail par domaine.

Réservé au propriétaire et aux opérateurs. Tout reste sur le serveur (Qwen privé, 0 €). Qwen occupé ou absent : le
travail de la nuit s'arrête et reprend au passage suivant (toutes les 10 minutes) ; sans Qwen, le panneau dit pourquoi.
API : `GET /learning`, `POST /learning/run`, `POST /learning/cards/:id { accept }`.
