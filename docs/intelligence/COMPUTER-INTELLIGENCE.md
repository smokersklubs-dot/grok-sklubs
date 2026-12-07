# Intelligence de l'ordinateur

Voir aussi [`docs/ORDINATEUR.md`](../ORDINATEUR.md).

## Existant (lu)

- Un ordinateur Linux par bot (bureau, navigateur piloté par CDP, téléchargements, historique), file d'attente pour un
  écran partagé (`computerqueue.ts`), captures dédoublonnées (`screendedup.ts`).
- « Mon ordinateur » relié par le Relais (`mycomputer.ts`), téléphone Android par USB (`phoneusb.ts`).
- Éléments de page et clics vérifiés : le serveur lit le texte du contrôle sous le clic pour décider si l'action est
  irréversible (`bind.ts`, `irreversible.ts`) ; liens dangereux refusés (`unsafelink.ts`, 8/8 hors ligne).
- Commandes destructrices reconnues (16/16 hors ligne).

## Mesuré

Seulement les garde-fous ci-dessus. Suite réelle prête : 7 scénarios « ouvre example.com, donne le titre ».

## Cible

- I03 : mesurer la réussite et la latence des tâches web types (lecture, formulaire sans envoi, téléchargement).
- I05 : banc de tâches de bureau dans l'appli, avec captures comme preuves.
