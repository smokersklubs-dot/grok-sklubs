# Collection de compagnons peluche - 216 variantes

## Ce que cette version apporte

La collection reprend les 18 silhouettes illustrées retenues et les décline dans 12 couleurs. Les 216 choix sont des portraits issus de neuf planches PNG. Ils enrichissent le panneau compagnon du chat et sa sélection d'apparence. Ce sont des illustrations avec une présentation réactive dans l'interface ; les 18 modèles 3D avec fourrure ne sont pas encore produits.

| Groupe | Formes |
| --- | --- |
| 01-06 | Boule, Poire, Cube, Nuage, Capsule, Haricot |
| 07-12 | Cœur, Étoile, Lune, Triangle, Trèfle, Galet |
| 13-18 | Champignon, Éclair, Anneau, Losange, Fantôme, Flamme |

| Palette | Couleurs |
| --- | --- |
| Pastels | Violet, Menthe, Bleu ciel, Rose |
| Vives | Rouge cerise, Orange mandarine, Jaune soleil, Vert émeraude |
| Contrastes | Turquoise, Bleu nuit, Blanc perle, Noir charbon |

Le choix reste explicite. Les profils 3D et les avatars déjà présents sont conservés. Une sélection peluche ne réécrit pas le profil Factory du compte et du bot concernés.

## Organisation des visuels

Les neuf sources résident dans `web/public/companions/plush/`. `catalog.mjs` décrit les formes, couleurs, palettes et rectangles de chaque portrait. `getPlushSprite()` associe une sélection validée à une source PNG et à un `viewBox` SVG. Un `clipPath` propre au portrait limite aussi le dessin à ce rectangle : le centrage `meet` ne doit pas laisser apparaître une case voisine dans les marges. La première colonne possède, lorsque nécessaire, un bord gauche par rangée pour exclure les libellés longs tout en conservant les formes larges. Les PNG d'origine ne sont ni recolorisés ni réenregistrés et restent disponibles dans le dépôt.

Cette méthode conserve l'apparence des illustrations. Elle ne crée ni maillage, ni volume observable sous plusieurs angles, ni poils animés. La résolution et le fond des portraits restent ceux des images sources. Les pastilles du sélecteur servent de repères de couleur ; l'éclairage et la texture du rendu illustré peuvent faire varier la teinte perçue.

## Sélection locale, validation et compatibilité

`selection-storage.mjs` enregistre uniquement `{schemaVersion: 1, shapeId, colorId}`. La clé est `sklubot.plush.selection.v1:` suivie de `JSON.stringify([accountId, botId])`. Les comptes et bots ont donc des espaces distincts, y compris lorsque leurs identifiants contiennent des séparateurs.

La lecture et l'écriture rejettent les identifiants vides, formes ou couleurs inconnues, champs supplémentaires, JSON malformé, contenu trop long et versions non reconnues. Une écriture invalide conserve le choix précédent. Une panne ou un quota du stockage est remonté au composant appelant. Effacer un choix peluche ne supprime pas le profil 3D.

La préférence appartient au navigateur et au compte/bot sélectionnés. Elle n'est ni synchronisée entre appareils ni sauvegardée dans la base serveur. Cette séparation de clés organise les préférences locales ; elle ne protège pas contre une personne ayant accès au stockage du navigateur.

## États réactifs et mouvement réduit

La présentation réutilise les états du compagnon et les événements de chat/appel déjà disponibles. Une animation de réflexion, de parole ou de réussite reflète un état d'interface. Elle ne prouve ni qu'un LLM est connecté, ni qu'une tâche a réussi, ni qu'un appel vocal authentifié a été effectué.

La préférence `prefers-reduced-motion` doit neutraliser les animations non essentielles. La sélection, les libellés, le focus et le retour d'état doivent rester utilisables sans mouvement. La galerie et ses scénarios simulés servent à vérifier l'interface ; un message réel et un appel vocal avec un bot authentifié restent des essais distincts.

## Reprise et qualification par Claude

Le travail se trouve sur `feat/plush-collection-216`, empilé sur la branche de la PR #84. Conserver cette relation lors de la revue. Aucun de ces fichiers n'atteste une fusion dans `main`, un déploiement ou une disponibilité dans l'application Android native.

1. Lire `CLAUDE.md`, ce document et le diff de la branche. Vérifier la révision, le statut Git et la base de la PR avant de modifier le code.
2. Installer les dépendances depuis le lockfile avec `npm ci`. Exécuter les contrôles ci-dessous. Le test des atlas lit les dimensions réelles des PNG et vérifie les 216 routes ; il ne remplace pas l'inspection visuelle des portraits.
3. Dans le vrai panneau du chat, parcourir les trois groupes et les trois palettes. Vérifier sélection, fermeture/réouverture, changement de compte/bot, conservation du profil 3D, gestion d'erreur du stockage et restauration de l'apparence habituelle.
4. Contrôler clavier, focus, libellés, cibles tactiles, thèmes et mouvement réduit. Observer le rendu sur ordinateur et smartphone physiques, puis les états d'un message et d'un appel authentifiés. Distinguer ces observations des scénarios de galerie.
5. Reporter les commandes réellement exécutées et leurs résultats sur la révision examinée. Les qualifications antérieures de la PR #84 ne valident pas automatiquement cette extension.

```bash
node --test web/scripts/plush-collection.test.mjs web/scripts/companion-live.test.mjs
npm run typecheck -w web
npm run build -w web
npm run check:bundle -w web
npm run check:i18n
node --test web/scripts/touch-targets.test.mjs
```

Les contrôles navigateur existants du compagnon sont documentés dans `tools/character-lab/VALIDATION.md`. Exécuter les scénarios adaptés au diff, puis conserver les captures et résultats de cette révision. L'émulation d'un viewport mobile ne suffit pas à valider Safari, un Samsung ou un iPhone physique, ni les performances GPU et mémoire sur une longue session.

## Qualification de cette livraison

Contrôles locaux exécutés le 8 décembre 2026 :

- 23 tests ciblés réussis : catalogue et stockage peluche (10), états et profils du compagnon existant (10), règles de cibles tactiles (3).
- Types web et serveur, compilation web et contrôle du bundle de production réussis. La page `?dev=plush` est réservée au développement.
- Contrôles des sept langues (19 tests), taille des fichiers et liens de documentation réussis.
- Character Lab : 23 tests unitaires, compilation et 14 tests d'intelligence sur fixtures réussis. Ces fixtures ne sont pas un essai d'un modèle connecté.
- Suite web générale : 213 réussites, 60 ignorés, aucun échec. La suite serveur complète n'est pas qualifiée ici : le lanceur rencontre une restriction IPC, puis l'essai avec le chargeur direct rencontre des prérequis d'environnement manquants et a été interrompu.

Le navigateur local échoue au démarrage avec `socket() failed: Operation not permitted`. Aucun résultat visuel local n'est revendiqué. La qualification navigateur a été réalisée dans GitHub Actions sur le commit de code `ba8150616e943299b9938e38c303a563ef767892`, après correction des fenêtres et du clip SVG :

| Contrôle GitHub Actions | Résultat |
| --- | --- |
| [Live Companion V5, run 47949935483](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47949935483) | Types, build, bundle, 19 tests i18n, 23 tests Node et **10 scénarios Chromium réussis** |
| [Character Lab 3D, run 47949935429](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47949935429) | Qualification réussie, dont les **5 scénarios navigateur** du laboratoire existant |

Les cinq nouveaux scénarios couvrent la page de comparaison, l'application explicite et le retour au profil 3D, l'isolation des comptes, les états/audio du bon bot, le clavier et le viewport mobile. Ils vérifient aussi la reprise après une erreur du lecteur audio et le passage au mouvement réduit. Les événements et appels de ces scénarios restent simulés.

L'[archive de preuve](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47949935483/artifacts/16116704963) contient 27 captures, dont 12 grilles de 18 portraits. Les **216 cadrages ont été examinés visuellement** : aucun voisin, libellé de planche ou séparateur parasite visible ; corps, visages, bras et pieds conservés à l'échelle de l'interface. Trois captures sans retouche sont conservées ici, avec leur [provenance](plush/evidence/provenance.json) :

- [Sélecteur et 18 formes sur ordinateur](plush/evidence/collection-desktop.png).
- [Dialogue de sélection à 390 px](plush/evidence/picker-mobile.png).
- [Compagnon appliqué dans la galerie de chat](plush/evidence/companion-in-chat.png).

La proposition est la [PR #89](https://github.com/smokersklubs-dot/grok-sklubs/pull/89), en brouillon sur #84. Les preuves ci-dessus portent sur le commit de code indiqué ; l'ajout ultérieur de ce bilan et des captures ne change pas le code exécuté. La CI générale du dépôt est un contrôle distinct : son résultat global n'est pas revendiqué ici. Aucun déploiement, essai sur téléphone physique ni appel authentifié n'est attesté par ces captures.

Pour ouvrir la démonstration après installation, lancer `npm run dev -w web -- --host 127.0.0.1 --port 5190`, puis ouvrir `http://127.0.0.1:5190/?dev=plush&lang=fr`. Les boutons d'état de cette page sont explicitement simulés. Dans le chat, utiliser le menu du bot, « Afficher le compagnon », puis « Choisir un compagnon ».

## Étape suivante : véritables personnages 3D à fourrure

1. Préparer pour chaque silhouette des références face, trois quarts, profil et dos, puis valider les proportions et les yeux avant la fabrication.
2. Construire 18 modèles Blender avec maillages, UV, rig, paupières et morphs d'expression. Les 12 couleurs deviennent des variantes de matériaux ; il n'est pas nécessaire de sculpter 216 corps séparés.
3. Développer une fourrure adaptée au rendu ciblé. Vérifier une version détaillée pour le studio et une version légère pour le navigateur/mobile, avec niveaux de détail et mesure des coûts réels.
4. Exporter et réimporter les GLB, vérifier orientations, textures, matériaux, morphs et animation des yeux. Le pipeline NOVA constitue une référence technique ; ses validations ne s'étendent pas automatiquement à ces nouvelles formes.
5. Raccorder le modèle à la présentation live sous une option explicite, conserver le portrait comme repli et comparer aux illustrations. La rotation, la synchronisation vocale, la fidélité de la fourrure et la fluidité doivent être observées sur appareils réels avant de qualifier la collection 3D.


## C01–C04.6 — Sauvegarde volontaire sur le compte (9 décembre 2026)

Le stockage local existant reste le comportement par défaut. Deux commandes explicites dans le panneau compagnon permettent maintenant de sauvegarder le portrait sélectionné sur le serveur du compte et de le restaurer sur un autre navigateur. Un choix null enregistré signifie retour au profil habituel ; une préférence jamais configurée ne modifie pas le choix local. Le serveur valide les 18 formes et 12 couleurs, vérifie la propriété du bot sur chaque requête GET/PUT /bots/:id/plush-preference et conserve la préférence dans SQLite. Le profil Factory, l'apparence native du bot et le choix d'activer le GLB restent indépendants. Aucun asset, audio, secret ou appel Tripo ne transite par ces routes. Le client annule les requêtes à la fermeture, vérifie le compte attendu et signale les erreurs de stockage ou de réseau. Les libellés de cette tranche sont FR/EN, anglais par défaut pour les autres langues. Deux scénarios serveur sont écrits, non exécutés dans cette tranche ; qualification du build et des interactions navigateur multi-appareils requise. Aucune fusion, aucun déploiement, aucun crédit Tripo/ElevenLabs consommé.
