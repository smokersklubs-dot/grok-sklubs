# Composer pour un film

Procédure commune à tous les bots du Studio. Pour une commande musicale, préparer une partition originale ou une piste autorisée avant de présenter un résultat fini. Si aucun moyen de produire une piste de qualité n’est disponible, nommer clairement le brouillon et le travail manquant. Une piste audio ou un niveau sonore mesuré ne prouvent pas la présence de musique.

## Intention et repères
- Chronométrer la première image, le geste central, les paroles utiles, les changements de lieu et la dernière image. Choisir les moments où le son direct doit prendre la place de la musique.
- Consigner durée, mesure, tempo, tonalité, caractère, effectif, intensité, droits et provenance. Définir les secondes à viser avant de calculer les temps. Pour un tempo fixe, compter les temps depuis l’origine et traiter la fin comme une phrase musicale.
- Écrire un motif de trois à cinq notes. Préparer une réponse qui en déplace le registre ou le rythme. Donner à la basse une trajectoire propre. Composer la résolution puis retirer des instruments dans les passages où l’image ou la voix prend la parole.
- Exemple de construction pour 18 secondes à 120 BPM en 4/4. Mesures 1 et 2, piano et violoncelles. Mesures 3 et 4, réponse de flûte et harpe. Mesures 5 à 7, contrechant des violons et figures d’alto. Mesure 8, suspension suivie d’une respiration. Mesure 9, retour au motif et résonance. Écrire un nouveau thème pour chaque sujet.

## Choix de production
- Privilégier des prises instrumentales sous licence ou une banque acoustique dont la provenance est connue. Pour les cordes, varier les attaques et alterner les prises répétées. Respecter les tessitures et ménager les respirations des vents. Éviter les boucles identiques et les timbres d’oscillateurs par défaut.
- Pour le moteur local, récupérer les textes orchestra.py.txt et samples.py.txt via video_workflow, skill_id montage-usine, skill_file. Les lire et les enregistrer sur le poste de montage sous orchestra.py et samples.py. Prévoir Python, NumPy, SciPy et SoundFile. Ne pas exécuter sur le serveur API. Les échantillons VSCO sont externes et facultatifs. Si leur téléchargement public est autorisé, lancer python samples.py dans un répertoire neuf. Les objets audio sont vérifiés par rapport aux références Git épinglées. Aucun rush n’est envoyé.
- Créer score.json. Exemple de syntaxe pour une mesure, à développer avec une vraie partition. Les champs d’une note sont instrument, position en temps, hauteur MIDI, durée en temps, gain, panoramique de −1 à 1. Instruments disponibles pn piano, vc violoncelles, cs violoncelles courts, vn violons, va altos courts, hp harpe, fl flûte, tm timbales, cy cymbale.

```json
{"bpm":100,"beats":4,"notes":[["vc",0,38,4,0.04,0.2],["pn",0,62,2,0.07,-0.1],["hp",1.5,69,2.5,0.04,0.4]]}
```

- Lancer python orchestra.py. Écouter score.wav, contrôler l’accord et les transpositions, reprendre les voix trop mécaniques. Pour les formats longs, travailler en séquences et conserver les raccords. Si la durée musicale dépasse le plan, utiliser les dernières secondes pour la respiration ou modifier le tempo, sans couper une phrase parlée.
- Un fournisseur externe de musique peut remplacer ce rendu si le propriétaire l’a autorisé et si les coûts et les droits d’usage sont vérifiés. Ne jamais présenter un prompt ou un fichier MIDI seul comme un mix final.

## Validation
1. Écouter le début, le développement et la résolution sans les images. Distinguer réellement mélodie et accompagnement. Vérifier les bruits de coupe, le souffle, les basses et la dynamique.
2. Charger la piste dans la bibliothèque du bon bot. Pour video_studio_series, choisir finish produced, renseigner music.path, sa durée réelle et le tempo ou les temps mesurés. Conserver la voix avec sound voice, les machines avec room, les inserts sans son avec silent. Poser les effets aux raccords illustrés. Préserver les silences intentionnels.
3. Vérifier le fichier exporté, pas seulement la piste source. Mesurer avec media.py audit, écouter en mono et au casque, comparer avec les sons directs, regarder les effets image par image. Signaler les contrôles réellement faits. Ne pas livrer un test d’assemblage comme un film habillé.
4. Archiver la partition, le mix sans bruitages, les pistes séparées si disponibles, les droits et les réglages. Ne reprendre aucune mélodie de référence.

## Références de travail
- https://github.com/m4bwav/musicwright/blob/main/skills/musicwright-compose/SKILL.md
- https://github.com/SJY051/music-composition/blob/main/SKILL.md
- https://github.com/elevenlabs/skills/blob/main/music/SKILL.md
- https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e

Procédure originale. Ces références ne sont pas des plugins installés. Aucun compte externe ni abonnement n’est requis pour utiliser une piste locale.
