# Ollobu · Video Studio V1 Pro — spécification de livraison

**État : mandat de développement et de recette, pas une déclaration de produit livré.**  
Référence du code audité : `main` à [49309ac](https://github.com/smokersklubs-dot/grok-sklubs/tree/49309ac441f136f1df6e8ee113b522d4697bbbe7), 27 décembre 2026. Aucune fusion ni mise en production ne découle de ce document.

## 1. Objectif produit et invariants

Un véritable studio vidéo pour un client qui ne sait pas monter, mais qui veut un résultat de niveau professionnel : **décrire, importer, créer, analyser, corriger, prévisualiser, monter et exporter sans quitter son projet**. Le chat peut agir sur le montage comme un monteur expérimenté ; l'utilisateur garde le même projet et peut reprendre manuellement chaque geste. CapCut sert de référence fonctionnelle mobile et Premiere/DaVinci de références pour la précision et la profondeur des outils, sans copier leurs interfaces, marques, code ou contenus.

- Conserver la direction artistique, la navigation et les moteurs existants. Une timeline native, une source de vérité, les mêmes contrats de commandes et de versions. Aucun deuxième studio concurrent.
- Originals immuables, pistes éditables, retouches non destructives, versions/restauration, historique même après redémarrage. Pas de nouveau rendu global pour modifier un titre, une coupe ou un angle de caméra.
- Aucun faux succès ou texte technique superflu : un outil réellement indisponible est annoncé comme tel ; un export avec une composante manquante n'est jamais présenté comme complet.
- Chemin local/CPU privilégié : performances mesurées, accélération GPU facultative, aucun achat, abonnement, crédit ou appel payant implicite.
- Respect des droits : médias appartenant au client ou autorisés pour cet usage, musique originale ou fournie/licenciée, provenance des éléments conservée. Une référence ne donne pas le droit de copier une œuvre, une musique ou une marque ; pas de reconstruction de bandes-son protégées à partir d'une référence.

## 2. Trois parcours indépendants, un seul projet

| Parcours | Entrée et résultat client | Recette de référence |
|---|---|---|
| A · Montage classique / Reels / vlogs | Rushs réellement importés, sélection des meilleurs passages, rythme, voix, musique, transitions, texte et sous-titres ; timeline multipiste modifiable ; export adapté à la diffusion. | Reel vertical original de 20 s puis vlog d'environ 60 s, avec dialogue, ambiances et trois rushs. Corriger l'ouverture sans réécrire les autres plans, puis rouvrir/exporter. |
| B · Création 3D native | Brief ou concept produit → scène originale éditable (géométrie, matériaux, éclairage, animation, caméra) → aperçu interactif WebGL/Three.js → rendu local par adaptateur 3D, dont C++ quand c'est pertinent. | Plan produit synthétique 5–10 s ; modifier uniquement l'angle de caméra par le chat ; conserver décor, matériaux, mouvement et audio ; compiler/rendre puis insérer dans la timeline. |
| C · Vidéo de référence → nouvelle scène 3D | Une vidéo autorisée sert à analyser cadrage, lumière, mouvement, timing, composition, dimensions connues et contraintes. Le studio produit une scène et un rendu **originaux**, modifiables ; il indique les éléments inférés et les limites de fidélité. | Une vidéo produit fictive et un brief de recréation original ; rapport de découpage + scène sauvegardée ; modifier matière et caméra sans regénérer le montage entier ; démontrer la réouverture et l'export. |

Le parcours A ne dépend pas de la 3D ; le parcours B n'exige aucun rush ; le parcours C n'est ni une promesse de copie à l'identique ni un simple filtre vidéo. Les trois peuvent se combiner dans un même projet (un plan 3D importé comme média versionné, pas une fusion irréversible).

### Contrat de la chaîne 3D

- Reprendre [creative-scene3d.ts](../server/src/creative-scene3d.ts), [creative-camera-timeline.ts](../server/src/creative-camera-timeline.ts), [creative-production3d.ts](../server/src/creative-production3d.ts) : scènes validées, révisions et empreintes, trajectoires caméra, plan de production à frames, capacités de rig/morph. Les indicateurs `rendered:false`, `executed:false` actuels ne doivent pas être transformés en preuves visuelles.
- Séparer scène/aperçu du moteur de rendu. Prévoir un adaptateur local versionné : entrée scène + actifs vérifiés + caméra/animation + paramètres ; sortie images indexées ou clip + rapport (frame, durée, codec, ressources, erreurs). Le C++ sert au rendu/accélération si utile, pas à refaire la timeline et le mixage. Blender/Godot ou WebGL existants ne sont pas un moteur C++ vidéo natif déjà certifié.
- Transporter scène/manifestes et actifs de préférence via formats standards éditables (glTF/GLB si compatible, sources versionnées), textures et rig contrôlés, pas de chemin externe arbitraire. Compiler et tester l'adaptateur sur l'OS visé, gérer absence d'accélération, limite de mémoire, interruption, reprise, images manquantes et vérification de chaque frame. Ne jamais présenter comme compatible un matériel non testé.
- Rendu 3D insérable comme actif avec lien vers la révision de scène : remplacement ciblé du plan, son/coupes autres inchangés. Aperçu léger et rendu final séparés. Les transformations du chat passent par la même validation/annulation que la timeline.

## 3. État de départ constaté dans le dépôt

| Domaine | Code/documentation existante | À prouver ou compléter |
|---|---|---|
| Montage | [StudioStory](../server/src/videostudio.ts), [studioops](../server/src/studioops.ts), [timeline](../web/src/components/StudioTimeline.tsx), [opérations](../web/src/lib/studioTimelineOps.ts), [sélection/édition](../web/src/lib/studioTimelineEdit.ts). Pistes indépendantes, coupes/déplacements/trim/split, avertissements, transitions, regroupement de certaines animations, ripple, vitesse constante et correction de textes. | Convergence entre chat/éditeur/export ; exactitude à l'image, reverse/freeze, vitesse variable, J/L liés, rolling/slip/slide, regroupement universel et édition multicaméra. |
| Audio/voix | Courbes de volume, gain/fades, pistes de voix/solo, atténuation sous les paroles, nettoyage, rythme, sous-titres SRT/VTT et mots chronométrés, exports normalisés. [Réglages](../server/src/studioproductionsettings.ts), [mix/presets](../server/src/studioplatforms.ts). | Voix réelle/micro sur appareils, précision de synchronisation, EQ/balance/compresseur/limiteur et isolation voix selon capacité, retouche indépendante d'une prise. |
| Images et effets | [Cadre sujet](../server/src/studioreframe.ts) : suivi pour recadrage avec corrections manuelles ; modes de fusion, masques géométriques, chroma, animation, effets de couleur, [LUT](../server/src/studiolut.ts). [Qualité](../server/src/studioquality.ts) : contrôles de montage/échantillons, aujourd'hui essentiellement avertissements. | Masques libres et animés, suivi d'objet pour y attacher un calque, stabilisation, rotoscopie selon matériel et droits, étalonnage/aperçu/rendu concordants. |
| Formats et export | [studioMP4](../server/src/studiomp4.ts), file persistante, MP4 H.264/AAC, préréglages vertical/carré/paysage. [StudioPlatforms](../server/src/studioplatforms.ts) fixe 30 i/s selon préréglage ; [timelineOps](../web/src/lib/studioTimelineOps.ts) utilise encore FRAME=1/25. | **4:5 n'est pas accepté par le contrat principal actuel** (wide/vertical/square). Cadence/horodatage commun, formats/codecs/débits libres, proxy, contrôle de bout en bout et exports réels sur appareils. Corriger le décalage 25/30 au lieu de déclarer l'édition à l'image déjà réalisée. |
| Analyse 3D/référence | [Découpage](../server/src/videobreakdown.ts) FFmpeg et images de plans, schéma/empreintes scène, caméra et production 3D. | Pas de chaîne vérifiée « vidéo référence → modèle 3D géométriquement fidèle → rendu C++ → timeline ». Attribuer explicitement les estimations et les corrections manuelles. |

Les inventaires à conserver et compléter sont [STUDIO-VIDEO.md](STUDIO-VIDEO.md), [matrice VIDEO TOOLS MASTER](video-tools/MATRICE-OUTILS-VIDEO.md) (164 capacités cataloguées, 67 qualifiées automatiquement selon son historique, pas 164 fonctions prouvées), [spécification S01–S33](VIDEO-STUDIO-PRO-SCREEN-SPEC.md). La matrice doit rester générée depuis sa source JSON, pas corrigée à la main. Les termes historiques, limites et états ne constituent pas une mesure de sortie fraîche.

**Preuves historiques à ne pas surinterpréter :** [studio-pipeline-e2e](../server/test/studio-pipeline-e2e.test.ts) décrit de vrais essais FFmpeg/Chromium, MP4 TikTok et YouTube 30 i/s H.264/AAC, contrôle ffprobe et LUFS, mais Whisper simulé dans la recette et non réception sur téléphone. [Tests timeline](../web/scripts/studio-timeline-edit.test.mjs), [fonctions montage](../server/test/studio-motion.test.ts), [montage/features](../server/test/studio-features.test.ts) et [caméra](../server/test/creative-camera-timeline.test.ts) existent ; à rejouer sur le même candidat, sans créditer automatiquement leurs résultats historiques.

**Travail en cours :** [PR #399](https://github.com/smokersklubs-dot/grok-sklubs/pull/399) (brouillon, tête relevée `c973420`) refuse de déclarer l'export terminé si la frise HyperFrames demandée manque ; preuve ciblée Python avec moteur indisponible injecté et test de job préparé. Ce n'est pas une validation complète FFmpeg/Chromium ni un déploiement. Ne pas écraser cette branche. [PR #391](https://github.com/smokersklubs-dot/grok-sklubs/pull/391) reste le candidat d'intégration général à coordonner, pas une preuve de livraison vidéo.

## 4. Cahier des charges V1 Pro

### Timeline et montage à l'image près (P0)

- Projet versionné : cadence rationnelle (24/25/30, 50/60 si capacité ; 23,976/29,97/59,94 si source et export qualifiés), dimensions et espace couleur explicites. Le temps de coupe s'exprime en numéro d'image/timebase canonique ; aux interfaces en secondes uniquement conversion documentée. Ne pas arrondir différemment entre UI, bot et rendu.
- Détecter VFR, rotation/orientation, métadonnées et codec à l'import ; conserver mapping source PTS ↔ timeline et dérivés avec hash. Un changement de cadence/format est proposé avec aperçu et confirmation, jamais modification silencieuse des projets anciens.
- Scrubbing, lecture image par image/clavier, snap sur plan/tête/repère/temps fort, in/out, couches principales/superposées, audio lié/délié, J/L cuts, trim/ripple, rolling/slip/slide, multi-sélection, verrouillage piste, duplication, groupes et repères. Une opération continue = une transaction undo ; annulation avant enregistrement restaure la prévisualisation confirmée.
- Reverse/freeze et speed ramp : pas de simulation visuelle seulement ; définir mapping temporel source avec audio explicite (piste liée/déliée, qualité de pitch préservée ou refus contrôlé), points et easing, aperçu identique au rendu. Freeze intentionnel annoté pour ne pas déclencher le contrôle de panne vidéo.

### Média, fluidité et compositing (P0/P1)

- Média originel vérifié, proxy à résolution réduite en arrière-plan, miniature/waveform et cache par empreinte. Les proxies ne deviennent jamais le média final. Reconnexion et relink par identité/hash, pas par seul nom ; media missing et codec inaccessible clairement signalés. Limites actuelles documentées (60 plans, 48 clips, 300 s, import jusqu'à 1 Go selon quota) : étendre uniquement après essais de charge, quotas et récupération.
- Preview fluide en 1/2 ou 1/4, seek/décodage borné, annuler/prioriser les tâches, libérer les ressources. Profil CPU/GPU, mémoire/disque/temps d'encodage mesurés sur Acer et serveur autorisé, pas de promesse 4K/60 sur matériel inconnu.
- Recadrage/rotation/échelle/opacité/blend, chroma et matte, masque libre et animé (feather/inversion, points et keyframes), suivi objet/caméra visible et corrigeable avec perte de suivi explicite, stabilisation et crop compensé. Aucun modèle imposé : capacité locale testée avant de présenter un bouton actif.
- Les masques et réglages peuvent être attachés à un clip stable, changés isolément, dupliqués ou réinitialisés ; réutiliser les calques/keyframes natifs. Rendu de l'animation et du compositing identique entre aperçu et export, y compris les arrière-plans et textes.

### Son, voix, sous-titres et image (P0/P1)

- Pistes dialogue/voix off, musique, bruitage, ambiance indépendantes ; waveform, mute/solo, gain, panoramique, courbe de volume, fade/ducking sous voix, EQ, compresseur/limiteur, réduction de bruit. Isolateur/extraction de voix optionnel et qualifié sur le matériel réel. Ne pas régénérer une voix ou un son d'origine sans demande.
- Synchronisation à l'image près et stabilité A/V sur transitions, vitesse, remplacement de plan, réexport. Export voix/pistes séparées lorsque demandé, sans exposer des sources dont le client n'a pas le droit de redistribuer.
- Transcription réelle FR/EN/ZH selon modèle disponible, sous-titres mot à mot/phrases, édition SRT/VTT, positions/zones de sécurité, style, polices, fond/contour, contraste et rendu mobile. Ne pas présenter transcription simulée comme réelle ; possibilité de corriger les mots et leurs timecodes sans modifier l'audio.
- Étalo non destructif par plan et calque d'ajustement : exposition, WB/température, contraste, saturation, niveaux, courbes, LUT .cube contrôlée ; scopes waveform/vectorscope/histogramme et correspondance écran → export. Gérer SDR/sRVB ou Rec.709 et les conversions déclarées ; HDR/10 bits uniquement si pipeline vérifié. Pas de promesse de qualité professionnelle à partir de la seule présence des curseurs.

### Export et formats (P0)

- Formats natifs exacts 16:9, 9:16, 1:1, **4:5 (1080×1350)** ; cadres adaptés, zones sûres révisables, jamais étirement automatique. Ajout libre de dimensions si limite et codecs supportés.
- Baseline de livraison interopérable **MP4 H.264 + AAC 48 kHz**, résolution et débit explicites ; variantes WebM/Opus, HEVC/AV1, MOV/ProRes ou intermédiaire seulement si encodeur/décodeur, droits/licences et plateformes testés. 4K, 50/60 i/s et codecs avancés sont des cibles de capacité, pas acquis.
- File d'export persistante, état réel (attente, encodage, vérification, terminé, erreur/annulé), reprise/redémarrage sans doubler une sortie, consommation/temps/disque indiqués. Pas de MP4 validé en cas de piste ou effet demandé manquant (PR #399, HyperFrames).
- Contrôle réel avant succès : ffprobe (codec, dimensions, cadence, durée, flux audio), décodage intégral, nombre de frames attendu et échantillons visuels, audio LUFS/crête/absence de saturation et synchronisation. Les avertissements artistiques peuvent être acceptés, mais fichier corrompu, ressource manquante et format faux sont bloquants. Vérifier l'export sur le téléphone et l'ordinateur qui le consommeront.

## 5. Chat et artefacts : même contrat

- Une demande naturelle → analyse du projet/brief, choix des outils natifs `video_studio_edit`, catalogue, analyse rush/3D, `video_studio_render` → proposition structurée, comparaison visuelle → validation si nécessaire → résultat et preuve. Reprendre [applyOps](../server/src/studioops.ts), commandes **atomiques** et révision attendue, ne pas inventer d'opération non reconnue.
- Exemples : « Raccourcis seulement l'intro de 0,5 s », « Coupe le silence après cette phrase », « Garde les dialogues, baisse la musique de 6 dB », « Mets ce plan en 4:5 en gardant le sujet », « Déplace la caméra 3D sans changer la lumière ». Vérifier que seules les pistes/frames explicitement visées changent, prévisualiser et pouvoir annuler. Si l'outil n'existe pas, coder/raccorder et le tester plutôt que prétendre l'avoir utilisé.
- Artefact vidéo privé éditable depuis le chat ; lien vers **projet** (timeline, révision, sources autorisées, scène 3D éventuelle), pas uniquement MP4. Reprise dans Design/Canvix des visuels/titres, mise à jour ciblée après confirmation sans publier automatiquement. Partage explicite selon droits, aperçu lecteur, export et copie privée séparés ; révoquer sans effacer les données du propriétaire. Ne jamais transporter les fichiers privés d'un autre compte.
- Migrer les versions existantes sur une copie : préserver identifiant/version/source, timing, ordre, voix, styles et pistes. Un seul format canonique versionné et migration idempotente ; ancienne version relisible, retour arrière possible. Les nouvelles commandes sont additives et refusées proprement sur ancien moteur. Le ZIP projet contient seulement les actifs redistribuables + manifestes de provenance/empreinte, aucun secret.
- Pour chaque demande : checkpoint « attendu, modifié, testé, limites, prochaine étape », pas de raisonnement interne à reproduire ni de texte technique redondant dans l'UI.

## 6. Chantiers ordonnés — tâches pour agents/Codex

| Lot | Priorité et livrable | Porte de validation |
|---|---|---|
| VID-PRO-01 — Inventaire/gel | P0. Relever main, #399/#391 et branches concurrentes ; source/timeline/format ; liste des 164 capacités avec statut exact, tests et dédoublonnage. | Registre signé par commit, aucun code existant perdu, pas de métrique inventée. |
| VID-PRO-02 — Temps canonique et migration | P0. Cadence rationnelle/PTS, alignement lecture/édition/export, compatibilité anciens projets. | Sources CFR/VFR, 24/25/30 et cadence mixte ; projet sauvegardé, redémarré, réouvert ; coupe au frame attendu, pas de drift. |
| VID-PRO-03 — Export fiable | P0. Intégrer correctif #399, file/décodeur/probe, MP4 portable, 4:5, paramètres supportés, historique et annulation. | Tous les formats autorisés décodent ; composante manquante/échec/annulation jamais déclarés succès ; retour arrière. |
| VID-PRO-04 — Montage pro | P0/P1. Ripple, groupes, pistes, J/L, reverse/freeze, keyframes/retiming et gestes ; ne pas doubler commandes natives. | Comparer liste de frames et valeurs des pistes ; undo/redo et version précédente exacts. |
| VID-PRO-05 — Audio, voix, sous-titres | P0/P1. Pipeline réel, multipistes, niveaux, voix originales, édition sous-titres et correction ciblée. | Speech + son synthétiques/autorisés ; A/V dans une frame, mesure niveaux/coupure/ducking, pas de voix manquante. |
| VID-PRO-06 — Proxy/perf | P0/P1. Média, proxy, cache, reprise, limites ; navigation téléphone/desktop. | Bench mesuré sur appareil et serveur ; source vs proxy exacts, percentile latence/CPU/RAM/disque mesurés, pas de seuil de performance promis avant mesure. |
| VID-PRO-07 — Compositing et grade | P1. Matte/masques/tracking/stabilisation, animation et qualité d'image ; publier uniquement capacités supportées. | Plan synthétique connu, échantillonnage preview/export et contrôle couleur/mouvement ; échec et matériel insuffisant explicites. |
| VID-PRO-08 — 3D native | P1. Scène/actifs/adapter rendu local C++, caméra, I/O versionnées, réutilisation dans timeline. | Plan 5–10 s, vrai build et rendu, angle changé seul, comparaison sources/autres pistes ; rapport frames/ressources. |
| VID-PRO-09 — Référence vers 3D originale | P1. Analyse structurée des rushs, proposition éditable, incertitudes et actifs autorisés. | Refaire un plan original, pas d'actif/musique copié ; modifications isolées, rendu et réouverture. |
| VID-PRO-10 — Chat et artefacts | P0/P1. Raccord versionné Design/Canvix, permissions, opérations exactes et restauration/partage. | Création→retouche→aperçu→export→réouverture→partage/révocation ; deux comptes et reprise serveur, aucun doublon/écrasement. |
| VID-PRO-11 — Recette finale | P0. Parcours A/B/C, tests réels UI S01–S33, mobile et desktop, préproduction, sauvegarde/rollback. | Matrice complète, preuves attachées et reproduction documentée. Pas de fusion/deploiement si échec critique ou protection affaiblie. |

## 7. Recette et décision de livraison

- **Code** : tests unitaires/anti-régression sur même SHA, notamment précision timebase, refus d'opérations invalides et undo ; tests d'intégration SQLite/serveur après redémarrage, navigateur et export réel ; tests d'isolement et rollback. Les simulations permettent de prouver un contrat, jamais une API/modèle ou un appareil réel.
- **Cas client** : données fictives et originaux autorisés, même brief sur les trois parcours. A : Reel 20 s, vlog 60 s ; B : plan produit 5–10 s ; C : référence originale → scène reproductible/modifiable. Exemples anonymes, aucun contenu/série privée utilisé comme corpus par défaut.
- **Plateformes** : web Chrome/Chromium et WebKit, iPhone Chrome/Safari selon disponibilité, Android/Samsung réel, Windows/Acer, macOS, Linux. Test natif lorsqu'une app existe, navigateur distinct, clavier/souris/tactile, tailles/orientation, accès micro/fichiers. Un émulateur ne certifie pas un appareil physique.
- **Qualité** : aucun faux état « terminé », image/son lisibles et synchronisés, opérations à la frame, performances documentées. Redémarrage en cours d'export, source manquante, disque plein, réseau interrompu, clé/permission absente, modèle indisponible, accès invité retiré : arrêt/reprise sûre avec message clair, jamais de fichier annoncé à tort.
- **Livraison** : un seul candidat intégré et qualifié en préproduction ; sauvegarde restaurée et retour arrière prouvés ; contrôles sécurité et CI verts ; rapport par lot **CODÉ / TESTÉ LOCAL / TESTÉ RÉEL / BLOQUÉ** avec SHA, date, commande, résultat, artefact et limite. Une capacité P1 non démontrée reste non vendue et le statut V1 Pro complet reste non atteint ; aucun pourcentage artificiel. Production uniquement après feu vert du propriétaire et portes validées. Aucun paiement, migration serveur/domaine, diffusion publique des médias ou changement de direction artistique implicite.

**Règle de fin : ce document est un contrat de réalisation. Le dépôt ne contient pas encore la preuve d'une V1 Pro achevée.**
