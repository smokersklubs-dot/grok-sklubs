# Compagnons : la collection officielle de personnages

*Décision du propriétaire du 7 décembre 2026.* Les bots portent désormais des **compagnons en peluche** : 18 formes, chacune en plusieurs couleurs (177 images : 81 pastels, puis 48 « vives » et 48 « contrastes » ajoutées le 8 décembre 2026). L'ancienne restriction de couleurs est levée : les personnages gardent leurs vraies couleurs (violet, rose, jaune, pêche…).

## Origine et licence des images

- **Origine** : images fournies par le propriétaire de Sklubot.
  - Les 81 pastels : planches détourées en PNG transparents 512 × 512, une par forme et couleur, nommées `<NN>-<forme>-<couleur>.png`.
  - Les 96 vives et contrastes (8 décembre 2026) : quatre planches du propriétaire sur fond clair, 6 formes × 4 couleurs chacune, avec titres de colonnes et de lignes : `vives-01-06` et `vives-13-18` (Rouge cerise, Orange, Jaune soleil, Émeraude), `contrastes-01-06` et `contrastes-07-12` (Turquoise, Bleu nuit, Blanc perle, Charbon). Elles ont été détourées hors du dépôt en PNG 512 × 512 du même format (titres retirés, ombre de contact gardée en noir translucide, trou de l'anneau ouvert, Blanc perle séparé du fond clair par sa teinte chaude), puis passées dans le même script.
- **Licence** : propriété du propriétaire de Sklubot, utilisées par Sklubot et livrées avec lui. Ce ne sont pas des ressources de tiers : rien à ajouter à `THIRD_PARTY_NOTICES.md`. Ne pas les réutiliser hors de Sklubot sans son accord.
- **Dans le dépôt** : `web/public/companions/256/<forme>-<couleur>.webp` et `web/public/companions/96/<forme>-<couleur>.webp` (≈ 2,4 Mo pour les 354 fichiers ; le navigateur ne charge que les visages affichés). Les PNG d'origine ne sont pas dans le dépôt.

## Refaire les images

```bash
node --experimental-strip-types --no-warnings scripts/companions/build-companions.mjs <dossier des PNG>
```

Le script (`scripts/companions/build-companions.mjs`, avec `sharp`, déjà une dépendance du serveur) :
1. vérifie que les 177 images attendues sont là (liste dans `server/src/companions.ts`) ;
2. retire les restes de la planche (étiquettes, petites taches) : seul le personnage et son ombre restent ;
3. cadre chaque personnage de la même façon (centré, marge de 4 %) ;
4. écrit le WebP en 256 px (qualité 72) et en 96 px (qualité 76), avec transparence.

## Les formes et les couleurs

Trois familles, dans cet ordre dans le sélecteur (un petit espace marque le début de chaque famille) :

- **Pastels** : Violet, Menthe, Bleu ciel, Rose (toutes les formes), puis Jaune, Pêche, Corail, Lilas (quelques formes).
- **Vives** : Rouge cerise, Orange, Jaune soleil, Émeraude (`cerise`, `orange`, `soleil`, `emeraude`).
- **Contrastes** : Turquoise, Bleu nuit, Blanc perle, Charbon (`turquoise`, `nuit`, `perle`, `charbon`).

| Forme | Pastels | Vives | Contrastes |
|---|---|---|---|
| Boule, Poire, Nuage, Haricot | Violet, Menthe, Bleu ciel, Rose | oui | oui |
| Cube | + Pêche | oui | oui |
| Capsule | + Jaune | oui | oui |
| Cœur | + Corail | — | oui |
| Étoile | + Jaune | — | oui |
| Lune, Triangle, Trèfle | les quatre | — | oui |
| Galet | + Pêche | — | oui |
| Champignon, Fantôme | + Lilas | oui | — |
| Éclair | + Jaune | oui | — |
| Flamme | + Corail | oui | — |
| Anneau, Losange | les quatre | oui | — |

Identifiant d'un compagnon : `<forme>-<couleur>` sans accents (`coeur-corail`, `boule-bleu-ciel`).

## Dans le code

- **Données** : `server/src/companions.ts` (formes, couleurs et familles, liste des 177, correspondance des anciennes apparences, choix par défaut). Partagé par le serveur et l'appli web.
- **Apparence d'un bot** : `character.type = "companion"` (le type par défaut) et `character.companion = "<forme>-<couleur>"`. Les types classiques (mascotte, points, muse) restent disponibles.
- **Anciens bots** : rien n'est réécrit dans la base. Une apparence enregistrée avant la collection (type « mascotte » sans champ `companion`) s'affiche avec le compagnon qui correspond à son ancienne forme et à sa couleur (`companionFor`) ; le serveur envoie toujours un compagnon concret. Un bot qui avait choisi « points » ou « muse » les garde.
- **Nouveaux bots** : une forme qu'aucun bot du compte ne porte encore, dans une couleur qui tourne (`pickCompanion`), sauf si le créateur en choisit une. Les modèles d'équipe (`server/templates/*.md`) nomment leurs compagnons (`companion=…` dans la ligne `look`).
- **Choix** : `web/src/components/CompanionPicker.tsx` : une forme parmi 18, puis une couleur parmi celles qui existent pour elle, rangées par famille ; la teinte de chaque pastille et la couleur d'accent de la discussion viennent de `COMPANION_TINT` (`web/src/lib/colors.ts`) (fenêtre « Créer un bot », Réglages du bot → Général → Apparence).
- **Affichage** : `web/src/components/Character.tsx` met l'image dans les mêmes calques animés que les autres personnages (respiration, travail, saut de joie, sommeil ; tout s'arrête si l'appareil demande moins d'animations). Les images sont des fichiers statiques (`/companions/…`), jamais dans les scripts ; le navigateur prend le fichier de 96 px pour les petits visages et celui de 256 px pour les grands ou les écrans fins. Le serveur les sert avec une semaine de cache.
- **Mobile** : `mobile/src/components/Character.tsx` charge la même image depuis le serveur du compte (`expo-image`, en cache sur le téléphone).
- **Fichiers d'équipe** : la ligne `look` porte `companion=<forme>-<couleur>` (`none` pour les types classiques).


### Réception hors ligne de la V1.0

Le catalogue officiel reste celui de `COMPANION_IDS` : 177 identifiants, 18 formes, 16 couleurs réparties par forme. Les 111 autres combinaisons théoriques et leurs candidats de production ne sont pas un critère de livraison et restent hors catalogue. Aucune régénération ni substitution de couleur.

La récupération historique contient 2 832 boucles essentielles (16 par identifiant) et les 18 bonus originaux du Cœur menthe. Les sauvegardes sources et les WebP 96/256 px doivent rester dans un stockage privé autorisé ; les archives de preuve et les planches de revue ne sont pas des archives de production.

Depuis un **worktree jetable, propre et non déployé**, avec les dépendances existantes installées et les 40 ZIP originaux reconstitués dans un répertoire privé hors dépôt, sous leur nom exact `<artifactId>-<name>.zip` :

```bash
python3 scripts/companions/higgsfield-recovery/assemble-original-candidate.py --list-original-archives > /chemin/prive/original-ledger.json
python3 scripts/companions/higgsfield-recovery/backup-archives.py --ledger /chemin/prive/original-ledger.json --destination /chemin/prive/archives --verify-only
python3 scripts/companions/higgsfield-recovery/assemble-original-candidate.py --archive-dir /chemin/prive/archives --stage /chemin/prive/stage-v1-neuf --apply-release
node --experimental-strip-types scripts/companions/audit-release-inventory.mjs --release --report=/chemin/prive/inventory-v1.json
npm run typecheck
npm run build
```

Le mode hors ligne ne dépend plus des archives temporaires GitHub Actions. L'assemblage contrôle les SHA-256, l'identité des références, les GIF historiques, les WebP et la matrice complète avant d'appliquer le manifeste et les fichiers au worktree. Le contrôle `--release` refuse tout catalogue incomplet, tout bonus manquant ou non officiel et toute animation déclarée sans ses deux tailles. Il exige 177 paires statiques et 2 850 paires animées, soit 354 WebP statiques et 5 700 WebP animés.

Ne pas publier le contenu brut des archives, ne pas committer automatiquement le worktree généré, ne pas déployer sur la seule foi d'un registre. Vérifier la réception artistique sur fonds clair/sombre et la lecture réelle dans tous les espaces Web et natifs ; tester les gestes et les états sur appareils physiques. Une compilation ou un inventaire réussi ne vaut pas validation visuelle ni production.
