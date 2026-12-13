# Sklubot Studio — plan de production vidéo

## Premier projet à réaliser après intégration

Un même voyage donne lieu à un vlog YouTube de 12 minutes, une bande-annonce de 45 secondes et trois formats courts de 20 à 40 secondes. Chaque version courte doit raconter une action complète. Les extraits sont choisis séparément. Les proportions de l’image ne déterminent pas le récit.

Exemple de demande dans Sklubot après déploiement

> Prépare un vlog YouTube de ma visite avec mes interventions, en conservant ma voix. Commence par le moment où je découvre la machine. Prépare aussi un Reel sur la matière et un Short sur le produit fini avec des plans différents. Présente les durées, les coupes et les éventuels doublons avant de créer les projets privés. Ne publie rien.

## État de la première version

Le nouvel outil partagé `video_studio_series` est enregistré avec les outils de projet. Il utilise les médias disponibles pour le bot et les vérifications de propriété du Studio. Son utilisation dépend de l’activation des outils de création de pages. Il n’existe pas de nouveau bouton dédié. L’entrée est la conversation et le résultat est une série de projets privés éditables dans le Studio existant.

| Étape | Fonction disponible dans le code | Vérification ou limite |
|---|---|---|
| Préparer | Inventaire local récursif reprenable, doublons exacts en option, erreurs par fichier | Les métadonnées ne décrivent pas le contenu d’une scène |
| Dérusher | Extraits H.264, audio AAC si disponible, conversion HDR, durée et taille contrôlées | Choisir les passages après visionnage, transférer les copies au bon bot |
| Écrire | Dix directions avec consignes, rythme des inserts et traitements visuels | Le bot choisit le récit et renseigne les temps, les titres et les extraits |
| Monter | Découpe longue, choix de cadrage par plan, transitions, repères, titres, sous-titres fournis | Les durées et pistes déclarées doivent être vérifiées sur les sources |
| Mixer | Voix, ambiance, effets fournis, musique et baisse de la musique sous la voix | Un fichier son autorisé est nécessaire pour chaque piste ajoutée |
| Adapter | YouTube horizontal, Reels, Shorts, TikTok, carré | Les variantes d’un même épisode conservent les mêmes coupes |
| Exporter | Projets privés, rendu MP4 existant sur bureau Linux, assemblage local de chapitres | L’assemblage est une commande distincte, hors serveur |
| Contrôler | Décodage complet, mesure de volume et de crête, tentative de correction lors de l’assemblage | Écouter chaque raccord, contrôler le cadre et le texte sur téléphone |

### Directions à répartir entre les épisodes

| Direction | Promesse de réalisation | Rythme indicatif des inserts muets |
|---|---|---|
| vlog | Une rencontre et un changement de point de vue | 5 s |
| douyin | Résultat immédiat, raccord de geste, explication | 1,3 s |
| cinema | Plan large, tension, révélation | 4 s |
| luxe | Matière, texture et espace autour du produit | 5 s |
| industriel | Suivre la matière de la machine au produit | 2,4 s |
| documentaire | Témoignages, chronologie et sons directs | 8 s |
| urbain | Mouvement entre lieux et accent musical | 1,8 s |
| voyage | Arrivée, découverte, rencontre et départ | 3,2 s |
| tutoriel | Résultat, étapes puis vérification | 7 s |
| manifeste | Visages, gestes et preuves visuelles | 3 s |

Ces directions combinent les fonctions existantes du Studio. Elles ne garantissent pas dix esthétiques uniques. Le logiciel signale les directions répétées et les plages source exactement identiques. Pour les formats courts, changer également l’ouverture, la question et la conclusion.

## Mode opératoire

1. Conserver les originaux. Utiliser un dossier privé distinct par voyage. Ne transmettre ni conversations personnelles, ni factures, ni coordonnées clients sans nécessité.
2. Sur le poste de montage, enregistrer `server/skills-library/montage-usine/files/media.py.txt` sous `media.py`. Python 3.10+, FFmpeg et FFprobe sont nécessaires. Les agents peuvent récupérer le texte via `video_workflow` avec `skill_id=montage-usine` et `editing_asset=media.py.txt`. Aucune exécution sur le serveur de l’application.
3. Analyser les dossiers et créer les extraits. Les données de reprise sont locales. Le hachage lit chaque octet. Le désactiver pour un repérage rapide. L’extraction commence à 8,5 secondes et dure 45 secondes dans cet exemple.

```sh
python media.py scan rushes inventaire --hash
python media.py extract original.mov prise.mp4 8.5 45
```

4. Importer les fichiers choisis. Employer les identifiants réels du bot. Pour un extrait, le temps zéro correspond au début de la copie. Si le son manque, déclarer la prise muette. Utiliser la transcription et la mesure de rythme du Studio quand elles sont disponibles.
5. Appeler `catalog`, puis `preview` pour contrôler les durées et les réutilisations. La prévisualisation est un calcul de montage. Elle ne lit pas les pixels ou les pistes et ne crée aucun fichier vidéo. Pour enregistrer, passer l’action à `create`. Si l’enregistrement échoue après plusieurs créations, reprendre uniquement les projets manquants.
6. Prévoir au plus 20 épisodes, 600 segments par épisode après découpage, 60 projets par lot. Un projet respecte les limites existantes de 300 secondes, 60 plans, 48 clips et 240 sous-titres. Les chapitres peuvent être plus courts. Les titres, effets et sous-titres prennent leurs temps depuis la sélection. Les prises longues sont réparties sans accélérer la voix. Donner la priorité aux frontières éditoriales avec `chapter`.
7. Après relecture, exporter les chapitres avec le même préréglage. Les assembler dans l’ordre en utilisant des noms de sortie neufs. Un rapport `review_mix=true` demande une correction humaine. L’objectif de contrôle interne est de −16 à −12 LUFS avec une crête ne dépassant pas −1 dBTP.

```sh
python media.py join vlog.mp4 partie-01.mp4 partie-02.mp4
python media.py audit vlog.mp4
```

### Exemple minimal pour l’outil

Les chemins et les temps sont illustratifs. Le texte du champ captions doit être transcrit à partir de la prise réelle.

```json
{
  "action": "preview",
  "episodes": [{
    "title": "Le premier roulage",
    "direction": "vlog",
    "platforms": ["youtube", "square"],
    "music": {"path":"uploads/musique.wav","seconds":80,"bpm":120},
    "shots": [
      {"media":"uploads/visite.mp4","from":2,"to":19,"sound":"voice","focus":{"x":0.44,"y":0.43}},
      {"media":"uploads/detail.mp4","from":1,"to":9,"sound":"silent","text":"Le premier passage"},
      {"media":"uploads/atelier.mp4","from":4,"to":8,"sound":"room"}
    ]
  }]
}
```

## Étapes de développement restantes

| Priorité | Travail | Critère d’acceptation |
|---|---|---|
| 1 — Intégration | Réconcilier la branche en cours avec le catalogue complet et le fournisseur Qwen, tester le bureau Linux puis déployer en préproduction | Deux comptes créent et exportent chacun un vlog et un vertical, aucun accès croisé, retour arrière testé |
| 2 — Gros volumes | Index local, vignettes basse définition, détection de scènes, transcription horodatée, reprise et file de rendu | Un test sur 500 Go et 20 films reprend après coupure sans doublon et comptabilise chaque fichier, y compris les refus |
| 3 — Montage narratif | Regrouper lieux, personnes et actions, conserver les phrases complètes, couvrir les coupes par des plans de détail, détecter les similitudes perceptuelles | Trois versions courtes ont des ouvertures et conclusions différentes, avec contrôle du taux de plans communs |
| 4 — Image | Comparer stabilisation, suivi de sujet, masques temporels, profondeur, ralenti interpolé et étalonnage par caméra | Contrôle sur cheveux, mouvements rapides, reflets, texte et occultations. Repli sans effet si le suivi décroche |
| 5 — Son | Isolation de voix, réparation, bruitages synchrones, piste d’ambiance continue, musique originale et pistes séparées | Compréhension sur téléphone, absence de clics et de rupture de musique entre chapitres, niveaux vérifiés après AAC |
| 6 — Création avancée | Raccords invisibles, transitions sur geste, animation graphique, intégration 3D Blender, couleurs cohérentes entre plans | Comparatif avant/après, durée de calcul et mémoire mesurées pour chaque effet |
| 7 — Apprentissage | Bibliothèque de préférences par compte, retour sur les coupes, comparaison de trois essais sur un lot inédit avec skill-distill | L’utilisateur accepte une référence et valide la reproduction. Les médias privés et préférences restent cloisonnés |
| 8 — Exploitation | Suivi des coûts, droits musicaux, limites de stockage, réessais, annulation et tableau de bord des rendus | Chaque sortie est traçable et vérifiée. Aucune publication sans instruction explicite |

Les outils d’IA externes et les poids des modèles restent à qualifier selon leur licence, leur consommation et la confidentialité des fichiers. Les étapes ci-dessus ne sont pas annoncées comme terminées. Aucune date de déploiement n’est présumée.

## Musique et contrôle du montage

Dans video_studio_series, choisir `finish: "produced"` et joindre la piste musicale au projet. La création dans ce mode refuse une musique absente. La prévisualisation sert à vérifier le plan. Sans choix explicite et sans piste, le résultat reste un brouillon. Choisir `finish: "direct"` pour un film volontairement en son direct. Vérifier les droits, la durée et le mix à l’écoute.

Ouvrir montage-usine avec video_workflow puis lire composition.md, samples.py.txt et orchestra.py.txt via skill_file. Le bot écrit les notes et les nuances selon le film. Le moteur local interprète la partition avec des échantillons. Le téléchargement de la banque est séparé. La commande scout de media.py fournit des suggestions de coupes à revoir sur les images.

Validation locale sur b6afc4ea sous Windows avec TypeScript et 28 tests ciblés. Vérifier les interactions avec la PR 136 avant intégration. Le parcours dans le Studio Linux reste à tester avec deux comptes. Aucune migration de données. Pour revenir en arrière, annuler le commit de cette fonctionnalité et redéployer la version précédente. Conserver les projets privés existants.

## Option de composition dans le Studio vidéo

Exemple de commande dans le chat du bot propriétaire

> Monte cette visite en Reel de 30 secondes et compose une instru hip-hop au piano. Laisse respirer les passages parlés et termine sur le produit.

Le champ facultatif `compose_music` reçoit une direction musicale dans les outils existants video_studio_create, video_studio_update, video_studio_plan et, par épisode, video_studio_series. La piste principale éditable ou le clip de série reste dans le Studio vidéo. Aucun nouvel écran ou service musical public. Pas de génération pour le simple aperçu de série. Un fichier fourni et la composition sont exclusifs. Le remplacement de la bande principale nécessite `replace_music: true` et la version courante. Une série utilise un fichier par épisode partagé entre formats et chapitres. Pour un clip de série déjà monté, refaire l’épisode avec sa nouvelle direction musicale.

L’opérateur peut relier le serveur à une instance locale de [l’API ACE-Step](https://github.com/ACE-Music/ACE-Step-1.5/blob/main/docs/en/API.md) sur la même interface de boucle locale. Définir STUDIO_ACESTEP_PORT au port de cette instance et, si nécessaire, STUDIO_ACESTEP_KEY dans les secrets serveur. Sans port, la génération reste désactivée. Le moteur et ses poids sont à installer séparément. Ne pas exposer l’API publiquement. Aucun envoi de rushes ni de données de compte au moteur. Seuls le brief musical, la durée et les paramètres instrumentaux sont transmis. Un calcul à la fois par processus, délai de trois minutes par demande. Un arrêt côté client n’annule pas forcément le calcul sur le moteur.

Seules les demandes directes du propriétaire sont admises. La piste WAV PCM 16 bits ou flottante 32 bits est vérifiée, ajustée à la durée du montage avec un fondu de sortie, convertie en PCM 16 bits puis marquée comme audio IA et conservée dans audio/ du bot. Les fichiers déjà produits restent privés dans la bibliothèque si un autre épisode échoue. Instrumental de cinq minutes maximum. Sur les formats très courts le moteur produit au minimum dix secondes et le montage en utilise la partie nécessaire. La précision des accents, la fin et le mix restent à contrôler sur le rendu. Aucune migration. Désactiver la génération en retirant le port puis redémarrer le serveur. Les pistes enregistrées restent lisibles. Pour retirer l’option, annuler le commit d’intégration.

Tests locaux avec serveur HTTP simulé pour les quatre commandes, absence de moteur, aperçu, cloisonnement des comptes, piste trop courte ou muette et refus de redirection vers une adresse externe. Qualification réelle du moteur et export Linux à effectuer avant déploiement.

## Préécoute dans le panneau Musique

Dans Film → Musique → Composer pour cette vidéo, décrire les instruments et lancer la génération. Sur téléphone, Musique ouvre les mêmes réglages. Le bouton d’ajout ou de remplacement modifie le montage avec historique et sauvegarde automatique. La préécoute seule ne modifie aucune version. La proposition reste dans la bibliothèque audio du bot. Un changement de version invalide la proposition affichée.

La route POST /bots/:id/video-studio/score reçoit le nom, la version et la direction musicale. Le serveur lit la durée du montage privé et vérifie le propriétaire, le bot et la version avant la génération. Aucune adresse de service ni durée n’est choisie par le navigateur. Les tests de navigateur utilisent le film de démonstration et son audio de test. Vérifier séparément le service réel sur la machine du serveur avant activation. La carte graphique du navigateur distant ne sert pas au calcul.

Pour les installations à faible mémoire vidéo, précharger les poids sur SSD avec ACESTEP_NO_INIT=false, ACESTEP_INIT_LLM=false et ACESTEP_OFFLOAD_TO_CPU=true. Vérifier la mémoire disponible et attendre la fin du chargement avant la première demande. La génération n’est activée que sur un serveur avec un moteur local configuré.
