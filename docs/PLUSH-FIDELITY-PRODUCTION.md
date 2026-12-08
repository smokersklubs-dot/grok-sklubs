# SKLUBOT — produire des compagnons fidèles aux images

## Objectif de cette passe

Sylvain demande une apparence aussi proche que possible des images approuvées : même silhouette, mêmes proportions du visage et même fourrure douce. Le fonctionnement du pilote précédent fournit une base d'interaction ; ses tests réussis ne constituent pas une réception artistique.

La priorité est **Boule 01 en violet**, puis les douze couleurs du même personnage. Les dix-sept autres formes et les accessoires suivent après réception de ce maître. Cette passe conserve une voie 3D complète. Une option 2.5D est décrite séparément pour les usages où la fidélité de la vue frontale prime sur la rotation.

« Pixel close » désigne ici une fidélité visuelle contrôlée. Une image frontale seule ne détermine pas les volumes cachés, le profil ou le dos. Ces vues doivent être définies et approuvées ; elles ne peuvent pas être présentées comme retrouvées à l'identique.

## Références et écarts constatés

### Définition des sources

| Source | Donnée vérifiée | Conséquence pour la production |
| --- | --- | --- |
| Atlas `web/public/companions/plush/01-06-pastels.png` | 1 086 × 1 448 pixels | Planche de comparaison des couleurs ; ce n'est pas un portrait individuel de cette définition. |
| Boule violet dans le registre `catalog.mjs` | Fenêtre `x = 130…366`, `y = 165…371`, soit 236 × 206 pixels | Un affichage beaucoup plus grand agrandit une petite source. Il ne restitue pas de détails absents. |
| Planche originale retrouvée, « SKLUBOT : six compagnons tout doux.png » | 1 536 × 1 024 pixels ; Boule occupe une zone d'environ 430 × 380 pixels, estimée sur la planche | Source plus utile pour la sculpture et le groom. La zone utile de Boule n'est toujours pas un portrait individuel de 1 536 pixels. |

La planche originale a été retrouvée dans les fichiers du projet, puis examinée. Les deux planches ne doivent pas être considérées comme des références interchangeables au pixel près : retenir explicitement l'image maître pour chaque comparaison. Conserver les originaux, leur nom et leur empreinte dans le relevé de production. Une éventuelle source plus grande ou recréée doit être identifiée comme telle ; un agrandissement génératif ajoute des détails interprétés.

### Ce qui différait dans le premier pilote

Les dimensions ci-dessous décrivent le code de la révision `82c068fc6e4ccf315f7e9e67f28e6fe553553a8b`, avant la présente passe. Elles ne décrivent pas un résultat déjà corrigé.

| Élément | Constat | Correction à recevoir |
| --- | --- | --- |
| Yeux | Rayon horizontal du blanc `.165`, rayon horizontal du corps `.84` : le diamètre d'un œil représente environ 19,6 % de celui du corps géométrique. La pupille est convexe et ajoutée devant. | Recaler taille, espacement et profondeur sur la référence choisie ; réduire l'impression d'yeux rapportés. |
| Contour des yeux | Dans le pilote, anneau clair large et saillant. Dans les références, le contour paraît plus intégré au visage ; son épaisseur varie entre les deux planches. | Faire correspondre la référence maître sans copier le réglage d'une autre planche. |
| Bouche | Sourire plus démonstratif dans le pilote, posé sur le devant du volume. | Recaler largeur, hauteur, courbure et profondeur ; conserver le sourire en pose neutre. |
| Membres | Pieds très lisibles dans le pilote ; bras levé partiellement confondu avec le corps. | Raccourcir visuellement les pieds selon la référence et dégager la main levée. |
| Fourrure | Rubans opaques, normales simples et variation de luminosité aléatoire par brin dans `boule-fur.mjs`. Aspect piquant observé sur les captures. | Construire un pelage dense et orienté, avec des mèches souples, des ombres de racine et un contour doux. |
| Éclairage | La matière claire et les reflets renforcent certains écarts du visage et du pelage. | Comparer sous un studio fixe ; régler lumière et matière ensemble. |

Les descriptions visuelles sont des observations, pas des mesures automatiques. Une augmentation du nombre de brins ne corrige pas à elle seule leur largeur apparente, leur orientation, leur matériau ou l'éclairage.

## Pipeline 3D retenu

### 1. Verrouiller la référence et le cadrage

Retenir la Boule violette de la planche originale comme candidat maître, en gardant l'atlas du catalogue à côté pour vérifier la continuité d'identité. Consigner la référence finalement retenue dans le tableau de résultats. Ne pas faire la moyenne de deux dessins sans le signaler.

Préparer une vue neutre : personnage de face, yeux ouverts, sourire fermé, regard centré, bras dans la pose de la référence, aucune respiration et aucun mouvement de caméra. Aligner le centre du corps et la ligne de sol. Conserver le même rapport d'image et une échelle commune pour les comparatifs.

Relever séparément la boîte du corps et celle du personnage complet. Les mains levées et les brins de contour ne doivent pas fausser les mesures du visage. Annoter au minimum les centres des yeux, leurs dimensions, le centre et la largeur du sourire, les extrémités des pieds, la main levée et le sommet du corps.

### 2. Produire le maître Blender et son groom

Le script `tools/character-lab/blender/build_boule_master.py` est préparé pour cette passe. Son existence ou son exécution ne signifie pas que le modèle est déjà reçu. Consigner la version de Blender, la commande exacte, les fichiers produits et le résultat visuel après exécution. Le laboratoire vise Blender 4.3.2 ; ne pas recopier une API d'une version ultérieure sans vérification.

Le fichier maître de production devra réunir les éléments suivants. L'étude statique livrée dans cette passe ne les réalise pas encore tous ; son périmètre exact figure dans le relevé final.

- le corps, les bras et les pieds avec des volumes ajustables ;
- les yeux, les paupières et la bouche comme éléments animables distincts ;
- un pelage attaché aux surfaces, avec direction, longueur, épaisseur et regroupement des mèches contrôlés ;
- un studio et une caméra de référence enregistrés ;
- les douze teintes et un masque qui protège le visage de la recoloration ;
- des noms stables pour les éléments et les futurs points d'attache.

Coiffer le pelage par zones : sommet, joues, ventre, bras et pieds. Réduire les mèches qui traversent les yeux ou la bouche. Donner une direction cohérente au pelage tout en évitant les rangées régulières et les pointes identiques. Les outils de coiffage par courbes de Blender servent à ce travail de forme ; la densité seule n'est pas le critère de qualité. [Source : coiffage des courbes, Blender 4.3](https://docs.blender.org/manual/it/4.3/sculpt_paint/curves_sculpting/introduction.html).

### 3. Recevoir le rendu du maître dans Cycles

Produire un rendu de face neutre, puis trois quarts, profil et dos. Les nouvelles vues sont des propositions artistiques à examiner. Conserver le rendu brut et les paramètres ; un débruitage ou une réduction de taille doit être signalé.

Contrôler d'abord silhouette et visage, puis pelage, couleur, éclairage et ombre de contact. Comparer à taille d'affichage égale, avec une vue rapprochée du visage et du contour. Un rendu Cycles satisfaisant est un maître visuel ; il ne prouve pas encore que le navigateur reproduit ce rendu.

### 4. Fabriquer la version GLB pour le navigateur

Préparer une version allégée du corps, un rig pour les mouvements du corps et des membres, et des morphs ou éléments articulés pour les paupières et la bouche. Prévoir au moins un niveau de détail compact et un niveau de détail supérieur, puis mesurer leurs coûts réels.

Le groom du maître doit être adapté au rendu temps réel. Une piste de production consiste à créer des **cartes de mèches** : petits maillages portant des textures de couleur, transparence, relief et occlusion calculées à partir du maître. Leur placement, leur densité et leurs contours doivent être reçus dans le navigateur. Ce choix est une proposition de fabrication, pas une conversion déjà réalisée.

L'export glTF de Blender prend en charge les maillages, textures, transformations, os et valeurs de morphs. Les courbes et les autres données non maillées ne sont pas conservées telles quelles ; les matériaux et animations pris en charge ont également des limites. Il faut donc vérifier le fichier exporté, ses textures et ses animations après réimportation. [Source : glTF dans Blender 4.3](https://docs.blender.org/manual/en/4.3/addons/import_export/scene_gltf2.html).

Éviter de convertir aveuglément tous les poils du rendu Cycles en géométrie dense. Conserver le fichier maître pour la qualité et un asset distinct pour l'application. Chaque livraison doit inclure le GLB, les textures nécessaires, le manifeste de teintes, la version du générateur et les preuves de réimportation ; aucun fichier externe requis ne doit manquer au téléchargement.

### 5. Comparer le rendu WebGL au maître et à l'image

Le comparateur doit proposer la référence, le rendu et une superposition réglable, avec une pose neutre reproductible. Éviter un recadrage automatique différent à chaque capture. Conserver les mêmes dimensions de canvas, ratio de pixels, caméra, lumière, exposition, fond et couleur entre deux révisions.

Garder WebGL2 pour cette passe tant qu'un défaut concret ne justifie pas une migration. WebGPU ne corrige ni la sculpture ni la fourrure. La documentation Three.js précise que les personnalisations `onBeforeCompile()` et `ShaderMaterial` demandent un portage vers les matériaux à nœuds/TSL pour `WebGPURenderer`. [Source : migration Three.js](https://threejs.org/manual/pages/webgpurenderer).

Pour les cartes transparentes, examiner les chevauchements, les halos, le scintillement et les bords sous plusieurs fonds. `alphaHash` peut introduire du grain ; `alphaToCoverage` dépend d'un contexte avec MSAA. Ces options sont à tester dans le renderer effectivement utilisé. [Source : matériaux Three.js](https://threejs.org/docs/pages/Material.html).

### 6. Décliner la collection, puis les accessoires

Après réception de Boule, produire les dix-sept autres formes en conservant leur silhouette propre. Les formes creuses ou complexes demandent leur géométrie dédiée. Réutiliser les comportements et conventions de rig quand ils conviennent, sans imposer le même volume à toutes les formes.

L'objectif est dix-huit modèles avec douze variantes de matériau, soit 216 choix. Les couleurs doivent être vérifiées sur les images correspondantes : un simple décalage de teinte n'est pas une preuve de conformité. Les yeux, le sourire et la langue gardent leurs propres matériaux.

Ajouter ensuite les accessoires : un petit élément de tête, puis des éléments latéraux ou un casque, enfin les lunettes. Adapter chaque accessoire à chaque silhouette ; les noms communs de points d'attache ne prouvent pas l'absence de collision ni la lisibilité du visage.

## Critères d'acceptation à relever

Ces cibles de travail sont proposées pour organiser la réception. **Elles ne sont pas des résultats obtenus.** Mesurer uniquement après choix d'une référence unique, alignement et arrêt des mouvements. Si l'annotation de la source est trop incertaine, indiquer cette incertitude et refaire le relevé.

| Contrôle | Méthode et cible de travail | Preuve à conserver |
| --- | --- | --- |
| Pose de comparaison | Face neutre, regard centré, même pose des bras, même échelle et ligne de sol. Les commandes de pause doivent stabiliser l'image. | Paramètres et capture reproductible. |
| Proportions du corps | Comparer largeur/hauteur du corps sans mains ni ombre ; viser un écart inférieur à 3 % sur ce rapport avant de travailler les détails. | Boîtes annotées et calcul du rapport. |
| Centres des yeux et du sourire | Relever leurs positions dans le repère du corps ; viser un écart inférieur à 2 % de la largeur ou hauteur du corps pour chaque coordonnée. | Landmarks de référence et du rendu, avec unités et incertitude. |
| Taille des yeux et de la bouche | Comparer séparément les dimensions normalisées ; viser un écart inférieur à 5 % de la dimension du trait de référence. | Tableau par trait ; ne pas compenser un œil trop grand par un recadrage. |
| Silhouette | Superposition du corps et des membres ; rechercher les écarts localisés au sommet, aux flancs, à la main levée et aux pieds. | Contours ou masques du personnage seul, hors ombre et texte. |
| Fourrure | Réception visuelle : densité, direction des mèches, racines, douceur du contour ; absence de mèches qui traversent le visage et de surface nue involontaire. | Gros plans du visage, ventre et contour, plus comparaison en mouvement. |
| Couleurs difficiles | Vérifier blanc perle et noir charbon sur fonds clair et sombre ; le visage et la silhouette restent lisibles. | Captures sous les deux fonds, éclairage identique. |
| Animation | Clignement complet sans disparition incohérente, bouche sans détachement, regard borné, toucher sans collision ; pause, mouvement réduit et suspension hors écran conservés. | Courte vidéo réelle et résultat des scénarios fonctionnels. |
| Profil mobile | Mesurer sur un appareil physique identifié : navigateur, résolution, ratio de pixels, LOD, mémoire disponible si mesurable, temps de frame et durée d'essai. | Relevé de profil, vidéo et éventuelles baisses de qualité. |
| Export | Réimporter le GLB ; vérifier nombres de maillages/matériaux, textures, os/morphs et pose neutre. | Rapport de vérification et captures du GLB réimporté. |

Un score global de pixels ou de SSIM sur une grande image blanche pourrait masquer des yeux ou une silhouette incorrects. Aucun seuil global de ce type ne remplace les contrôles ci-dessus. La fourrure est aussi évaluée visuellement : des métriques proches ne constituent pas une approbation artistique.

La cible de fluidité du pilote n'est pas une mesure de performance. Un scénario Chromium avec émulation mobile vérifie un affichage et des interactions ; il ne prouve pas la cadence, la chauffe ou l'autonomie d'un téléphone physique. Fixer le budget final de maillages, cartes et textures d'après ce profil réel.

## Option distincte : conserver l'illustration en 2.5D

Pour un compagnon principalement vu de face, une animation en couches peut conserver plus directement l'apparence de l'image. Elle doit être présentée comme une illustration animée, avec des mouvements limités, et non comme le modèle 3D permettant de tourner autour du personnage.

Les éléments nécessaires sont un corps propre, chaque œil, les paupières, les formes de bouche, puis les membres mobiles. Il faut dessiner ce qui devient visible derrière les pièces déplacées. Garder la silhouette et la fourrure d'origine dans les zones qui ne changent pas ; ne pas faire passer une déformation globale de l'image pour un rig indépendant du visage. Cette préparation est également décrite dans la [documentation officielle Live2D sur la séparation des éléments](https://docs.live2d.com/en/cubism-editor-manual/divide-the-material/).

Ces couches peuvent être animées par le moteur de l'application ou par un outil spécialisé. Le SDK Live2D est une option à examiner, pas une dépendance déjà choisie. Sa disponibilité pour le développement ne garantit pas une publication commerciale gratuite ; sa documentation distingue notamment les usages IA/chatbot et les applications extensibles. [Source : licence de publication Live2D](https://www.live2d.com/en/sdk/license/).

Les outils image-vers-3D peuvent aider à produire une ébauche, mais ne remplacent pas la réception du visage, du pelage et des volumes cachés. Ne pas annoncer une installation directe sur une carte de 8 Go sans vérifier le modèle, ses prérequis, sa licence et son fonctionnement réel. Aucun outil payant ou achat de GPU n'est requis par ce document.

## Livrables de la présente passe

Le prototype WebGL a été corrigé : corps plus rond, yeux réduits, sourire remonté, pieds plus courts, main levée dégagée, éclairage moins intense. Le pelage utilise désormais des cartes de mèches avec une couverture alpha et un peignage cohérent. Il conserve 32 200 cartes en détail et 13 524 en mode compact. Le compteur historique `furStrands` compte ces cartes ; il ne désigne pas les courbes natives du maître Blender. Le repli sans MSAA désactive `alphaToCoverage` et conserve le découpage alpha.

L'aperçu autonome embarque les octets de la planche originale. « Comparer à l'original » impose violet, face, repos et pause et recrée une pose neutre. Il affiche la fenêtre `60 80 460 430` de l'image à côté du prototype ; aucune déformation de la référence ne simule une meilleure ressemblance. Une superposition alignée et les mesures de landmarks restent à réaliser.

Le dossier [`tools/character-lab/assets/boule-master`](../tools/character-lab/assets/boule-master/README.md) fournit la source artistique, le rendu réel, le rapport et le GLB de corps/visage. La source `.blend` est distribuée en deux parties binaires et reconstruite à l'identique, avec contrôle d'empreintes :

```sh
python3 tools/character-lab/blender/assemble_boule_master.py
```

L'aperçu autonome se construit avec :

```sh
node tools/character-lab/scripts/build-plush-preview.mjs /tmp/SKLUBOT_Boule_01_Fidelite_V2.html
```

### Relevé de qualification

Ce relevé distingue les vérifications locales au moment du commit des contrôles GitHub associés à la révision. La description de la PR contient les liens vers les workflows terminés et les captures inspectées ; vérifier leur SHA avant de réutiliser un résultat.

| Élément | Résultat et preuve |
| --- | --- |
| Référence choisie | Planche originale, Boule violet en haut à gauche. Fichier PNG 1 536 × 1 024, SHA-256 `4b24ace5301099c4ffd7045d92c9442fd55247d3422e142926ec40eeadf81beb`. |
| Révision de départ | `82c068fc6e4ccf315f7e9e67f28e6fe553553a8b`, branche du pilote #90. La nouvelle branche `feat/plush-fidelity-master` est empilée dessus. |
| Vérifications locales du WebGL | Typecheck, build web, contrôle du bundle et des sept langues réussis ; 27 tests Node ciblés réussis. Fermeture complète des yeux et repli sans MSAA vérifiés sur les deux niveaux de détail. |
| Scénarios navigateur | 15 scénarios Playwright collectés. La qualification effective Chromium et ses captures sont exécutées par le workflow Live Companion V5 de la PR ; la collecte seule n'est pas une exécution navigateur. |
| CI générale de la base | Workflow `47966010065` terminé avec succès : serveur, mobile et web-browser. Ce résultat porte sur la base `82c068f`, pas sur les changements de cette passe. |
| Maître Blender | Blender 4.3.2, Cycles CPU, 118 006 brins dans cinq objets de courbes, shader Principled Hair BSDF / Chiang. Rendu réel 768 × 768, 256 échantillons, 189,2 secondes, sans débruitage externe. Réouverture de la source réussie, référence packée. SHA-256 du `.blend` : `2cb1d5fb46613fcf47377d76db8e33e9f62f738ab9caa70b8ca8403a6d5a9fee`. |
| Avis visuel sur le maître | Sourire dégagé et pelage lisible. Écarts encore visibles : violet plus pâle, pelage plus uniforme, silhouette plus symétrique, anneau et reflets des yeux différents de la référence. Étude éditable, réception artistique non acquise. |
| Mesures de proportions et landmarks | Non réalisées sur le rendu final. Les seuils de la section précédente restent des cibles, sans pourcentage de fidélité revendiqué. |
| Export GLB | Structure vérifiée : 10 maillages, 0 animation et 0 image. Corps et visage seulement ; sans courbes de fourrure ni rig final. Cette vérification de structure ne constitue pas une réception visuelle d'un GLB réimporté. La parité du groom avec WebGL n'est pas réalisée. |
| Profil sur téléphone physique | Non réalisé. L'émulation mobile ne le remplace pas. |
| Appel authentifié avec le même bot | Non réalisé dans cette passe. Le test d'amplitude synthétique ne constitue pas un appel réel. |
| Suite de production | Recevoir le visage et le groom de Boule, adapter la fourrure au temps réel, puis décliner les formes. Les accessoires restent prévus après cette réception. |

Les corrections procédurales et le maître Blender constituent deux livrables distincts. Aucun score de correspondance des pixels, aucune collection complète de modèles animés et aucune parité de rendu entre Cycles et WebGL ne sont annoncés. Les limites visuelles observées doivent guider la prochaine correction artistique.
