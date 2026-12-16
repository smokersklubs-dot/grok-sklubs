# Creative Studio — feuille de route et critères de réception

Décision : un seul Studio, plusieurs moteurs locaux/adaptateurs et un format de projet versionné. Ne pas repartir de zéro ni remplacer les workflows vidéo déjà en place. Priorités WD03.1 puis V002/V003 confirmées; P0 signifie priorité fonctionnelle, pas droit de copier le code.

| Lot | Développement | Dépôts / briques | Preuve exigée |
|---|---|---|---|
| WD03.1 | Worker local de détourage CPU puis CUDA, modèles épinglés et empreintes | rembg, Sharp | PNG alpha, images synthétiques, comparaison contours/temps/RAM/VRAM; aucun réseau en inférence |
| WD03.2 | Segmentation vidéo et profondeur | SAM2, Depth Anything Small | Masques image/vidéo, stabilité temporelle et métriques, poids autorisés |
| V002 | Contrôle des dépenses | Studio existant, Higgsfield optionnel | Devis par opération, réservation atomique, approbation, idempotence, refus prix inconnu, rapprochement crédit |
| V003 | Adaptateur WD02 vers Studio vidéo | Konva/Motion + format existant | Rétrocompatibilité, conversions frames/secondes, mêmes pixels aperçu/export, audio synchronisé |
| V004 | Compositions HTML avancées | HyperFrames, Motion Canvas | Rendu local déterministe, sandbox, ressources autorisées, aucune télémétrie non consentie |
| V005 | Bibliothèque d'effets | PixelFX, Graphite, Lottie, ShotCraft | 20 à 50 recettes candidates, sélectionner sur qualité/licence, paramètres éditables et tests par effet |
| V006 | Montage assisté | video-use, ffmpeg-skill, MoviePy, références OpenMontage/Concat | Dérushage, cuts, recadrage, sous-titres, B-roll autorisé, annulation et comparaison versions |
| V007 | Son et rythme | librosa existant, faster-whisper, Demucs, ACE-Step, MMAudio | Mixage et séparation, bruitages synchronisés, provenance musicale et droits |
| V008 | Studio 3D et capture | Blender, Three.js, Rapier, TripoSR, Nerfstudio | GLB et images de référence, caméra, animation, isolation worker; pas Hunyuan3D sans droits UE |
| V009 | Amélioration visuelle | Real-ESRGAN, ComfyUI, modèles Wan/LTX/FramePack | Fidélité des logos/textes, coûts machine, mémoire, tests sur matériel réel; ressources réservées |
| V010 | Qualification et agents | Superpowers, Agent Browser, Playwright | Plans versionnés, tests avant validation, captures, FFprobe, preuves, rollback |

## Architecture
Projet privé (médias sources, références, licences, versions) → contrat de scène/pistes → orchestrateur et quotas → adaptateurs de rendu et IA → prévisualisation → export web/MP4 → contrôle qualité. 
Les adaptateurs ne prennent jamais de chemin arbitraire ou commande shell non contrôlée; accès par identifiants de fichiers du projet, contrôle MIME/taille, limites CPU/GPU, échéances et annulation. Aucun transfert externe sans approbation séparée. Exécution de scripts/plugins en environnement isolé, sans secrets hérités. Pour les outils qui analysent une vidéo de référence, vérifier droits et consentement, garder caractéristiques utiles uniquement et ne pas recopier des éléments protégés. Données SKLUBS exclues de la collecte et de la mémoire collective.

## Qualification initiale
Cas synthétique de lancement produit en 5 scènes, 20 s, 1920×1080, 30 fps (600 frames attendues). Vérifier audio, durée, résolution, images clés, droits d'assets, cadres de début/milieu/fin et export. Faire une révision du titre et du rythme sans régénérer les ressources. Cas supplémentaires: vidéo verticale 9:16, sous-titres, masque transparent, fondu, séparation audio, scène 3D. Ne pas annoncer 4K ou temps réel sans mesure.
Chaque PR contient licence exacte et commit, inventaire dépendances/poids, tests, captures, métriques, limitations et preuve de coût réel. D'abord mock et CPU; GPU ensuite si matériel autorisé. Aucune fusion ni déploiement automatique. Le dossier ne constitue pas un chantier codé ni une validation des performances.

## Sélection initiale
HyperFrames, ShotCraft, OpenMotion, video-use, ffmpeg-skill, Motion Canvas, PixelFX, rembg, Superpowers et Agent Browser. Adapter ce qui manque; les dépôts soumis à conditions restrictives restent en lecture seule. La popularité ne remplace ni sécurité ni adéquation.
