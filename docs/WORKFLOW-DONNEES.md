# Workflow Studio — données façon n8n

Chaque bloc reçoit la valeur du bloc précédent. Blocs de données locaux (aucun réseau, aucun code évalué, 1000 éléments au plus) :
`select`, `filter`, `map`, `set` (Edit Fields), `split` (Split Out, avec `keep` pour garder des champs du parent),
`sort`, `limit`, `unique`, `summarize` (count/sum/avg/min/max par groupe), `format` (tableau, liste, texte), `merge`, `condition`.

- Références : `{{/chemin}}` lit le bloc précédent ; `{{@Nom de l'étape/chemin}}` lit n'importe quelle étape déjà exécutée (URL, corps JSON, entrée de lecture de connecteur).
- Catalogue de champs : après une exécution, chaque étape enregistre ses champs (chemin, type, exemple masqué). L'éditeur les propose dans les listes de saisie et dans « Champs disponibles ».
- Résultat lisible : tableau, liste clé/valeur ou texte ; le brut reste disponible. Le résultat stocké n'est pas modifié.
- Limites connues : pas de boucle ni de sous-workflow ; `@Étape` cible un nom unique (en cas de doublon, la dernière étape exécutée gagne) ; les champs ne sont connus qu'après une première exécution.

Qualification : `server/test/workflow-data-blocks.test.ts` (9 tests, données fictives) ; vérifié dans Chromium à 1440 et 390 px (pas de défilement horizontal, boutons ≥ 32 px).
