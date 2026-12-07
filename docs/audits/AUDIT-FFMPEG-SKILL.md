# Audit complet : kajisho5/ffmpeg-skill comparé au Studio vidéo de Sklubot

Date : 07/12/2026. Lecture seule. Rien n'a été modifié dans Sklubot, en dehors de ce fichier.
Dépôt lu : `kajisho5/ffmpeg-skill`, commit `f282621` (07/12/2026, version 4.40.11). Clone partiel (`--depth 1 --filter=blob:limit=2m`) dans un dossier temporaire, supprimé après lecture. Lus : `LICENSE`, `README.md` (en entier : outils, principes, audio, contrat, licence), `PRIVACY.md`, l'en-tête de `mcp/server.py`, la liste des 12 outils « cœur » et les alias de `scripts/_contract.py`, `scripts/_common/fonts.py` (en-tête), `scripts/_common/asr.py` (moteurs), `templates/tiktok.json`, la liste des 41 outils (`scripts/*.py`, nombre de lignes). Pas lus en détail : le code de chaque outil (~36 000 lignes), `references/scripts.md`, les bancs d'essai, `evals/`, le site. Rien n'a été exécuté (ni script, ni installation, ni `npx`).

Côté Sklubot, lus : `docs/STUDIO-VIDEO.md` (en entier), `docker/desktop/Dockerfile`, `server/templates/moneyprinter/` (`rush.py`, `render.py`, `clean.py`, `pacing.py`, `rhythm.py`, `still.py`), les modules `server/src/studio*.ts`, `web/src/lib/studio*.ts`, les compétences `sous-titres` et `audio-ffmpeg`, et les audits voisins qui parlent de vidéo (CLI-Anything, Open Generative AI, ECC, Hallmark, agent-browser).

## Comptes

| Statut | Nombre |
|---|---|
| FAIT | 16 |
| PARTIEL | 13 |
| MANQUANT | 14 |
| DIFFÉRENT | 6 |
| NON REPRIS | 5 |
| **Total** | **54** |

Lecture rapide : ffmpeg-skill est une **boîte à outils FFmpeg pour agents de code** (Claude Code, Cursor, Codex, ou tout client MCP) : 41 petits scripts Python typés (couper, coller, retirer les silences, recadrer, sous-titrer, logo, couleur, volume sonore, export par plateforme, vérification), un **contrat lisible par machine** dérivé des options de chaque script, et un serveur MCP qui n'annonce que 12 outils par défaut. Tout est local, sans clé ni compte. Le Studio vidéo de Sklubot couvre déjà **le cœur du besoin réseaux sociaux** (Reel depuis un rush, Whisper local, sous-titres mot à mot et karaoké, dérushage avec « euh » et prises refaites, suivi du visage, musique baissée sous la voix, −14 LUFS, export TikTok / Reels / Shorts / YouTube / Carré en série, couvertures) et le fait avec un vrai éditeur et des versions annulables. Ce qui vaut d'être pris : (1) **accepter les vidéos d'iPhone** (HEVC, souvent HDR) au lieu de les refuser ; (2) **polices chinoises** dans l'ordinateur des bots, pour des sous-titres en chinois ; (3) **plusieurs langues de sous-titres** dans un même film ; (4) des finitions « vidéo de téléphone » qui manquent : stabiliser, débruiter une vidéo sombre, fond flou derrière un clip horizontal, logo de la marque en un geste, GIF de produit.

---

## 1. Licence

**MIT License**, © 2026 kajisho5 (`LICENSE`). Copie et adaptation autorisées avec la notice MIT (décision du propriétaire du 22/11/2026 : reprise permise avec attribution). Les vidéos de démonstration (`demos/footage/`, `site/media/`) sont en partie générées avec un service tiers : **ne pas les reprendre**.

**FFmpeg** n'est pas dans le dépôt : l'outil lance le `ffmpeg` installé sur la machine comme programme séparé. Le README le rappelle : une compilation de FFmpeg est sous **LGPL**, ou sous **GPL** dès qu'elle contient libx264, libx265 ou libvidstab ; certaines options (non libres) la rendent non redistribuable ; `doctor` affiche la licence déclarée par l'exécutable.

Conséquence pour Sklubot : l'image du bureau des bots installe le paquet `ffmpeg` de Debian (`docker/desktop/Dockerfile:15`). Debian compile en principe ce paquet avec des composants GPL (libx264 notamment) : **non vérifié ici** (rien exécuté). Si c'est le cas, une image distribuée doit respecter la GPL (sources disponibles, notice). `THIRD_PARTY_NOTICES.md` ne nomme pas FFmpeg (recherche « ffmpeg » : rien). À ajouter (§ 4, point 12).

Transcription (facultative chez la source) : faster-whisper, whisper.cpp, openai-whisper, Parakeet ; chacun a sa licence et ses poids, téléchargés au premier usage. Sklubot utilise déjà son propre Whisper local (`server/src/media.ts:218-229`) : rien à reprendre.

---

## 2. Tableau complet

| # | Zone | Fonction | Statut | Preuve Sklubot | Ce qui manque | Taille |
|---|---|---|---|---|---|---|
| 1 | Analyse | Mesurer un fichier avant tout : durée, images/s (variable ou non), taille, rotation, HDR, flux audio | PARTIEL | `ffprobe` à la lecture d'un rush (`server/templates/moneyprinter/rush.py:64-71` : codec, taille, rotation) ; test `server/test/studio-rush-captions.test.ts` | Ni HDR, ni images/s variables détectés ; pas d'outil « lis ce fichier » pour le bot hors du terminal | S |
| 2 | Analyse | Repérer les changements de plan et les moments forts d'une vidéo | FAIT | `server/templates/moneyprinter/pacing.py:3-6` (coupes), `server/src/studiopacing.ts` ; test `server/test/studio-pacing.test.ts` | — | — |
| 3 | Analyse | Mesurer le tempo et les temps de la musique, caler les coupes dessus | FAIT | `server/templates/moneyprinter/rhythm.py:1,17` (librosa), `snapCutsToBeats` (`server/src/studiopresets.ts`) ; test `server/test/studio-presets.test.ts` | — | — |
| 4 | Analyse | « Quand est-ce que je dis tel mot ? » (recherche dans les mots minutés) | PARTIEL | Moment de chaque mot gardé (`server/src/studiowords.ts:21-34`) | Pas d'outil de recherche d'un mot ou d'une phrase ; le bot relit le montage | S |
| 5 | Analyse | Planche d'images, image seule, avant / après côte à côte, zones cachées par l'appli dessinées | PARTIEL | Image du film à un instant (`video_studio_still`, `server/templates/moneyprinter/still.py:1`), zones à garder libres (`server/src/studioplatforms.ts:28,37`) | Pas de planche d'images ni d'avant / après du **fichier final** à montrer au propriétaire | S |
| 6 | Analyse | Détecter les bandes noires ; centre du mouvement pour recadrer en 9:16 (sans choisir à la place de l'agent) | DIFFÉRENT | Suivi du visage et écran partagé (`server/src/studioreframe.ts:28-32,52`, `server/templates/moneyprinter/reframe.py`) ; test `server/test/studio-reframe.test.ts` | Sklubot va plus loin (cadre qui suit la personne, repères à la main). Bandes noires non détectées (rare). | — |
| 7 | Montage | Couper sans réencoder, coupe à l'image près, coupe « intelligente » qui ne réencode que les bords | DIFFÉRENT | Coupe dans le montage puis rendu complet en H.264 (`web/src/lib/studioTimelineOps.ts`, `render.py:158`) | Toujours réencodé : sans importance pour un Reel ; utile seulement pour raccourcir un long fichier sans perte | — |
| 8 | Montage | Mettre des clips bout à bout, fondus enchaînés | FAIT | Plans et transitions (`web/src/lib/studioPresets.ts:24`), 11 transitions stylisées (`studioStylized.ts`) ; test `server/test/studio-presets.test.ts` | — | — |
| 9 | Montage | Retirer les blancs avec une marge, retirer les « euh », couper seulement en fin de phrase | FAIT | Dérushage (`server/src/studioretakes.ts:2-3,19,38`) ; test `server/test/studio-rough-cut.test.ts` | — | — |
| 10 | Montage | Changer de format : recadrer, bandes, ou **fond flou** derrière l'image | PARTIEL | Remplir ou contenir (`web/src/lib/studioStory.ts:240`), variante par plateforme (`server/src/studiomultiexport.ts:27-32`) | Pas de fond flou derrière un clip horizontal dans un film vertical (très courant sur les réseaux) | S |
| 11 | Montage | Tenir une durée exacte (accélérer ou couper) | PARTIEL | Durée par plan, film borné à 5 min (`server/src/videostudio.ts:105-108,341`) | Pas de « fais-le tenir en 15 s » automatique | S |
| 12 | Montage | Tourner de 90°, miroir ; redresser un horizon penché | MANQUANT | — (rotation lue à l'import seulement, `rush.py:65`) | Tourner, retourner, redresser un clip filmé de travers | S |
| 13 | Montage | Désentrelacer une vieille vidéo | NON REPRIS | — | Les téléphones ne filment pas entrelacé. | — |
| 14 | Montage | Débruiter l'image (vidéo filmée le soir) | MANQUANT | — (nettoyage de la **voix** seulement : `server/templates/moneyprinter/clean.py:15-17`) | Débruitage de l'image en travail de fond, original gardé | S |
| 15 | Montage | Flouter ou pixeliser une zone donnée (adresse sur un colis, nom d'un client) | MANQUANT | Effet flou sur tout un calque ou tout le film (`server/src/studioeffects.ts`) | Flou sur un **rectangle** choisi, pendant un passage | S |
| 16 | Montage | Vue à plat d'une vidéo 360° | NON REPRIS | — | Hors usage. | — |
| 17 | Montage | Photo → clip avec zoom lent (Ken Burns) | FAIT | `web/src/lib/studioPresets.ts:93`, `server/src/studiomontage.ts:19,36` ; test `server/test/studio-workflows.test.ts` | — | — |
| 18 | Montage | Fond uni ou dégradé, carton de titre | FAIT | Fonds des 41 modèles animés (`server/src/studiomotionpresets.ts`) ; test `server/test/studio-motion.test.ts` | Pas de film à fond transparent (inutile ici) | — |
| 19 | Montage | Boucle, boomerang (avant puis arrière), lecture à l'envers | MANQUANT | — | Boucle courte d'un sachet qui tourne, pour une fiche produit | S |
| 20 | Montage | Stabiliser une vidéo tenue à la main (deux passes) | MANQUANT | — (recherche `vidstab`, `deshake` : rien) | Stabilisation en travail de fond ; vérifier que le FFmpeg de Debian a libvidstab | M |
| 21 | Montage | Série de photos numérotées → vidéo (time-lapse) | PARTIEL | Plans faits d'images (Studio) | Pas d'import d'une série de photos en un geste | S |
| 22 | Montage | Geler une image N secondes ; ajouter du noir au début ou à la fin | MANQUANT | — | Image figée de fin (produit + prix) en un geste | S |
| 23 | Montage | Vitesse par passage, rampes de vitesse | PARTIEL | Vitesse par calque ×0,25 à ×4, voix qui garde sa hauteur (`web/src/lib/studioSpeed.ts:2,17-29`) ; test `server/test/studio-features.test.ts` | Pas de rampe à l'intérieur d'un même clip | S |
| 24 | Montage | Plans de coupe (B-roll) par-dessus la voix | FAIT | `server/src/studiocutaways.ts:10`, `studiocutawaytool.ts` ; test `server/test/studio-cutaways.test.ts` | — | — |
| 25 | Montage | Chapitres et étiquettes dans le fichier | MANQUANT | — | Chapitres YouTube : se mettent aussi dans la description ; faible | S |
| 26 | Montage | Mosaïque de plusieurs clips (comparaison côte à côte) | MANQUANT | — | Avant / après produit, deux finitions de sachet côte à côte | S |
| 27 | Son | Nettoyer une voix (3 niveaux) | FAIT | `server/templates/moneyprinter/clean.py:15-17`, `server/src/studioclean.ts:12-14` ; test `server/test/studio-pipeline-e2e.test.ts` | — | — |
| 28 | Son | Musique baissée automatiquement sous la voix | FAIT | `server/src/studioducking.ts:2-3,9` ; test `server/test/studio-pipeline-e2e.test.ts` | — | — |
| 29 | Son | Compresseur, limiteur, porte, égaliseur, courbe de volume réglés par options typées | PARTIEL | Volume et sourdine par piste (Studio), compétence `server/skills-library/audio-ffmpeg/SKILL.md:18-26` (commandes ffmpeg à la main) | Pas d'outils typés ; suffisant pour l'usage actuel | S |
| 30 | Son | Volume sonore normalisé en deux passes (−14 LUFS, crête −1 dB), plusieurs cibles | FAIT | `server/templates/moneyprinter/render.py:164-179` ; test `server/test/studio-pipeline-e2e.test.ts` (−14 LUFS vérifié) | Une seule cible par plateforme (suffisant) | — |
| 31 | Son | Synchroniser deux enregistrements (téléphone + micro) par le son | MANQUANT | — | Utile si le propriétaire filme avec un micro séparé | M |
| 32 | Image | Sous-titres incrustés, coupure des lignes dans la zone sûre de la plateforme | FAIT | `web/src/lib/studioWordCaptions.ts:3`, zones (`server/src/studioplatforms.ts:37`) ; test `server/test/studio-rush-captions.test.ts` | — | — |
| 33 | Image | Sous-titres animés mot à mot, karaoké | FAIT | 6 styles (`web/src/lib/studioWordCaptions.ts:3,126`) ; test `web/scripts/studio-features.test.mjs` | — | — |
| 34 | Image | **Plusieurs langues** de sous-titres dans un même fichier (pistes activables) ; SRT à côté | PARTIEL | SRT / VTT téléchargeables (`web/src/lib/studioSubtitles.ts:10`, `web/src/components/StudioSubtitles.tsx:13-16`) ; traduction possible par la compétence `server/skills-library/sous-titres/SKILL.md` (§ 3) | Une seule piste dans le Studio ; pas de traduction FR → EN / ZH dans le Studio ; pas de pistes multiples dans le MP4 | M |
| 35 | Image | Police choisie selon l'écriture (chinois, japonais, coréen, arabe), émojis en couleur | MANQUANT | Polices de l'ordinateur des bots : DejaVu, Liberation, émojis Noto (`docker/desktop/Dockerfile:12-13`) | **Aucune police chinoise** : un sous-titre en chinois risque de s'afficher en carrés dans l'export (Chromium dessine les images). Non essayé. | S |
| 36 | Image | Logo / filigrane avec position, opacité, apparition, hors des boutons de l'appli | PARTIEL | Calques image avec position, échelle, opacité (`server/src/studioclips.ts:14,35`), modèle « logo-sting » (`server/src/studiomotionpresets.ts:383`), logo de la charte (`server/src/brandkit.ts:14`) | Pas de « mets mon logo dans le coin sur tout le film » en un geste depuis la charte, ni réplication dans l'export multi-plateformes | S |
| 37 | Image | Incrustation en petit (présentateur dans un coin) | FAIT | Bulle ronde (`server/src/studioclips.ts:17`), plan de coupe « En petit » (`server/src/studiocutaways.ts:10`) ; test `server/test/studio-layers.test.ts` | — | — |
| 38 | Image | Fond vert | MANQUANT | — | Utile pour des vidéos de présentation ; faible pour des vidéos produit | M |
| 39 | Image | Bandeaux, cartons, compteurs, autocollants réseaux, accroche d'ouverture, couleurs de marque | FAIT | 41 modèles en 10 familles (`server/src/studiomotionpresets.ts`), couleurs @1 @2 @3 (`server/src/studiolayers.ts:32,89,95`) ; test `server/test/studio-motion.test.ts` | — | — |
| 40 | Image | Vidéo HDR (iPhone, Dolby Vision) ramenée en SDR, codec HEVC accepté | MANQUANT | Un rush HEVC est **refusé** (`rush.py:70-71` : h264, vp8, vp9, av1 seulement ; message `server/src/studiorush.ts:107` « exporte le rush en MP4 depuis ton téléphone ») | L'iPhone filme par défaut en HEVC (souvent HDR) : conversion à l'import en H.264 SDR (tonemapping), original gardé | M |
| 41 | Image | Correction de base (exposition, contraste, saturation, balance des blancs), LUT | PARTIEL | 4 « looks » pour tout le film (`web/src/lib/studioPresets.ts:142`), effets (`server/src/studioeffects.ts`) | Pas de réglage lumière / balance des blancs par clip (photo de sachet trop jaune) ; pas de LUT | S |
| 42 | Livraison | Préréglages d'export par plateforme (taille, images/s, débit, son) | FAIT | `server/src/studioplatforms.ts:12,37`, `render.py:175` ; test `server/test/studio-pipeline-e2e.test.ts` | — | — |
| 43 | Livraison | Un montage → toutes les plateformes, tableau de ce que chacune a produit | FAIT | `server/src/studiomultiexport.ts:21,27`, couvertures rangées à côté ; test `server/test/studio-workflows.test.ts` | — | — |
| 44 | Livraison | Export GIF, maîtres pro (ProRes, DNxHR), séquence d'images | MANQUANT | — (export MP4 H.264 seulement) | **GIF / boucle légère** pour fiche produit, WhatsApp, e-mail ; maîtres pro : non utiles | S |
| 45 | Livraison | Contrôle du fichier livré : PASS / AVERTISSEMENT / ÉCHEC face à la plateforme, avec la correction | PARTIEL | Relecture du **montage** avant export (`web/src/lib/studioQuality.ts:10,17,42`) ; contrôle du **fichier** rendu : codec, taille, durée, piste AAC, 1 Go (`render.py:270-281`) | La mesure du fichier final (durée, 1080 × 1920, 30 i/s, LUFS, poids face à la limite de la plateforme) n'est pas montrée au propriétaire | S |
| 46 | Livraison | Petite copie légère pour l'analyse ou l'aperçu | DIFFÉRENT | Aperçus envoyés au modèle séparés des médias du rendu (`docs/STUDIO-VIDEO.md`, § Montage et rendu) | — | — |
| 47 | Orchestration | Tout le film décrit dans un fichier projet, rendu par étapes avec cache | DIFFÉRENT | Montage versionné (`server/src/videostudio.ts`), file d'export persistante (`server/src/studioqueue.ts:228-255`) ; test `server/test/studio-jobs.test.ts` | Sklubot a un vrai éditeur et des versions ; pas de cache par étape (non nécessaire à 5 min de film) | — |
| 48 | Orchestration | **Traitement par lots** d'un dossier (même recette sur 20 vidéos), surveillance d'un dossier | MANQUANT | — (un travail de chaque sorte à la fois par compte, `docs/STUDIO-VIDEO.md` § Travaux de fond) | « Mets ces 20 vidéos produit au format TikTok, avec mon logo et des sous-titres » | M |
| 49 | Orchestration | Plusieurs caméras alignées par le son, coupe vers qui parle | NON REPRIS | — | Hors usage d'une PME (une seule caméra le plus souvent). | — |
| 50 | Agents | Contrat lisible par machine dérivé des options de chaque outil ; serveur MCP (12 outils annoncés, 41 appelables) | DIFFÉRENT | Outils natifs `video_studio_*` avec schémas (`server/src/studiobottools.ts:72,121`) ; une liste d'opérations = une version annulable (`server/src/studioops.ts`) ; test `server/test/studio-motion.test.ts` | Bonne idée déjà appliquée autrement ; installer le serveur MCP serait un doublon | — |
| 51 | Agents | « Doctor » : liste des composants FFmpeg présents avant d'échouer | PARTIEL | Catalogue `video_workflow` (`server/src/videoworkflows.ts`), contrôles de version à la construction de l'image (`docker/desktop/Dockerfile:118,124`) | Pas de liste des filtres FFmpeg présents (zscale, vidstab, libass…) : à faire avant les points 20 et 40 | S |
| 52 | Agents | Essai à blanc, plan enregistré refusé si un fichier a changé, pas d'écrasement sans accord, originaux jamais modifiés | DIFFÉRENT | Version périmée refusée, opération fausse = rien d'appliqué (`docs/STUDIO-VIDEO.md` § Timeline), nettoyage qui garde l'original (`server/src/studioclean.ts:12-13`), lecture du rush sans protocole distant (`rush.py:1`, `render.py:118`) | Même prudence, autre forme | — |
| 53 | Agents | Page de relecture : cliquer un sous-titre, écrire ce qui doit changer, renvoyer la consigne à l'agent | NON REPRIS | Éditeur complet + bot qui modifie pas à pas (`server/src/studioops.ts`, `docs/STUDIO-VIDEO.md` § Timeline) | Sklubot fait mieux (on corrige directement, ou on le dit au bot dans le chat) | — |
| 54 | Agents | Transcription locale (Whisper, Parakeet), aucune donnée envoyée, journal d'usage éteint par défaut ; encodeurs carte graphique | NON REPRIS | Whisper local déjà là (`server/src/media.ts:218-229`) ; Sklubot n'envoie rien (`docs/audits/A-FAIRE.md` § 4) | Encodeurs carte graphique : le VPS n'en a pas. Le reste est déjà fait. | — |

---

## 3. Écarts de comportement

1. **Vidéos d'iPhone.** Source : `probe.py` lit HDR, Dolby Vision et HEVC ; `color.py` ramène en SDR BT.709 ; rien n'est refusé à cause du codec. Sklubot : `rush.py:70-71` refuse tout ce qui n'est pas H.264, VP8, VP9 ou AV1, et `studiorush.ts:107` demande de réexporter. Or l'iPhone filme par défaut en « Haute efficacité » (HEVC), souvent en HDR. Pour le propriétaire, c'est le premier obstacle : la vidéo produit filmée au téléphone est refusée. **Correctif** (M) : à l'import, si le rush est HEVC (et / ou HDR), en faire une copie H.264 SDR sur l'ordinateur du bot (tonemapping zscale si la compilation l'a, sinon conversion simple en le disant), en travail de fond, original gardé ; la lecture des mots et le dérushage partent de cette copie.
2. **Écritures non latines.** Source : choisit une police selon l'écriture du texte (`_common/fonts.py`) et se replie sur une police CJK du système. Sklubot : aucune police chinoise dans l'image (`Dockerfile:12-13`), alors que l'interface du CRM et Sklubot parlent chinois et que l'associé est en Chine. **Correctif** (S) : ajouter `fonts-noto-cjk` à l'image ; un test d'export avec une ligne en chinois, vérifiée sur une image du MP4.
3. **Vérifier ce qui est livré, et le dire.** Source : chaque outil mesure le fichier écrit et le rapport se termine par les vrais chiffres et l'image regardée (« Look: »). Sklubot mesure bien le fichier (`render.py:270-281`) mais échoue en silence ou réussit en silence. **Correctif** (S) : sur la carte de l'export, afficher « 15,0 s · 1080 × 1920 · 30 i/s · −14 LUFS · 8 Mo (limite TikTok : …) » et une image du milieu.
4. **Commandes brutes.** Source : aucun graphe de filtres ni chaîne de shell accepté de l'appelant ; chemins avec protocole refusés. Sklubot : le Studio est typé et ferme les protocoles distants (`render.py:118`), mais les compétences `sous-titres` et `audio-ffmpeg` font écrire au bot des commandes ffmpeg à la main dans le terminal de son ordinateur. Acceptable (conteneur isolé, copies de travail), à garder en tête si ces compétences grossissent.
5. **Lots.** Source : `batch.py` applique la même recette à un dossier, avec cache. Sklubot : un travail de chaque sorte à la fois par compte. Pour une PME qui reçoit 20 vidéos produit de l'usine, c'est le geste qui fait gagner le plus de temps après le Reel unique (§ 4, point 10).

---

## 4. À faire (classé par utilité pour le propriétaire)

Le propriétaire n'est pas développeur ; il fait des vidéos produit (sachets Mylar) et des contenus réseaux sociaux (formats verticaux, sous-titres, TikTok / Instagram / YouTube), avec un associé en Chine.

1. **Accepter les vidéos d'iPhone (HEVC, HDR)** : copie H.264 SDR faite à l'import, en travail de fond, original gardé, au lieu du refus actuel (`rush.py:70-71`, `studiorush.ts:107`). Vérifier d'abord la présence de zscale dans le FFmpeg de l'image (point 11). M.
2. **Polices chinoises** dans l'ordinateur des bots (`fonts-noto-cjk`) et test d'export d'un sous-titre en chinois. S.
3. **Sous-titres en plusieurs langues** : traduire la piste dans le Studio (FR → EN / ZH, relue par le propriétaire ou l'associé), exporter un SRT par langue et, au choix, des pistes activables dans le MP4. M.
4. **Logo de la charte en un geste** : coin choisi, taille, opacité, hors des boutons de la plateforme, sur tout le film et dans chaque export multi-plateformes. S.
5. **Fond flou** derrière un clip horizontal dans un film vertical (au lieu de couper les côtés). S.
6. **Stabiliser** une vidéo tenue à la main et **débruiter** une vidéo sombre, en travail de fond, original gardé. M.
7. **Correction simple par clip** : lumière, contraste, saturation, balance des blancs (sachet trop jaune sous une lampe). S.
8. **Montrer la mesure du fichier livré** sur la carte de l'export (durée, taille d'image, images/s, LUFS, poids face à la limite de la plateforme) avec une image du milieu. S.
9. **GIF ou boucle courte** (et boomerang) d'un produit, pour une fiche produit, WhatsApp ou un e-mail. S.
10. **Traitement par lots** : même recette (format, logo, sous-titres, volume) sur un dossier de vidéos, une carte de suivi par fichier. M.
11. **Liste des composants FFmpeg présents** dans l'image (zscale, vidstab, libass…) relue par le catalogue `video_workflow`, avant les points 1 et 6. S.
12. **FFmpeg dans `THIRD_PARTY_NOTICES.md`**, avec la licence réelle de la compilation Debian (LGPL ou GPL, à lire dans `ffmpeg -version`). S.
13. Plus tard, si le besoin apparaît : flouter une zone (adresse sur un colis), image figée de fin, tourner / redresser un clip, comparaison côte à côte, recherche d'un mot dit, synchroniser téléphone + micro, fond vert, chapitres YouTube. S à M chacun.

---

## 5. Non vérifié

- Licence réelle et options de compilation du FFmpeg de Debian dans l'image (GPL ou LGPL ; présence de zscale, libvidstab, libass) : rien n'a été exécuté.
- Rendu effectif d'un caractère chinois dans l'export du Studio (déduit de la liste des polices installées, pas essayé).
- Le code de chaque outil de la source n'a pas été relu en détail ; les fonctions viennent du README, de la liste des scripts et du contrat.
- Aucun test Sklubot relancé ; les preuves viennent du code et des noms de tests.
