# Boule violet — recette expérimentale

Référence interne [WebP](../../web/public/companions/256/boule-violet.webp). Aucun GLB correspondant identifié dans la branche. R2 privé non vérifié. Reconstruction procédurale Blender 5.3 sans transfert externe. Three.js MIT. Conserver les droits et restrictions du visuel source.

| Domaine | Résultat |
|---|---|
| Web | Sélectionner Boule violet avec ?plush dans l’URL. Deux rendus simultanés maximum. Conserver le WebP en secours. |
| Volume | Deux GLB proches de 1,27 et 0,34 Mo. Validateur glTF 0 erreur chacun, remarques dont UV inutilisés. Fibres trop régulières, direction artistique à revoir. |
| Mouvement | Réutilise les humeurs existantes. Captures Chromium du moteur isolé ci-dessous. |
| Voix | Track v1 en secondes, poses horodatées, estimation par énergie sans reconnaissance phonétique. Appeler bindVoice avec le même identifiant que mount et le média réel puis libérer à la fin. Branchement TTS, dérive et alignement NON VALIDÉS. |
| Reste | Profils par compte, personnalisation, intégration RN à faire. Parcours complet, conversation longue, FPS, mémoire, chargement, Windows natif, Android et iOS NON VALIDÉS. |

Depuis la racine lancer `blender -b -t 3 -P scripts/companions/plush.py` dans une copie de travail. Contrôler web/public/companions/plush/rig.json et les deux GLB. Exécuter `node --experimental-strip-types --test web/scripts/plush.test.mjs`. Comparer au WebP à taille identique avant toute extension.

![Repos](idle.png) ![Réflexion](think.png)

Après validation visuelle seulement, isoler les paramètres de silhouette, membres et palette par référence, ajuster rig et morphes individuellement, exporter les deux niveaux puis répéter validation et recette physique. Coût externe de génération locale 0 € hors travail et matériel. Temps par modèle à chronométrer sur le prochain exemplaire autorisé. Aucun crédit Tripo utilisé.

## Transfert expérimental des WebP locaux

Depuis la racine avec Python et Pillow puis Blender 5.3, choisir des sorties hors dépôt.

    python scripts/companions/measure_webp.py D:/ollobu-tools/catalog.json
    blender -b --python-exit-code 1 -P scripts/companions/transfer.py -- D:/ollobu-tools/catalog.json D:/ollobu-tools/Boule.blend

Boule violet utilise la version 256 px. Les 16 marqueurs de la timeline à 100 images/s séparent les humeurs. Le centre et les dimensions pilotent l’os body. Les zones sombres donnent des estimations pour blinkL, blinkR et jawOpen. Contrôler chaque boucle face à sa référence avant export, notamment les occlusions et les expressions asymétriques. Ce transfert ne remplace aucun fichier du lecteur. Les familles par nom restent à confirmer par inspection des silhouettes.
