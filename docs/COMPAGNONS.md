# Compagnons : la collection officielle de personnages

*Décision du propriétaire du 7 décembre 2026.* Les bots portent désormais des **compagnons en peluche** : 18 formes, chacune en plusieurs couleurs (81 images). L'ancienne restriction de couleurs est levée : les personnages gardent leurs vraies couleurs (violet, rose, jaune, pêche…).

## Origine et licence des images

- **Origine** : images fournies par le propriétaire de Sklubot (PNG transparents 512 × 512, une par forme et couleur, nommées `<NN>-<forme>-<couleur>.png`).
- **Licence** : propriété du propriétaire de Sklubot, utilisées par Sklubot et livrées avec lui. Ce ne sont pas des ressources de tiers : rien à ajouter à `THIRD_PARTY_NOTICES.md`. Ne pas les réutiliser hors de Sklubot sans son accord.
- **Dans le dépôt** : `web/public/companions/256/<forme>-<couleur>.webp` et `web/public/companions/96/<forme>-<couleur>.webp` (≈ 1,1 Mo pour les 162 fichiers). Les PNG d'origine ne sont pas dans le dépôt.

## Refaire les images

```bash
node --experimental-strip-types --no-warnings scripts/companions/build-companions.mjs <dossier des PNG>
```

Le script (`scripts/companions/build-companions.mjs`, avec `sharp`, déjà une dépendance du serveur) :
1. vérifie que les 81 images attendues sont là (liste dans `server/src/companions.ts`) ;
2. retire les restes de la planche (étiquettes, petites taches) : seul le personnage et son ombre restent ;
3. cadre chaque personnage de la même façon (centré, marge de 4 %) ;
4. écrit le WebP en 256 px (qualité 72) et en 96 px (qualité 76), avec transparence.

## Les formes et les couleurs

| Forme | Couleurs |
|---|---|
| Boule, Poire, Nuage, Haricot, Lune, Triangle, Trèfle, Anneau, Losange | Violet, Menthe, Bleu ciel, Rose |
| Cube, Galet | + Pêche |
| Capsule, Étoile, Éclair | + Jaune |
| Cœur, Flamme | + Corail |
| Champignon, Fantôme | + Lilas |

Identifiant d'un compagnon : `<forme>-<couleur>` sans accents (`coeur-corail`, `boule-bleu-ciel`).

## Dans le code

- **Données** : `server/src/companions.ts` (formes, couleurs, liste des 81, correspondance des anciennes apparences, choix par défaut). Partagé par le serveur et l'appli web.
- **Apparence d'un bot** : `character.type = "companion"` (le type par défaut) et `character.companion = "<forme>-<couleur>"`. Les types classiques (mascotte, points, muse) restent disponibles.
- **Anciens bots** : rien n'est réécrit dans la base. Une apparence enregistrée avant la collection (type « mascotte » sans champ `companion`) s'affiche avec le compagnon qui correspond à son ancienne forme et à sa couleur (`companionFor`) ; le serveur envoie toujours un compagnon concret. Un bot qui avait choisi « points » ou « muse » les garde.
- **Nouveaux bots** : une forme qu'aucun bot du compte ne porte encore, dans une couleur qui tourne (`pickCompanion`), sauf si le créateur en choisit une. Les modèles d'équipe (`server/templates/*.md`) nomment leurs compagnons (`companion=…` dans la ligne `look`).
- **Choix** : `web/src/components/CompanionPicker.tsx` : une forme parmi 18, puis une couleur parmi celles qui existent pour elle (fenêtre « Créer un bot », Réglages du bot → Général → Apparence).
- **Affichage** : `web/src/components/Character.tsx` met l'image dans les mêmes calques animés que les autres personnages (respiration, travail, saut de joie, sommeil ; tout s'arrête si l'appareil demande moins d'animations). Les images sont des fichiers statiques (`/companions/…`), jamais dans les scripts ; le navigateur prend le fichier de 96 px pour les petits visages et celui de 256 px pour les grands ou les écrans fins. Le serveur les sert avec une semaine de cache.
- **Mobile** : `mobile/src/components/Character.tsx` charge la même image depuis le serveur du compte (`expo-image`, en cache sur le téléphone).
- **Fichiers d'équipe** : la ligne `look` porte `companion=<forme>-<couleur>` (`none` pour les types classiques).
