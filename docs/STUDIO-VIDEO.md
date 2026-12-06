# Studio vidéo de Sklubot

Le studio est un produit de Sklubot disponible dans chaque compte. Une demande de création dans le chat peut appeler `video_studio_create`. Le menu **+ → Créer une vidéo** lance aussi le montage directement, y compris avec le modèle démo. Chaque projet est un artefact privé dans le bureau du bot choisi. Le panneau de droite peut conserver plusieurs créations ouvertes.

## Montage et rendu

Chaque image, clip et bande-son importés peut peser jusqu’à 1 Go. Les aperçus envoyés au modèle sont indépendants des médias utilisés pour le rendu.

Le montage conserve un titre, un format, des plans ordonnés, un style et une durée par plan, les références aux médias du bot ainsi qu’une bande-son avec décalage et sourdine. Le texte au format LRC sert à caler les changements de plan. Les pistes Image et Titres suivent les plans ; la musique a son propre départ. La version active peut être modifiée et enregistrée. Les autres versions restent consultables. Le lecteur et l’exporteur dessinent les mêmes images. Le navigateur encode la vidéo et la bande-son. Le fichier multimédia et l’archive des sources sont deux téléchargements distincts. Pour un nouveau moteur de rendu, partir du même format de montage et tester les images, les horodatages et le son.

Dans **Réplique de ce plan**, indique l’intervenant et son texte. Tu peux produire une prise avec une voix Piper disponible, importer un enregistrement ou le choisir dans le dossier audio de ce bot. Le montage regroupe les prises par intervenant. **Solo** isole sa piste à l’écoute. L’export mixe toutes les prises avec la bande-son. Une prise commence au début du plan et se termine au plus tard à sa fin. Pour corriger une phrase, refais sa prise et enregistre la version.

Dans **Calques et sons**, importe un clip ou réutilise un média du projet. Le début du clip règle sa position sur le montage. L’entrée et la sortie choisissent le passage du fichier source. Place plusieurs voix au même instant pour les mixer. Les couches visuelles ont chacune une position, une échelle, une opacité et un ordre de superposition. **Scinder à la tête de lecture** coupe une piste en deux segments modifiables. Si une piste dépasse le dernier plan, son image reste à l’écran jusqu’à la fin du montage.

Un montage accepte 60 plans, 48 clips indépendants et 5 minutes. Chaque import et chaque MP4 serveur peut atteindre 1 Go sous réserve du stockage disponible. Les exports MP4 demandés au bureau Linux entrent dans une file persistante. Tu peux fermer le panneau et retrouver le rendu en rouvrant la même version. Après un redémarrage du serveur, un travail interrompu recommence depuis le début avec cette version. Le fichier terminé arrive dans la conversation d’origine. Un export en échec peut être relancé depuis le Studio.

## Créer un Reel depuis la conversation

Dépose un MP4, MOV H.264 ou WebM dans la conversation de Jiren et demande par exemple « Découpe de 3 à 16 secondes, garde le son du rush et sous-titre ce que je dis ». Le studio analyse les paroles avec Whisper local et conserve le passage d’origine. La coupe automatique à la demande accepte jusqu’à 5 minutes. Sans durée indiquée, elle prend jusqu’à 30 secondes. Whisper relève aussi le moment de chaque mot : il sert au dérushage, aux sous-titres mot à mot et aux zooms automatiques.

Dans **Sous-titres**, corrige le texte ou ses repères. Le bouton de chaque ligne place la lecture au début du sous-titre. Le montage s’enregistre tout seul, puis **Créer le MP4** exporte la dernière version avec les sous-titres incrustés et le son du rush. Le même volet permet aussi de télécharger les fichiers SRT et VTT. Un rush sans paroles détectées ouvre un montage dont la piste de sous-titres est vide.

### Frise animée HyperFrames

Demande à ton bot « Ajoute une frise de la 2e à la 7e seconde, avec les étapes Rush, Correction et Export ». L’outil video_studio_from_rush crée le clip avec son audio, ses sous-titres et une frise modifiable. Sur un projet déjà ouvert, utilise **Ajouter une frise animée**, ou demande à ton bot de mettre à jour le montage. La frise accepte un titre, deux à quatre étapes et une durée de 0,5 à 30 secondes comprise dans la vidéo.

Modifie le titre, les étapes et les repères dans **Frise animée HyperFrames**. **Voir la frise dans l’aperçu** positionne la lecture au début du calque. Attends « Enregistré » en haut de l’éditeur, puis utilise **Créer le MP4**. Le bureau Linux de chaque bot utilise la version locale épinglée de HyperFrames pour rendre le calque, puis l’incruste dans le MP4 en conservant la piste audio et les sous-titres. Le rush et le projet restent dans la bibliothèque privée du bot.

« Fais-moi un Reel de quinze secondes sur la germination avec une voix off en français » demande au bot d’écrire le script, de créer les plans verticaux dans le studio, puis de livrer le film dans le chat. Pour modifier le film, corriger le montage et exporter sa nouvelle version. Depuis le studio, **Créer le MP4** exporte la version enregistrée et **Lire les titres en voix off** ajoute une narration.

Sur les bureaux Linux, le rendu utilise le moteur local de MoneyPrinterTurbo. Chromium dessine les images avec le même code que l’aperçu. Le moteur assemble les plans en H.264 avec une piste AAC. Il reprend les fichiers du bot, les légendes, la durée, le décalage et la sourdine de la bande-son. La voix française ou anglaise est synthétisée par le service Piper local quand il est disponible. Le film est livré dans la bibliothèque du bot et dans sa conversation. La publication sur les réseaux sociaux est une action distincte. [Source du moteur et licence MIT](https://github.com/harry0703/MoneyPrinterTurbo/tree/92e0f9a55b91e353565015aab74b7c50cc28f148)

## Outils vidéo avancés

Chaque bot peut demander le catalogue avec video_workflow. Le catalogue indique quels outils sont installés sur les bureaux Linux, quels dépôts peuvent être préparés dans la bibliothèque du bot et quels projets se consultent en référence. Le checkout incrémental utilise la révision indiquée et prépare les sources. Les moteurs, les poids et les clés externes suivent leurs propres prérequis.

Demande à ton bot « Analyse le rythme de cette piste pour caler les coupes ». L’outil video_studio_audio_rhythm utilise librosa sur une piste audio ou le son d’un rush, sur un passage de 3 à 60 secondes. Il indique le tempo estimé, les temps de la pulsation et les attaques sonores. Les repères sont exprimés en secondes dans le fichier source. Le bot peut s’en servir pour proposer ou appliquer les coupes demandées dans le montage privé.

Le catalogue propose aussi les sources de Spark, React Three Rapier et React Postprocessing. Shotcraft et le guide de Claude Animation Base restent accessibles depuis le même outil.

## Techniques d’animation et guides des auteurs

Demande par exemple « Crée une vidéo de 15 secondes, ouvre sur un collage rétro et termine par un dessin au trait ». Le bot peut choisir une technique par plan. Dans le Studio, la technique est enregistrée avec le montage. Les effets utilisent le moteur de Sklubot et se règlent dans le même projet que les médias et les pistes audio.

Pour consulter la méthode d’un auteur, demande par exemple « Lis le guide LottieFiles sur le rythme et donne-moi sa source ». Le bot peut lire le fichier original par pages avec `video_workflow({id:"motion-timing",source_page:1})`. Chaque page indique la révision via son lien, la licence et le numéro de page suivant lorsqu’il existe. La lecture fonctionne également sur les bureaux sans Linux. Le serveur contrôle l’empreinte Git du fichier à la première lecture et conserve le résultat en mémoire pour les demandes suivantes.

| Technique | Identifiant du plan | Guide amont à la révision vérifiée | Licence du dépôt |
| --- | --- | --- | --- |
| Collage rétro | `retro-collage` | [LunaAI519/motion-skill](https://github.com/LunaAI519/motion-skill/blob/947825034fd38cd3e607ffdd981e86c760152966/SKILL.md) | [MIT](https://github.com/LunaAI519/motion-skill/blob/947825034fd38cd3e607ffdd981e86c760152966/LICENSE) |
| Tracé dessiné | `drawn-stroke` | [ToBeWin/HandDraw-Skill](https://github.com/ToBeWin/HandDraw-Skill/blob/d9f137b6072afdb3e3480ca6e47cb1a0362504bb/SKILL.md) | [MIT](https://github.com/ToBeWin/HandDraw-Skill/blob/d9f137b6072afdb3e3480ca6e47cb1a0362504bb/LICENSE) |
| Géométrie mathématique | `math-geometry` | [awesome-skills/manim-skill](https://github.com/awesome-skills/manim-skill/blob/f8479fa475aace157f12a161519e4bb497a35fbf/SKILL.md) | [MIT](https://github.com/awesome-skills/manim-skill/blob/f8479fa475aace157f12a161519e4bb497a35fbf/LICENSE) |
| Illustration procédurale | `procedural-illustration` | [cloveric/claude-drawing-skill](https://github.com/cloveric/claude-drawing-skill/blob/6af36dc717b63d6ddafb54d2eaa120cacd99ab4d/SKILL.md) | [MIT](https://github.com/cloveric/claude-drawing-skill/blob/6af36dc717b63d6ddafb54d2eaa120cacd99ab4d/LICENSE) |
| Typographie cinétique | `motion-timing` | [LottieFiles/motion-design-skill](https://github.com/LottieFiles/motion-design-skill/blob/d77a9fc8cb371cab1ba5420df5bfd232cd14c9bb/skills/motion-design/SKILL.md) | [MIT](https://github.com/LottieFiles/motion-design-skill/blob/d77a9fc8cb371cab1ba5420df5bfd232cd14c9bb/LICENSE) |
| Flux de particules | `canvas-animation` | [iart-ai/javascript-animation-skills](https://github.com/iart-ai/javascript-animation-skills/blob/060f7467a6e5ae5b57c90c9cb1b3508c13b88e49/skills/javascript-animation/SKILL.md) | [MIT](https://github.com/iart-ai/javascript-animation-skills/blob/060f7467a6e5ae5b57c90c9cb1b3508c13b88e49/LICENSE) |
| Personnage expressif | `expressive-character` | [JohnHeibel/ClaudeAnimationBase](https://github.com/JohnHeibel/ClaudeAnimationBase/blob/0ac8bf2b31942376cb6b8c4074715595d512acd2/ANIMATION_GUIDE.md) | [MIT](https://github.com/JohnHeibel/ClaudeAnimationBase/blob/0ac8bf2b31942376cb6b8c4074715595d512acd2/LICENSE) |
| Peinture en mouvement | `moving-paint` | [alchaincyf/huashu-art-motion](https://github.com/alchaincyf/huashu-art-motion/blob/a97c45018d46e950d56d61981138e08f4e092909/SKILL.md) | [MIT](https://github.com/alchaincyf/huashu-art-motion/blob/a97c45018d46e950d56d61981138e08f4e092909/LICENSE) |
| Doodle accéléré | `doodle-timelapse` | [alexgreensh/anidoodle](https://github.com/alexgreensh/anidoodle/blob/4ae27d2c281fcfd01bce87ab13dc5ad4df81a795/skills/anidoodle/SKILL.md) | [Apache-2.0](https://github.com/alexgreensh/anidoodle/blob/4ae27d2c281fcfd01bce87ab13dc5ad4df81a795/LICENSE) |

Les neuf entrées et leurs fichiers de licence ont été vérifiés sur GitHub le 19 novembre 2026. Le dépôt Manim contient un guide principal. Celui de JohnHeibel s’appelle `ANIMATION_GUIDE.md`. iart propose également un guide de bande-son. Anidoodle fournit un fichier de mentions d’attribution. [Guide de bande-son iart](https://github.com/iart-ai/javascript-animation-skills/blob/060f7467a6e5ae5b57c90c9cb1b3508c13b88e49/skills/soundtrack/SKILL.md) · [Mentions Anidoodle](https://github.com/alexgreensh/anidoodle/blob/4ae27d2c281fcfd01bce87ab13dc5ad4df81a795/NOTICE)

Le guide de LunaAI décrit des services tiers de génération d’images et de vidéos. Consulter le guide ouvre exclusivement son texte. Créer un collage dans le Studio utilise le moteur local de Sklubot.

## Créer une vidéo ou une image : prix, carte graphique, mots caméra

Le bot crée une vidéo avec `video_generate` et une image avec `image_generate`. Trois façons, dans cet ordre :

1. **Ta carte graphique (Wan2GP), gratuit.** Réglages → Clés → « Création (images et vidéos) » → « Ma carte graphique ». Wan2GP tourne sur une machine avec une carte graphique que tu contrôles : ton PC, par le Relais Sklubot (il ne parle qu'à `127.0.0.1` sur ce PC et demande sur son propre écran la première fois), ou l'adresse d'un serveur Wan2GP (serveur Sklubot installé chez toi seulement ; une adresse du réseau local est réservée au propriétaire du serveur). Démarre Wan2GP avec son serveur MCP : `python wgp.py --mcp --mcp-api-version 1 --mcp-transport streamable-http --mcp-host 127.0.0.1 --mcp-port 7866`. Chaque création affiche « gratuit, sur ta carte graphique » et sa progression. Le numéro du travail est gardé : si le serveur redémarre, ou si la création dure plus que l'attente du bot, elle est reprise et postée dans le chat quand elle est finie. Stop dans le chat arrête aussi le travail sur la carte graphique. Modèles : Wan 2.1 1.3B (environ 8 Go de mémoire vidéo), Wan 2.2 14B (texte ou image de départ), Hunyuan Video 1.5, LTX-2 ; images : Flux.1 Dev, Qwen Image.
2. **Higgsfield**, s'il est connecté (ses crédits) : le bot utilise les outils de l'appli puis `media_save`.
3. **Un service payant** : ta propre clé (xAI, Google Gemini, ou un service d'images compatible « images/generations »), saisie dans le même écran, jamais réaffichée, utilisée pour ton compte seulement ; sinon les clés du serveur, si ton offre le permet.

**Prix avant chaque création payante.** La carte affiche le prix estimé (prix fixé par l'admin : `VIDEO_PRICE_USD`, `IMAGE_PRICE_USD`) ou « Prix inconnu à l'avance » avec le plafond réservé. Ce plafond est réservé avant l'appel, pour que le budget du mois, les plafonds d'usage et le plafond journal du bot puissent arrêter la création avant tout paiement ; le coût réel est noté après (xAI le donne ; sinon le plafond est noté). Plafonds par défaut : vidéo 0,10 $/s chez xAI, 0,20 $/s chez Gemini (8 s par défaut, 15 s au plus), image 0,25 $ ; à changer avec `VIDEO_USD_PER_SECOND_XAI`, `VIDEO_USD_PER_SECOND_GEMINI`, `IMAGE_CEILING_USD`. « Toujours » n'est proposé que pour un prix connu d'au plus 0,10 $ (`MEDIA_ALWAYS_UNDER_USD`) ; sinon la carte revient à chaque création. Si le service échoue, le message dit que la somme réservée a été libérée : rien n'est facturé (idée reprise d'Open Generative AI, MIT).

**Mots caméra.** `video_generate` accepte un mouvement de caméra (`camera_move` : travelling avant ou arrière, panoramique, grue, tour à 360°, caméra à l'épaule, drone FPV, accéléré…), une caméra (`camera`), un objectif (`lens`), une focale (`focal_mm`) et une ouverture (`aperture`). Ce sont des mots ajoutés à la description, compris par tous les modèles. La liste avec les noms français : `GET /api/camera-words` (`server/src/camerawords.ts`, repris d'Open Generative AI, MIT).

**Étiquette IA et consentement.** Toute vidéo ou image créée porte la marque « Généré par IA » dans le fichier. `media_save` la met aussi quand le média vient d'un générateur connu ou que le bot dit qu'il est généré (`ai_generated`), sans jamais retirer une provenance déjà présente (C2PA, XMP, EXIF : le fichier est gardé tel quel). Une vidéo faite à partir de la photo d'une vraie personne (`real_person`), un échange de visage ou de corps, un « recast », un transfert de mouvement, un doublage ou une synchronisation labiale (y compris par un connecteur d'API) demande toujours : « C'est toi, ou la personne a donné son accord écrit ? ».

Exclu, par choix : les outils qui enlèvent un filigrane, les modèles « sans filtre », les modèles sans API officielle, et MuAPI (décision du propriétaire en attente).

## Timeline, préréglages et montage par le bot

L’éditeur montre l’aperçu, une timeline à pistes (Vidéo, Superposition, Texte, Sous-titres, Voix, Son, Musique) et un panneau à quatre onglets : **Plan**, **Textes**, **Calques et sons**, **Film**. Le temps s’affiche une seule fois, sous l’aperçu, comme sur un téléphone (« 0:07 / 0:13 », le dixième de seconde à l’arrêt) ; le timecode exact à l’image près reste dans l’infobulle. Sous l’aperçu : lecture, 5 s en arrière ou en avant, plein écran, et le menu « ⋯ » (boucle, repères de cadrage, image par image). Les boutons **+ Média**, **+ Texte**, **+ Musique** et **+ Son** de la timeline ajoutent à la tête de lecture. Sur la timeline : clic ou glisser sur la règle pour se déplacer, glisser un élément pour le déplacer, tirer un bord pour le raccourcir, ciseaux pour couper à la tête de lecture, corbeille pour supprimer. L’aimant aligne les bords sur les coupes, la tête de lecture et les temps forts de la musique. Ctrl + molette ou les loupes zooment. Annuler et rétablir sont dans la barre du haut ; « ? » affiche tous les raccourcis clavier. Au doigt, toucher un élément le sélectionne avant de pouvoir le glisser ; toutes les cibles font au moins 44 px.

Sur un téléphone, l’aperçu prend environ 40 % de la hauteur et la timeline reste visible dessous : la tête de lecture est fixe au milieu et le film défile dessous (glisser pour se déplacer, pincer pour zoomer). Sans sélection, la barre du bas propose d’ajouter (média, texte, musique, son, sous-titres, format) ; un élément touché affiche ses actions : Couper, Modifier le texte, Animation, Volume, Dupliquer, Supprimer. Les réglages s’ouvrent dans un panneau qui monte du bas.

**Enregistrement automatique.** L’éditeur enregistre 1,5 s après la dernière modification (au plus tard toutes les 10 s pendant un long geste), et tout de suite quand la fenêtre perd le focus ou qu’on quitte la page (`web/src/lib/studioAutosave.ts`). Chaque enregistrement automatique est un brouillon qui remplace le brouillon précédent (`draft: true`, `server/src/videostudio.ts`) : l’historique garde les vraies versions et au plus un brouillon au-dessus. **⋯ → Créer une version** garde l’état actuel sous un nom (`note`). Un enregistrement refusé (une autre version est arrivée entre-temps) n’écrase rien : le travail reste dans l’éditeur avec **Réessayer**.

Les préréglages sont des champs facultatifs du montage, dessinés par le même code dans l’aperçu et dans l’export (fonction pure du temps, sans filtre propre à un navigateur) :

- par plan : `transition` (`fade`, `fade-black`, `slide`, `zoom`, `blur`, `fade-white`, `slide-right`, `slide-up`, `slide-down`, `zoom-out`, `blur-dissolve`), `camera` (`ken-burns`, `push-in`, `parallax`), `textStyle` (`words`, `mask`, `letters`, `lower-third`), `focus` (sujet à garder dans le cadre quand le format change), `mediaIn` (début dans un rush vidéo) ;
- pour le film : `look` (`neutral`, `warm`, `cine`, `soft-bw`), `beats` (temps forts de la musique, en secondes), `platform`, `words` et `wordStyle`, `ducking` ;
- par calque : `speed` et `pitch`, `zoom` (étapes de zoom en secondes du fichier), `clean` et `cleanOf` (fichier nettoyé et son original).

Un ancien montage n’a aucun de ces champs (tous facultatifs, vérifiés par le serveur) : il s’ouvre et s’exporte à l’identique (comparaison image par image dans les tests). L’outil `video_studio_create` accepte aussi `direction` (`calm`, `dynamic`, `documentary`) et `cut_on_beats` : le bot complète alors seulement les préréglages absents (`server/src/studiomontage.ts`) et cale les coupes sur le temps fort le plus proche (`snapCutsToBeats`, `server/src/studiopresets.ts`).

Les licences des outils utilisés par le studio sont dans **Film → Crédits**.

## Dérushage, plateformes et finitions

**Dérushage** (onglet du même nom, sur un rush parlé de 0,5 seconde à 5 minutes) : choisis des coupes **Légères**, **Normales** ou **Serrées**, puis **Repérer les coupes**. Le studio propose de retirer le silence du début et de la fin, les pauses trop longues, les hésitations (« euh »), les mots répétés et les prises refaites : quand une phrase est recommencée, la dernière version complète est gardée. Chaque coupe a sa couleur, sa raison et les mots qu’elle retire, barrés. Décoche ce qu’il faut garder, ou touche des mots du texte du rush pour les retirer aussi. **Appliquer les coupes** est une seule étape d’annulation ; les sous-titres, les mots et la frise suivent l’image. Les bords des coupes se posent sur le point le plus calme à 60 ms près, et un passage visuel fort sans paroles n’est pas coupé (`server/src/studioretakes.ts`).

**Pour quelle plateforme ?** (onglet **Film**) : TikTok, Reels Instagram, YouTube Shorts (1080 × 1920), YouTube (1920 × 1080) ou Carré (1080 × 1080). Le choix règle le format, la taille de l’export, 30 images par seconde, le débit, le son à −14 LUFS (crête −1 dB) et les zones à garder libres, montrées par les repères de cadrage. Une durée au-delà de l’habitude de la plateforme est un avertissement, jamais un blocage. **Image de couverture** télécharge l’image sous la tête de lecture en JPEG, à la taille de l’export (`server/src/studioplatforms.ts`).

**Sous-titres mot à mot** (onglet **Textes**) : six styles (Surligné, Qui saute, Karaoké, Encadré, Un mot à la fois, Machine à écrire), 1 à 4 mots par ligne, position, couleurs, majuscules et émojis automatiques. Une ligne change à la fin d’une phrase ou après une pause d’une demi-seconde. Corrige les mots de la ligne affichée sans toucher à leur moment, commence une nouvelle ligne à un mot ou marque-le **Important**. Sans rush analysé, **Créer depuis les sous-titres** estime le moment de chaque mot. Les mots animés remplacent les sous-titres classiques à l’image (`web/src/lib/studioWordCaptions.ts`).

**Baisser la musique quand on parle** (onglet **Film**) : la musique de fond et les sons choisis baissent de 3 à 30 dB pendant la parole (montée 0,15 s, retour 0,4 s, deux paroles à moins de 0,6 s restent liées). La courbe montrée est celle de l’export (`server/src/studioducking.ts`).

Dans **Calques et sons**, le calque sélectionné a sa **Vitesse** (×0,25 à ×4, la voix garde sa hauteur sauf si on le demande ; « Garder la même durée à l’écran » ne déplace pas la suite), ses **Zooms** (un zoom à la tête de lecture, avec grossissement, centre et mouvement, ou **Zooms sur les mots forts** sur les mots marqués importants) et, pour un son, **Nettoyer la voix** (léger, moyen ou fort, avec écoute avant / après de 5 secondes). Le nettoyage tourne sur le bureau Linux avec les filtres de ffmpeg et crée un nouveau fichier ; l’original est gardé (`server/src/studioclean.ts`, `server/templates/moneyprinter/clean.py`).

**Vérifier avant d’exporter** (onglet **Film**) relit le film : image noire ou figée, texte sous les boutons de la plateforme, plus de deux secondes sans voix, première seconde vide, aspect de diaporama, durée trop longue, plateforme non choisie. Chaque carte a **Voir ce moment** et, si le studio peut le faire seul, une correction. **Créer le MP4** rappelle les points à revoir et permet d’exporter quand même.

Six transitions s’ajoutent : fondu au blanc, poussé à droite, en haut ou en bas, zoom arrière et fondu flou. Leur durée suit la plateforme (0,3 s, ou 0,6 s pour YouTube).

## Naviguer pendant le montage

Dans le chat, **+ → Naviguer sur le web** ouvre un onglet indépendant du bureau. Saisir des mots lance une recherche avec les fournisseurs déjà disponibles pour le bot. Une adresse ouvre directement le lecteur. Un clic sur une source citée dans le chat ouvre cette source dans un nouvel onglet du panneau. Les flèches permettent de retrouver les résultats ou une page lue.

**Applis connectées** ouvre les connecteurs du compte. **Se connecter à un site** reprend l’adresse en cours et ouvre le navigateur interactif du bot pour que le propriétaire s’identifie. Les onglets Web et les versions du montage restent accessibles au retour.

## Points d’entrée pour la suite

- `server/src/videostudio.ts` valide la propriété des médias, les scènes et la version, puis écrit un artefact. Le point d’entrée du bot et celui de l’interface utilisent le même enregistrement.
- `web/src/lib/studioStory.ts` décrit les scènes, les repères LRC, les styles et le dessin des images ; `studioPresets.ts` dessine transitions, caméras, titres animés et étalonnages ; `studioTimelineOps.ts` contient les opérations de la timeline (déplacer, rogner, couper, supprimer, annuler). `StudioEditor.tsx` gère l’état et les révisions, `StudioTimeline.tsx` les pistes. Galerie : `?dev=gallery&section=studio`. `StudioPlayback.tsx` synchronise l’image et la musique et encode le fichier.
- `WorkspaceDock.tsx` conserve les panneaux montés pendant le changement d’onglet. La lecture de pages publiques passe par `webreading.ts`. La connexion interactive à un site reprend le navigateur isolé du bot.
- `server/src/videoworkflows.ts` propose neuf techniques natives et conserve les huit ateliers spécialisés historiques pour les bureaux Linux. `server/src/animationreferences.ts` associe chaque technique à la révision, au guide et à la licence de son auteur.
- `web/src/lib/studioMotionMath.ts` regroupe les outils de mouvement (courbes, interpolation, ressort, couleurs, taille de texte, valeurs d’un modèle) pour les futurs modèles de composition. Tests des nouveaux outils : `server/test/studio-features.test.ts`, `web/scripts/studio-features.test.mjs`.
- `scripts/test-studio-export.py` vérifie le résultat du rendu sur des pixels et des fréquences connus. Il s’exécute depuis la racine dans un conteneur jetable de l’image `sklubot-desktop`.
- Avant de livrer une modification, essayer deux comptes neufs, l’ouverture depuis le chat, deux onglets avec une modification en cours, la sauvegarde et la relecture d’une ancienne version. Exporter un montage avec audio et vérifier les flux et leur durée avec ffprobe.
- Création : `server/src/agent/tools-media.ts` (outils), `mediacost.ts` (prix et plafonds), `mediakeys.ts` (clés du compte), `wan2gp.ts` / `wan2gptarget.ts` / `mediajobs.ts` (Wan2GP, Relais, reprise), `aiprovenance.ts` (étiquette de `media_save`), `web/src/components/MediaKeys.tsx` (écran). Tests : `server/test/media-open-gen.test.ts`, `companion/test/unit/gpu.test.js`. Captures : `node web/scripts/shots-media.mjs`.
