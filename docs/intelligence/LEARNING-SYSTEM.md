# Système d'apprentissage

## Existant (lu)

- Leçons de fin d'objectif et bilan de la semaine : les échecs revenus au moins deux fois deviennent des **règles
  proposées** ; rien n'est appliqué sans l'accord du propriétaire (`worklessons.ts`).
- Leçons rappelées avant une tâche semblable (`workrecall.ts`), leçons des chantiers avec preuves (`chantiers.ts`).
- Compétences proposées par un bot ou par l'accès d'équipe, en brouillon (PR 46) ; import de compétences GitHub.
- Avis discret après des échecs d'apprentissage répétés (`learnfail.ts`).

## Rappel et orientation sans modèle · 12 décembre 2026

Quand la recherche par mots ne retourne rien, le moteur essaie les équivalences du lexique local
(`server/src/agent/workterms.ts`) dans le même ensemble de notes. Les droits, les archives et les filtres
de rappel restent applicables. Une correspondance indirecte est distinguée d'une citation exacte.
Dans une salle en mode automatique, si les mots du rôle ne suffisent pas à départager les bots,
le lexique professionnel peut reconnaître deux notions distinctes, par exemple facture et TVA.
Une égalité laisse la décision au mécanisme habituel. Les termes personnels restent hors du routage.

Ces règles écrites et testées améliorent le rappel dans plusieurs langues. Elles ne copient aucune note
entre espaces, ne créent aucune règle à partir des conversations et ne modifient aucun poids de modèle.
Les 368 scénarios hors ligne connus sont des contrôles de régression. La qualité en situation réelle
doit être mesurée séparément sur des missions inédites.

## Manque principal

Aucun lien entre une leçon et un résultat mesuré : on ne sait pas si une règle acceptée améliore la suite.

## Cible (I06)

- Chaque règle ou compétence acceptée garde une mesure « avant » (scénarios du domaine) et une mesure « après » ;
  le bilan hebdo affiche l'effet, côté propriétaire seulement.
- Pas d'apprentissage automatique sans accord (règle actuelle conservée).
