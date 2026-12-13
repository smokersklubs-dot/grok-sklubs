# Grand audit Creative Studio — 9 décembre 2026

Base SKLUBOT contrôlée : `4c7efd7c846d13089e9d7aeefcf8090b4f197362`. Recherche documentaire publique, pas une installation. Les étoiles sont des compteurs arrondis observés dans les résultats GitHub disponibles, susceptibles de varier et de provenir de dates de crawl différentes. 51 dépôts au-dessus du seuil lors du relevé; 25 lignes de rapprochement avec les captures et exceptions (dont doublons explicites). Sélection large, non exhaustive de GitHub. Les liens tronqués ne constituent pas une identification certaine. Toute licence doit être validée sur le commit retenu, dépendances, poids, polices, médias et conditions de service inclus.

## Corpus principal — seuil 10 000 étoiles

P0 = priorité fonctionnelle; P1 = qualification après socle; P2 = différé; R = référence ou revue juridique, aucun import automatique. Les licences notées sont des indications de l'audit initial, pas une autorisation générale de distribution.

| Domaine | Dépôt (source primaire) | Étoiles ≈ | Licence / condition | Capacité | Priorité | Décision proposée |
|---|---|---:|---|---|---|---|
| Agents | [obra/superpowers](https://github.com/obra/superpowers) | 334000 | MIT | Méthodes de conception, planification, revue et preuve | P0 | Adapter aux agents et à la CI; pas de second orchestrateur |
| Agents | [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) | 55900 | Apache-2.0 | Navigation, snapshots, contrôle UI | P0 | Compléter les outils navigateur existants, isolation et domaines autorisés |
| Agents | [microsoft/playwright](https://github.com/microsoft/playwright) | 102100 | Apache-2.0 | Tests reproductibles, captures | P0 | Étendre les tests Chromium existants |
| Montage | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | 97000 | Apache-2.0 (dépendances à vérifier) | Compositions HTML et rendu vidéo | P0 | Étendre l'intégration épinglée existante |
| Montage | [nexu-io/openmotion](https://github.com/nexu-io/openmotion) | 19200 | Apache-2.0 | Studio motion design piloté par agents | P0 | Auditer catalogue, composition et interface |
| Montage | [Vincentwei1021/video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) | 25800 | Apache-2.0 | Recettes de plans, rythme et storyboard | P0 | Étendre les références déjà présentes; Remotion séparément |
| Montage | [lemomo-ai/lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar) | 27000 | Conditions spécifiques du catalogue | Styles cinématographiques | R | Référence fonctionnelle; pas de copie commerciale sans autorisation |
| Effets | [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) | 12000 | MIT | Effets particulaires et sprites | P1 | Adapter des effets sélectionnés avec attribution |
| Montage | [OpenMontageInc/OpenMontage](https://github.com/OpenMontageInc/OpenMontage) | 86500 | AGPL-3.0 | Pipelines de montage par agents | R | Étudier l'architecture; revue des obligations réseau |
| Montage | [browser-use/video-use](https://github.com/browser-use/video-use) | 32100 | MIT | Montage vidéo commandé par code | P0 | Comparer dérushage et opérations existantes |
| Montage | [kajisho5/ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) | 15300 | MIT | Outils FFmpeg structurés et validation | P0 | Adapter commandes autorisées et contrôles |
| Montage | [remotion-dev/remotion](https://github.com/remotion-dev/remotion) | 78400 | Licence Remotion spécifique | Vidéo programmable React | R | Vérifier droits SaaS avant toute inclusion |
| Montage | [FFmpeg/FFmpeg](https://github.com/FFmpeg/FFmpeg) | 69100 | LGPL/GPL selon configuration | Décodage, encodage, filtres, mixage | P0 | Réutiliser moteur et vérifier build/codecs |
| Montage | [obsproject/obs-studio](https://github.com/obsproject/obs-studio) | 80200 | GPL-2.0 (révision à confirmer) | Capture écran et scènes | P2 | Interopérabilité avec capture locale |
| Montage | [mifi/lossless-cut](https://github.com/mifi/lossless-cut) | 46900 | GPL-2.0 | Découpage sans réencodage | R | Étudier UX et précision des coupes |
| Montage | [mltframework/shotcut](https://github.com/mltframework/shotcut) | 15900 | GPL-3.0 | Montage non linéaire et filtres | R | Référence fonctionnelle |
| Montage | [Zulko/moviepy](https://github.com/Zulko/moviepy) | 15300 | MIT | Composition Python | P1 | Worker facultatif; comparer à FFmpeg |
| Montage | [harry0703/MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo) | 148000 | MIT (révision à confirmer) | Automatisation de films courts | P1 | Auditer delta avec adaptateur existant |
| Montage | [jub0t/Concat](https://github.com/jub0t/Concat) | 25200 | AGPL-3.0 à confirmer | Timeline et montage agentique | R | Étudier API, export et pistes sans copier |
| Montage | [webadderallorg/Recordly](https://github.com/webadderallorg/Recordly) | 36600 | AGPL-3.0 | Capture, zoom et pointeur | R | Étudier workflow de démo logicielle |
| Montage | [HBAI-Ltd/Toonflow-app](https://github.com/HBAI-Ltd/Toonflow-app) | 24000 | MIT | Storyboard et continuité des personnages | P1 | Étudier canvas et métadonnées de scènes |
| Montage | [NickeManarin/ScreenToGif](https://github.com/NickeManarin/ScreenToGif) | 28000 | MS-PL | Capture et montage GIF | P2 | Référence Windows, pas worker Linux |
| Montage | [krillinai/OpenCreator](https://github.com/krillinai/OpenCreator) | 15000 | À vérifier | Création vidéo et doublage | P2 | Audit licence avant réutilisation |
| Motion | [motion-canvas/motion-canvas](https://github.com/motion-canvas/motion-canvas) | 20800 | MIT | Animations programmables et timeline | P1 | Adapter primitives et export |
| Motion | [motiondivision/motion](https://github.com/motiondivision/motion) | 36200 | MIT | Animation déclarative | P0 | Déjà utilisé dans WD02 |
| Motion | [airbnb/lottie-web](https://github.com/airbnb/lottie-web) | 32900 | MIT | Animation vectorielle | P1 | Importer format et lecteur, valider ressources |
| Motion | [greensock/GSAP](https://github.com/greensock/GSAP) | 32000 | Licence GSAP spécifique | Timeline et effets avancés | R | Vérifier restrictions éditeur visuel concurrent |
| Motion | [greensock/gsap-skills](https://github.com/greensock/gsap-skills) | 19500 | MIT (textes) | Méthodes d'animation | P2 | Distinguer licence des guides et runtime |
| Motion | [3b1b/manim](https://github.com/3b1b/manim) | 97500 | MIT | Animations mathématiques | P2 | Référence distincte de Manim Community |
| Motion | [ManimCommunity/manim](https://github.com/ManimCommunity/manim) | 43700 | MIT | Animations explicatives et vectorielles | P1 | Worker Python isolé |
| Motion | [GraphiteEditor/Graphite](https://github.com/GraphiteEditor/Graphite) | 28200 | MIT/Apache-2.0 | Éditeur graphique nodal | P1 | Étudier modèle de graphes et effets |
| Motion | [pixijs/pixijs](https://github.com/pixijs/pixijs) | 49100 | MIT | Rendu 2D accéléré | P1 | Rendu effets; ne pas dupliquer Konva inutilement |
| 3D | [mrdoob/three.js](https://github.com/mrdoob/three.js) | 120700 | MIT | Rendu WebGL/WebGPU | P0 | Réutiliser socle existant |
| 3D | [pmndrs/react-three-fiber](https://github.com/pmndrs/react-three-fiber) | 34200 | MIT | Intégration React/Three.js | P1 | Tester compatibilité React |
| 3D | [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | 38000 | Mixte / GPL-3.0 à vérifier | Pilotage Blender | R | Processus isolé, commandes typées, pas de Python libre |
| 3D | [blender/blender](https://github.com/blender/blender) | 23200 | GPL (révision à confirmer) | Rendu, animation, compositing | P1 | Worker Blender externe |
| 3D | [nerfstudio-project/nerfstudio](https://github.com/nerfstudio-project/nerfstudio) | 12200 | Apache-2.0 | Reconstruction 3D NeRF | P2 | Qualifier GPU et export |
| 3D | [graphdeco-inria/gaussian-splatting](https://github.com/graphdeco-inria/gaussian-splatting) | 24700 | Licence spécifique restrictive | Reconstruction 3D gaussienne | R | Pas de déploiement commercial sans droits |
| 3D | [Tencent-Hunyuan/Hunyuan3D-2](https://github.com/Tencent-Hunyuan/Hunyuan3D-2) | 15400 | Licence communautaire territoriale | Image vers maillage 3D | R | Licence excluant notamment UE; bloqué sans permission |
| Audio | [openai/whisper](https://github.com/openai/whisper) | 114400 | MIT | Transcription | P0 | Réutiliser service existant |
| Audio | [SYSTRAN/faster-whisper](https://github.com/SYSTRAN/faster-whisper) | 27400 | MIT | Transcription optimisée | P1 | Benchmark CPU/GPU contre existant |
| Audio | [facebookresearch/demucs](https://github.com/facebookresearch/demucs) | 10400 | MIT; dépôt archivé | Séparation voix/instruments | P2 | Évaluer fork maintenu; pas de dépendance critique |
| Audio | [ACE-Music/ACE-Step-1.5](https://github.com/ACE-Music/ACE-Step-1.5) | 15600 | MIT code; poids à contrôler | Musique générative | P2 | Worker local, vérifier droits des sorties |
| IA visuelle | [Comfy-Org/ComfyUI](https://github.com/Comfy-Org/ComfyUI) | 150600 | GPL-3.0 | Orchestration de modèles et graphes | P1 | Worker séparé; nœuds approuvés et réseau fermé |
| IA visuelle | [danielgatis/rembg](https://github.com/danielgatis/rembg) | 26100 | MIT code; modèles distincts | Détourage local | P0 | WD03.1; empreinte poids et benchmark |
| IA visuelle | [facebookresearch/sam2](https://github.com/facebookresearch/sam2) | 20300 | Apache-2.0/BSD-3-Clause selon composants | Segmentation image et vidéo | P1 | Masques temporels et rotoscopie |
| IA visuelle | [xinntao/Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | 38000 | BSD-3-Clause | Super-résolution | P1 | Worker local, comparer fidélité et coût |
| IA visuelle | [lllyasviel/FramePack](https://github.com/lllyasviel/FramePack) | 17400 | Apache-2.0; modèles distincts | Génération vidéo à mémoire réduite | P2 | Essais GPU réels avant promesse |
| IA visuelle | [Wan-Video/Wan2.2](https://github.com/Wan-Video/Wan2.2) | 17500 | Apache-2.0 à confirmer au pin | Génération vidéo | P2 | Étendre Wan2GP existant |
| IA visuelle | [Lightricks/LTX-Video](https://github.com/Lightricks/LTX-Video) | 11600 | Apache-2.0 code; poids distincts | Génération vidéo | P2 | Comparer aux modèles disponibles |
| Image | [KDE/krita](https://github.com/KDE/krita) | 10900 | GPL-3.0 / composants mixtes | Dessin, textures et animation | R | Interopérabilité fichiers, référence UX |

## Inventaire des captures et exceptions

| Capture | Référence | Élément affiché | Statut | Traitement |
|---|---|---|---|---|
| Capture 1 | [obra/superpowers](https://github.com/obra/superpowers) | Brainstorming, Writing Plans, Subagent-Driven Development, Verification Before Completion et guide OpenCode | 334k; dans le corpus principal | Lire les compétences; adapter au cycle existant |
| Capture 1 | [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) | Agent Browser, documentation des skills, sécurité | 55.9k; dans le corpus principal | https://agent-browser.dev/security ; réutiliser isolation et tests |
| Capture 2 | [lemomo-ai/lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar) | Lemo Opuscar | 27k; dans le corpus principal | Licence catalogue commerciale à clarifier |
| Capture 2 | [ManimCommunity/manim](https://github.com/ManimCommunity/manim) | Manim (variante 3b1b aussi recensée) | 43.7k; dans le corpus principal | Animations explicatives |
| Capture 2 | [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) | PixelFX | 12k; dans le corpus principal | VFX |
| Capture 2 | [librosa/librosa](https://github.com/librosa/librosa) | librosa | ≈9.8k, ISC; exception | Déjà natif pour le rythme |
| Capture 2 | [Vincentwei1021/video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) | Video ShotCraft | 25.8k; dans le corpus principal | Déjà épinglé |
| Capture 2/4 | [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | Blender MCP | 38k; dans le corpus principal | Licence à réconcilier |
| Capture 2 | [pmndrs/react-three-rapier](https://github.com/pmndrs/react-three-rapier) | React Three Rapier | ≈2.2k, MIT; exception | Déjà référencé |
| Capture 3 | [matt-j-penny/rough-cut](https://github.com/matt-j-penny/rough-cut) | Rough Cut | ≈11 étoiles; licence non établie | Référence dérushage |
| Capture 3 | [matt-j-penny/free-b-roll](https://github.com/matt-j-penny/free-b-roll) | Free B-Roll | ≈13 étoiles; licence non établie | Droits de chaque média, éventuels coûts API |
| Capture 3 | [matt-j-penny/ai-video-marketing](https://github.com/matt-j-penny/ai-video-marketing) | Motion Graphics — candidat apparenté, URL exacte non résolue | ≈11 étoiles, MIT | Ne pas assimiler au lien tronqué |
| Capture 3 | [matt-j-penny/storyboard](https://github.com/matt-j-penny/storyboard) | Storyboard | ≈14 étoiles; licence non établie | Fiche storyboard |
| Capture 3 | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | Reverse Any Video | 97k; skill du dépôt principal | https://github.com/heygen-com/hyperframes/blob/main/skills/reverse-any-video/SKILL.md ; contenu autorisé, télémétrie désactivée/consentement |
| Capture 3 | [getopenscreen/openscreen](https://github.com/getopenscreen/openscreen) | Screen Capture | ≈9.1k, MIT; exception | Capture locale |
| Capture 3 | [WangWilly/gaze-correction-cam](https://github.com/WangWilly/gaze-correction-cam) | Eye Correction — candidat, lien exact non résolu | ≈132, BSD-3-Clause | Caméra; pas encore validé sur rush |
| Capture 3 | [Peter-Dated-Projects/2026-06-04_claude-motion-design](https://github.com/Peter-Dated-Projects/2026-06-04_claude-motion-design) | Rotoscoping — candidat, lien exact non résolu | Étoiles/licence non établies | SAM2 local, audit avant usage |
| Capture 3 | [hkchengrex/MMAudio](https://github.com/hkchengrex/MMAudio) | Sound Effects | ≈2.4k; licence à vérifier | Effets sonores synchronisés |
| Capture 3 | [ACE-Music/ACE-Step](https://github.com/ACE-Music/ACE-Step) | Background Music — famille identifiée, lien exact non résolu | Seuil non établi | Alternative récente ACE-Step-1.5 dans corpus principal |
| Capture 4 | [VAST-AI-Research/TripoSR](https://github.com/VAST-AI-Research/TripoSR) | TripoSR | ≈7.6k, MIT; exception | Image vers 3D, poids et GPU à tester |
| Capture 4 | [nerfstudio-project/nerfstudio](https://github.com/nerfstudio-project/nerfstudio) | Nerfstudio | 12.2k; dans le corpus principal | Reconstruction |
| Capture 4 | [graphdeco-inria/gaussian-splatting](https://github.com/graphdeco-inria/gaussian-splatting) | 3D Gaussian Splatting | 24.7k; dans le corpus principal | Licence restrictive |
| Capture 4 | [Tencent-Hunyuan/Hunyuan3D-2](https://github.com/Tencent-Hunyuan/Hunyuan3D-2) | Hunyuan3D-2 | 15.4k; dans le corpus principal | Ne pas activer en UE sans permission |
| Complément | [DepthAnything/Depth-Anything-V2](https://github.com/DepthAnything/Depth-Anything-V2) | Estimation de profondeur | ≈9.3k; exception technique WD03 | Small Apache-2.0, autres poids non commerciaux à vérifier |
| Complément | [storytold/effectcraft](https://github.com/storytold/effectcraft) | Effets programmables | ≈9.7k; exception technique VFX | MIT/Apache-2.0 selon composants à vérifier |

Superpowers : lire Brainstorming, Writing Plans, Subagent-Driven Development, Verification Before Completion et le [guide OpenCode](https://github.com/obra/superpowers/blob/main/docs/README.opencode.md). Agent Browser : vérifier la [sécurité](https://agent-browser.dev/security). Les quatre images sont la source des intitulés; les URL complètes sont issues de la recherche. Les candidats Eye Correction, Rotoscoping, Background Music et Motion Graphics restent à confirmer par les liens originaux.

## Comparaison avec SKLUBOT

- [Catalogue vidéo](https://github.com/smokersklubs-dot/grok-sklubs/blob/4c7efd7c846d13089e9d7aeefcf8090b4f197362/server/src/videoworkflows.ts) : ShotCraft, Rapier, librosa, HyperFrames et guides d'animation sont déjà référencés; HyperFrames est décrit comme natif pour la frise. Ne pas réinstaller les mêmes outils.
- [Studio existant](https://github.com/smokersklubs-dot/grok-sklubs/blob/4c7efd7c846d13089e9d7aeefcf8090b4f197362/docs/STUDIO-VIDEO.md) : 41 modèles graphiques, édition des pistes et images clés, rendu MP4, Whisper, Piper, rythme, Wan2GP, Higgsfield; documentation et code, pas preuve de déploiement. Étendre le format et le rendu existants.
- [Compétences](https://github.com/smokersklubs-dot/grok-sklubs/blob/4c7efd7c846d13089e9d7aeefcf8090b4f197362/docs/COMPETENCES.md) : Agent Browser dogfood déjà adapté, OpenDesign et autres méthodes présentes. Superpowers doit renforcer le workflow plutôt que multiplier les agents.
- Les PR WD02 et V001 sont des chantiers séparés; ne pas compter leurs fonctionnalités comme présentes en production.

## Garde-fous et licences

MIT/Apache/BSD/ISC : préserver notices, vérifier dépendances et poids. GPL/AGPL : ne pas incorporer automatiquement au produit; obligations de distribution ou réseau à examiner, même si utilisé en service distinct. Remotion, GSAP, Lemo Opuscar et Hunyuan3D ont des conditions spécifiques : lire la licence exacte et obtenir les permissions nécessaires. Gaussian Splatting : licence de recherche à vérifier pour commerce. Références : [GSAP](https://gsap.com/standard-license/), [Remotion](https://www.remotion.dev/docs/license), [Gaussian Splatting](https://github.com/graphdeco-inria/gaussian-splatting/blob/main/LICENSE.md), [Hunyuan3D](https://github.com/Tencent-Hunyuan/Hunyuan3D-2). Ne pas assimiler licence du code à licence des poids, musiques, polices, assets ni des rendus.

Un catalogue GitHub ne prouve ni disponibilité CPU/GPU, ni sécurité, ni droits commerciaux. Aucun téléchargement de modèle, import de code, test de performance ou appel payant exécuté dans cet audit. Les données privées restent isolées; aucune collecte SKLUBS par scanner ou mémoire collective. 
