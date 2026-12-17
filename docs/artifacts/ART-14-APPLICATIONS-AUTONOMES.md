# ART-14 — Applications autonomes (export hors ligne)

Une création téléchargée continue de fonctionner hors de Sklubot. Cela concerne la copie en un seul fichier (`GET /api/pages/:token/standalone`) et le fichier `index.html` de l'export tar ou zip (`GET /api/pages/:token/export`). Une application qui enregistre des données, par exemple un carnet de devis ou un tableau de tâches, les garde désormais **dans le navigateur qui ouvre le fichier**. Elle n'a plus besoin de Sklubot pour cela.

## Ce qui existe

- **Même API qu'en Atelier.** Les appels `window.sklubot.load`, `save` et `records(collection, scope)` (`list`, `get`, `create`, `update` et `remove`) ont la même forme et les mêmes réponses.
- **Mêmes règles de révision.** Une révision périmée est refusée avec l'erreur `conflict`. `save(null, revision)` efface la valeur. `create` n'écrase jamais un identifiant existant. La limite reste de 64 Kio par valeur ou par enregistrement, avec l'erreur `quota`.
- **Recherche et pages.** La recherche texte `q`, les filtres d'égalité `where`, ainsi que `limit` et `offset` sont disponibles. Les entrées les plus récemment modifiées apparaissent en premier.
- **Pas d'intelligence artificielle hors de Sklubot.** `ask()` et `connect()` sont refusés avec `unavailable`.
- **Pas de capacités de l'appareil ni de synchronisation.** `notify()`, `copy()`, `saveFile()` et `openFile()` (ART-09) sont refusés avec `unavailable`. `onChange()` (ART-13) accepte la fonction et renvoie de quoi se désabonner, mais ne se déclenche jamais : personne d'autre ne partage cette copie.
- **Sauvegarde.** `await window.sklubot.exportData()` renvoie toutes les données locales de l'application en JSON (`sklubot-standalone-1`). `await window.sklubot.importData(json)` les remet en place. L'import ajoute seulement ce qui manque, n'écrase rien et s'applique entièrement ou pas du tout. Il accepte aussi une sauvegarde d'enregistrements faite dans Sklubot (`sklubot-records-1`, route `…/records/{scope}/_export`).
- **Détection.** `window.sklubot.standalone` vaut `true`. Une application peut ainsi signaler que ses données restent sur cet ordinateur.
- **Erreurs explicites.** Le navigateur peut refuser le stockage, par exemple en navigation privée ou si le stockage est bloqué : l'erreur est alors `storage-unavailable`. Si le stockage est plein, l'erreur est `storage-full` et rien n'est à moitié écrit.
- **Séparation des applications.** Chaque application a son propre espace de rangement : une empreinte à sens unique du bot et du chemin de la création. Deux applications ouvertes depuis le même dossier ne mélangent pas leurs données. Un nouvel export de la même création retrouve celles de l'export précédent.

## Sécurité

- **Uniquement dans les téléchargements.** L'aperçu de l'Atelier garde le vrai SDK, avec une approbation à chaque demande. La feuille A4 et les pages classiques (`pages/…`) ne changent pas.
- **Le code seulement.** L'export ne contient aucune valeur enregistrée sur le serveur, aucun enregistrement, aucun jeton de page, aucun identifiant de compte ou de bot, aucune session et aucune adresse du serveur. Les tests le vérifient.
- **Aucune nouvelle route ni dépendance.** Le code se trouve dans `server/src/artifacts/standalone-runtime.ts`, utilisé par `chatcomfortroutes.ts` (copie en un seul fichier) et `pageroutes.ts` (export).

## Limites à connaître

- Les données restent **uniquement dans ce navigateur, sur cet ordinateur**. Un autre navigateur ou un autre ordinateur ne les voit pas.
- **Aucune synchronisation avec Sklubot.** Ce qui est saisi dans la copie téléchargée ne revient pas dans l'Atelier, et inversement.
- **Effacer les données du navigateur efface les données de l'application.** Il est recommandé de proposer régulièrement une sauvegarde JSON avec `exportData()`.
- **Espace limité.** Le stockage local d'un navigateur est souvent limité à environ 5 Mo par origine. Avec `file://`, plusieurs fichiers peuvent partager ce même espace selon le navigateur.
- Les portées `personal` et `shared` restent séparées, mais **hors ligne, il n'y a qu'une personne** : `shared` n'est partagé avec personne.
- Les fonctions système d'ART-09 (notifications, presse-papiers, fichiers) n'étaient pas encore fusionnées au moment de ce lot. Elles ne sont pas fournies dans la copie autonome.

## Tests exécutés

- `server/test/artifact-standalone-export.test.ts` : la copie en un seul fichier, l'export tar et l'`index.html` du zip contiennent le runtime une seule fois, avant le code de l'application, et aucune valeur du serveur. Une page classique et la feuille A4 restent inchangées. Un autre compte ne peut pas télécharger l'application.
- `server/test/artifact-standalone-browser.test.ts` (vrai Chromium, réseau coupé) : depuis `file://` et depuis un serveur web, les enregistrements sont retrouvés après rechargement, les révisions périmées sont refusées et `ask()` vaut `unavailable`. Le test couvre aussi la sauvegarde et la restauration, la séparation entre deux applications, le stockage plein ou bloqué, et le modèle « Task board » de l'Atelier exporté en un seul fichier (enregistrer, recharger, recharger les données).
