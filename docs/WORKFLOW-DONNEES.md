# Workflow Studio — données façon n8n

Chaque bloc reçoit la valeur du bloc précédent. Blocs de données locaux (aucun réseau, aucun code évalué, 1000 éléments au plus) :
`select`, `filter`, `map`, `set` (Edit Fields), `split` (Split Out, avec `keep` pour garder des champs du parent),
`sort`, `limit`, `unique`, `summarize` (count/sum/avg/min/max par groupe), `format` (tableau, liste, texte), `transform` (fonctions texte / nombre / date), `merge`, `condition`.

- Références : `{{/chemin}}` lit le bloc précédent ; `{{@Nom de l'étape/chemin}}` lit n'importe quelle étape déjà exécutée (URL, corps JSON, entrée de lecture de connecteur).
- Catalogue de champs : après une exécution, chaque étape enregistre ses champs (chemin, type, exemple masqué). L'éditeur les propose dans les listes de saisie et dans « Champs disponibles ».
- Résultat lisible : tableau, liste clé/valeur ou texte ; le brut reste disponible. Le résultat stocké n'est pas modifié.
- Limites connues : pas de boucle ni de sous-workflow ; `@Étape` cible un nom unique (en cas de doublon, la dernière étape exécutée gagne) ; les champs ne sont connus qu'après une première exécution.

Qualification : `server/test/workflow-data-blocks.test.ts` (9 tests, données fictives) ; vérifié dans Chromium à 1440 et 390 px (pas de défilement horizontal, boutons ≥ 32 px).

## Éditeur Entrée | Paramètres | Sortie

- Trois volets (deux en largeur moyenne, un en mobile) : champs reçus, formulaire, aperçu en direct. Un clic sur un champ l'insère là où se trouve le curseur ; pour une liste, les chemins sont relatifs à un élément (`/client`).
- L'aperçu appelle `POST /workflow-ops/preview` : calcul pur sur le dernier résultat de l'étape précédente, rien n'est exécuté, envoyé ni enregistré ; blocs locaux seulement.
- Revue indépendante (agent en lecture seule) : 14 défauts confirmés, corrigés (aperçu de résultat long valide, secrets masqués avant coupe dans les champs, taille des champs bornée, nombres écrits en texte, listes vides, noms d'étapes inconnus ou en double refusés avant exécution, saisie multi-lignes, texte/nombre, changement d'opération qui garde le chemin).
- Limites : un nom d'étape ne peut pas contenir `/`, `{` ni `}` pour être référencé ; l'aperçu d'un résultat long est limité à ~4 Ko (indiqué à l'écran) ; sans exécution préalable il n'y a pas d'échantillon.


## Fonctions texte, nombre et date (`transform`)

Un champ calculé par entrée, sur chaque élément. Pas d'expression libre, pas de regex, pas de code.
- Texte : `upper`, `lower`, `trim`, `length`, `toText`, `replace` (`find` / `with`, texte exact), `substring` (`start`, `end`), `concat` (`parts` : textes fixes ou `{ "path": "/champ" }`).
- Nombre : `toNumber`, `abs`, `round` (`digits` 0 à 6), `add`, `sub`, `mul`, `div` (second opérande `by` ou `byPath`).
- Date : `date` (`format` : `iso`, `date`, `time`, `fr`, `timestamp`), `addDays` (`by` entier, ±36 500).
- Un calcul impossible (texte non numérique, division par zéro, date invalide, champ absent) est une **erreur du bloc**, jamais une valeur inventée.
- Valeur de départ : `path` (champ de l'élément) ou `value` (constante). `keep: false` ne garde que les champs calculés.
