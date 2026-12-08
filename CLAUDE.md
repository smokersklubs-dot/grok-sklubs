# SKLUBOT — consignes de travail pour Claude Code

## Priorité artistique — fidélité aux images approuvées

L'utilisateur demande désormais un rendu très proche des images du catalogue. La réussite des tests d'interaction ne constitue pas cette réception artistique. Lire `docs/PLUSH-FIDELITY-PRODUCTION.md` avant de poursuivre. La branche `feat/plush-fidelity-master` est empilée sur le pilote #90 ; elle corrige les proportions, le peignage et les lumières et fournit une étude Blender avec de vraies courbes de fourrure. Sa source complète se reconstruit avec `python3 tools/character-lab/blender/assemble_boule_master.py` (empreintes vérifiées, référence packée).

La référence principale retrouvée est `web/public/companions/plush/boule-original-reference.png` (planche originale 1536 × 1024, Boule violet en haut à gauche). Ses octets sont conservés. Les petits atlas ne possèdent pas exactement les mêmes proportions : ne pas leur attribuer une identité de pixels avec cette première planche. L'aperçu autonome offre une comparaison frontale immobile, en violet, et distingue explicitement le prototype 3D de l'image originale. Ne pas annoncer de correspondance « pixel perfect » sans preuve artistique adaptée.

Le maître Cycles et son groom sont distincts du renderer WebGL procédural. Le GLB de corps/visage n'inclut pas les courbes de poils : fabriquer puis recevoir la représentation de fourrure pour le navigateur avant d'annoncer la parité. Les 17 autres modèles et les accessoires attendent la réception du maître. Une éventuelle animation 2.5D doit être nommée comme telle ; une carte de l'image ne fournit pas un profil ou un dos 3D.

## Prochaine réception — Boule 01 en 3D

Le pilote `feat/plush-pilot-animation` poursuit la collection #89. Lire `docs/PLUSH-BOULE-3D-PILOT.md`. Il propose un vrai volume procédural de Boule, sa fourrure, des yeux/paupières distincts, douze teintes, la réaction tactile et une bouche pilotée par amplitude. La page DEV est `?dev=plush-pilot&lang=fr` ; le chat possède une activation explicite pour Boule 01. Le portrait reste le repli. Recevoir le rendu du pilote avant de fabriquer les dix-sept autres modèles. Les accessoires sont réservés à la fin : cinq points d'attache sont préparés, aucun accessoire affiché. Ne pas annoncer de GLB final, de lipsync phonétique, de performance mobile physique ou d'appel authentifié sans preuve correspondante. Conserver l'absence de fusion et de déploiement automatiques.

La première révision `4e7d3af` a réussi les 14 scénarios Chromium du workflow Live Companion V5 `47964414943` ; les captures face, trois quarts, comparaison et mobile ont été inspectées. L'HTML autonome se construit avec `node tools/character-lab/scripts/build-plush-preview.mjs /tmp/SKLUBOT_Boule_01.html`. Il embarque le renderer exact et Three.js, sans réseau ; le workflow archive ce fichier avec ses preuves de qualification distinctes. Vérifier la révision du run avant d'attribuer un résultat à un fichier livré.

## Priorité actuelle - collection peluche, 18 formes et 12 couleurs

La direction artistique choisie après NOVA est désormais la collection fourrure numérotée de 01 à 18, déclinée en 12 couleurs (216 variantes). Lire `docs/PLUSH-COMPANION-COLLECTION.md`. La branche `feat/plush-collection-216` est empilée sur `feat/living-character-3d-lab` (PR #84) ; elle ne remplace pas `main`. Intégrer les corrections propres à `main` avant une éventuelle fusion de l'ensemble.

Cette livraison est un sélecteur d'illustrations avec mouvements de présentation et états issus du chat. Elle fournit les neuf planches PNG originales, un registre des 216 choix, une sauvegarde locale par compte/bot, un retour au profil 3D existant et une page DEV `?dev=plush&lang=fr`. Aucun nouveau modèle 3D fourrure, rig de visage ou lipsync n'est revendiqué. Les formes creuses demandent une véritable modélisation ; ne pas les remplacer par une sphère déformée en prétendant conserver le design.

Conserver l'application explicite du choix, les avatars actuels, l'isolation du compte/bot et de l'audio, le mouvement réduit, les sept langues et le signalement des erreurs de stockage. La démo et les événements de galerie ne prouvent pas une mission de modèle réel. Le relevé de qualification sera dans le document de collection ; vérifier la révision du workflow Live Companion avant de conclure. Pas de fusion ou déploiement automatique.

## Historique — NOVA MASTER, passe artistique V6.1

Lire d’abord docs/COMPANION-ART-DIRECTION.md et tools/character-lab/VALIDATION.md : ils décrivent la qualification actuelle. Les sections V3–V6 ci-dessous sont un historique ; leurs annonces « non exécuté » ne remplacent pas les preuves plus récentes.

NOVA possède désormais une sculpture à cinq lobes sphériques asymétriques, un ivoire satiné, des yeux noirs encastrés et un studio lumineux partagé avec ChatView. Le laboratoire fournit les vues Face/Trois quarts/Profil/Dos et deux fonds, une rotation interrompue en mouvement réduit et un recadrage adaptatif. La préférence de mouvement réduit du profil est conservée lorsque celle du système change.

Les tests locaux de cette passe ont exécuté 23 tests Node du laboratoire, 5 scénarios navigateur du laboratoire et 5 du chat, plus typecheck/build/bundle/i18n et tests live/tactiles. Les scénarios restent des données de galerie. Captures reproductibles par tools/character-lab/scripts/capture-master.mjs. Vérifier les workflows de la révision courante dans la PR.

Blender 4.3.2 a réellement exporté puis réimporté le MASTER : source et GLB, 3 maillages, 4 morphs du corps, parité numérique des surfaces et ancrages de repos. Le rig animé des yeux et la parité complète de matériaux restent incomplets. Le navigateur utilise toujours sa sculpture procédurale. blender/build_master.py s’appuie désormais sur le profil NOVA partagé, avec blender/verify_export.py pour la vérification.

La priorité produit est la réception visuelle de ce MASTER et l’essai sur appareil physique/appel authentifié avant de finaliser les onze autres profils. Conserver la PR #84 en brouillon, l’activation volontaire et les avatars existants. Aucune fusion, publication ou modification des autorisations sans instruction correspondante.


## Mission active : Living Character Engine 3D
Lire README.md, docs/CHARACTER-3D-ROADMAP.md et tools/character-lab/README.md. Reprendre le prototype isolé sur feat/living-character-3d-lab, sans réécrire l'application.
Le dépôt utilise Node >=22.13, npm workspaces server/web, React 19 et Zustand. Android natif est dans mobile/. Le produit existant et ses avatars restent la référence de compatibilité. Ne pas casser les connexions IA, données, permissions, voix ou déploiement.

## Ordre obligatoire
1. Vérifier git status, branche, versions et accès. Ne pas supprimer de modifications de l'utilisateur.
2. Installer le laboratoire dans son propre dossier : npm --prefix tools/character-lab install --workspaces=false. Vérifier/committer le lockfile. Lancer npm --prefix tools/character-lab test puis run build et run dev. Corriger tous les défauts constatés.
3. Vérifier WebGL et interactions dans un vrai navigateur, y compris mobile, audio et arrêt du micro. Documenter les performances et limites ; fournir captures/vidéos réelles.
4. Si Blender est disponible, lancer blender -b --python tools/character-lab/blender/build_master.py ; inspecter .blend et .glb, morph targets et rig. Si absent, expliquer et demander l'autorisation avant toute installation système.
5. Intégrer le MASTER derrière un feature flag et un fallback, via BotAvatar/Character et l'état/son réels ; ne pas remplacer tous les avatars d'un coup. Auditer la revue actuelle et les tests existants.
6. Seulement après validation du MASTER, développer Character Factory et le studio V3, puis les versions V4–V10 selon la feuille de route.

## Garde-fous
Ne pas utiliser les simulations d'état du laboratoire comme preuve de travail du modèle. Pas de secrets, appels API payants, installation système avec privilèges, publication ou fusion non autorisés. Ne pas masquer les erreurs. Tester sur une branche dédiée, préserver i18n et accessibilité ; ne pas qualifier une version à 100 % sans preuve.
Avant livraison : npm run typecheck, npm test, npm run build pour le produit (si l'environnement le permet), tests Android adaptés aux changements, tests du laboratoire, matrice de régression et documentation des résultats effectifs. Signaler les bloqueurs et ce qui n'a pas été testé.

## Qualification de la suite Studio
Les fondations V3 (profil JSON validé, historique, sauvegarde locale) sont présentes dans tools/character-lab. L'adaptateur live-adapter.mjs couvre les neuf états actuels du bot et filtre les niveaux audio par identifiant ; il n'est pas encore raccordé à l'application principale. Les tests de logique ont été exercés dans un runtime JavaScript isolé (9/9) ; ce n'est pas une exécution native Node ni une preuve de rendu.
Sur le poste de développement :
```bash
npm --prefix tools/character-lab install --workspaces=false
npm --prefix tools/character-lab test
npm --prefix tools/character-lab run build
cd tools/character-lab
npx playwright install chromium
npm run test:e2e
```
Le workflow Character Lab 3D effectue la qualification navigateur sur la PR #84. Vérifier son résultat, inspecter les captures et traces, et conserver les résultats. Si Blender manque ou si WebGL échoue, traiter le blocage avant toute intégration. Le studio de profils reste local ; ne pas présenter cette version comme une V3 complète ni un produit déployé.

## V3.1 — qualification mobile et rendu
La qualification GitHub 47911442552 a réussi installation, 9 tests Node, compilation et scénario desktop. Le scénario mobile a atteint la capture après les actions (caméra, personnalité et sommeil) mais a dépassé le délai total. Trace et captures dans l'artefact character-lab-browser-evidence de ce run. Les images prouvent l'affichage, pas la qualité commerciale ni la fluidité sur téléphone réel.
Les corrections V3.1 utilisent un rendu à la demande en mouvement réduit, une suspension hors écran, une géométrie plus légère sur mobile, un studio sans horizon contrasté et une ombre de contact diffuse. Les captures Playwright ciblent le viewport, vérifient les contrôles et disposent d'un délai adapté à SwiftShader. Le gel mobile est une approximation sans transmission physique. Vérifier la qualification du commit fc4f2f013e9b099578b10ade37745ffb2fad0c5f (run 47913860628). Ne pas confondre l'émulation Chromium avec un appareil Android/iOS réel.
Le lockfile généré par npm est dans l'artefact du run 47911442552 : le récupérer, comparer au package.json et le committer dans tools/character-lab/package-lock.json avant npm ci. Ensuite : validation Blender/GLB et qualité artistique, puis intégration progressive derrière une option désactivée par défaut. Ne pas modifier main ni déployer avant validation.

## V4 — Character Factory, état de reprise
V3.1 a réussi la qualification GitHub 47913860628 (10 tests unitaires Node, build et deux scénarios Chromium). Le lockfile correspondant est désormais committé : employer npm --prefix tools/character-lab ci --workspaces=false. Les fondations Factory V4 sont codées dans shape-engine.mjs, material-engine.mjs, eye-engine.mjs et accessory-engine.mjs, avec migration JSON V1 vers V2, intégration dans le laboratoire et tests. Seize scénarios de logique V4 reproduits avec succès dans un runtime JavaScript isolé ; la nouvelle qualification GitHub est à confirmer. Les presets sont des prototypes et non douze personnages finalisés.
Priorité : valider l'affichage et les interactions V4, affiner les ancrages/accessoires et l'identité artistique, puis exécuter blender/build_profile.py selon le README. Les accessoires ne sont pas exportés par ce script, et les matériaux/yeux exportés ne reproduisent pas encore les shaders et l'animation complète du navigateur. Tester avant d'intégrer dans SKLUBOT. Ensuite, V5 : adaptateur des événements et du niveau audio réel du bot, composant 3D optionnel chargé à la demande, fallback 2D et aucune régression des avatars existants. Aucune fusion automatique ni déploiement.

### Preuve de qualification V4
Le run GitHub Actions 47914889194 (commit f28c037e65a850f47c3a30d24b5a10fcbd3e6cdd) a réussi npm ci, 16/16 tests Node, compilation Vite et 3/3 tests Chromium, y compris scène Factory et migration V1. Captures dans l'artefact character-lab-browser-evidence 16100808934. La capture fantôme avec halo confirme le rendu, mais l'apparence reste un prototype à affiner. Les commits ultérieurs (optimisation et export Blender) doivent être vérifiés séparément. V5 n'est pas encore intégré : aucune modification des composants de production. Priorité : valider Blender, les ancrages, les matières et le rendu sur appareils réels, puis raccorder le moteur aux vrais événements et à l'audio du bot.

## V5 — Live Intelligence Engine (intégration expérimentale dans le chat)
La qualification V4 finale a réussi le run 47915535784 (laboratoire). V5 ajoute le panneau optionnel LiveCompanionPanel dans ChatView, dans le menu du bot « Afficher le compagnon 3D ». Désactivé au départ, actif pour le bot choisi pendant la session du chat ; fermer pour libérer le rendu. Les avatars existants ne sont pas remplacés. Aucune migration DB ni permission supplémentaire.

### Architecture V5
- web/src/components/companion3d/live-state.mjs : adaptateur des états réels (useBotState, live.activity.kind, call), attente d'autorisation prioritaire, erreur d'appel et interruption bornée, recherche/lecture/navigation/commande seulement si l'activité existe réellement. La pose joyeuse d'une réponse n'est jamais une preuve de réussite d'une mission.
- web/src/components/companion3d/renderer.mjs : rendu WebGL chargé dynamiquement, réutilise LivingEngine, Shape Engine, Eye Engine et Accessory Engine de tools/character-lab/src. Un canvas pour le panneau, cible 30 FPS, pause hors écran/onglet caché, mouvement réduit, libération des ressources et repli 2D si WebGL échoue. Certains anciens designs sont approchés (pas de fidélité artistique complète), silicone par défaut ; le studio V4 et les profils restent séparés.
- web/src/lib/voiceLevel.ts : readVoiceSample sépare l'amplitude mesurée de la synthèse serveur et l'estimation de rythme de la synthèse navigateur. Le panneau ne lit le niveau que pour l'appel actif du même bot en train de parler. Ne pas ajouter de capture micro, de nouveau service audio ni d'API payante. Les événements réels de l'appel restent gérés par le code vocal actuel.
- Three.js 0.180.0 épinglé, entrée du lockfile vérifiée depuis le laboratoire. Dockerfile.production inclut les sources partagées. Traductions dans les sept langues web.

### Qualification V5 à reproduire
Depuis la racine :
```bash
npm ci
npm run typecheck -w web
npm run build -w web
npm run check:bundle -w web
npm run check:i18n
node --test web/scripts/companion-live.test.mjs
npm --prefix tools/character-lab ci --workspaces=false
cd tools/character-lab
npx playwright install chromium
npx playwright test -c playwright.live.config.mjs
```
Le workflow Live Companion V5 teste les interactions dans le véritable ChatView du dev gallery avec données et sources audio de test, pas avec un vrai modèle connecté. Première qualification : run 47917566727, installation/typecheck/build/check:bundle/tests unitaires réussis ; résultat navigateur et commits ultérieurs à vérifier dans Actions. Le workflow Character Lab 3D reste la qualification du studio.

### Essai utilisateur indispensable
Démarrer une instance locale de SKLUBOT, se connecter, choisir un bot agent et ouvrir le menu de la conversation. Activer le compagnon 3D. Envoyer un vrai message à un modèle déjà configuré ; contrôler réflexion/recherche/attente et réponse réelle. Lancer l'appel vocal existant, parler, écouter, interrompre et changer de bot ; vérifier l'absence de fuite audio entre bots. Fermer et rouvrir le panneau, tester navigateur sans WebGL et préférence mouvement réduit. Mesurer la fluidité sur PC et smartphone physique, comparer aux références artistiques. Ne pas déclarer la V5 validée en production avant ces preuves.

### Suite
V5.1 : importer un profil V4 par bot avec persistance contrôlée, améliorer le rendu plein écran, la fidélité des yeux et accessoires, et qualifier la synchronisation vocale réelle. Blender/GLB : exporter et vérifier les assets, toujours non validés en Blender. V6 : collection de compagnons après approbation artistique du MASTER. Ne pas fusionner main ni déployer avant validation. Pas de garantie de produit fini ni d'intégration Android native à ce stade.

## V5.1 — profil Factory dans la conversation et correction de qualification
La qualification V5 47917853291 a échoué avant Chromium parce que npm ne trouvait pas le workspace web depuis le laboratoire. La CI générale 47917853253 a réussi les jobs web-browser et mobile, mais le job server a échoué sur le test touch-targets (.companion-close). Ne pas assimiler ces échecs à une incompatibilité WebGL démontrée.
Corrections enregistrées : playwright.live.config.mjs résout Vite depuis web/package.json et l'exécute avec cwd=web, sans réutiliser les arguments npm du laboratoire ; base.css impose la cible tactile de 44 px au bouton de fermeture.
La V5.1 ajoute une vue agrandie (pas un plein écran), les contrôles d'import JSON Factory V1/V2, migration et validation avec le même schéma du laboratoire, stockage local par identifiant de compte ET de bot, restauration de l'apparence d'origine et traduction des contrôles dans les sept langues web. Une erreur d'import ne remplace pas un profil valide. La préférence système de mouvement réduit reste prioritaire. Les profils ne modifient pas la base de données du serveur, ne sont pas synchronisés entre appareils et ne constituent pas une frontière de sécurité contre une personne ayant accès au stockage du navigateur.
Le renderer applique les formes, proportions, matières, couleurs, yeux, personnalité, paramètres physiques et accessoires du profil importé. Le gel/verre est toujours approximé sans transmission physique dans la vue live. Les réglages de clignement et de suivi du regard du bot existant sont respectés.
Tests ajoutés : 3 cas unitaires de stockage/migration/erreur, scénario Chromium d'import réel dans ChatView, invalidation, agrandissement, fermeture/réouverture et réinitialisation. Vérifier le run V5.1 47922181477 (commit 0e17f9b54fd0b754f984b866c54dd9a76bcb1085). Il était en attente/en cours à la rédaction ; aucune validation finale n'est revendiquée. Le workflow inclut maintenant check:i18n et touch-targets. Les scénarios galerie reproduisent les événements et un signal de test, pas une mission réelle d'un LLM ni une vraie voix d'utilisateur.
Prochain jalon : CI verte, inspecter les captures du compagnon réel, essai avec un agent authentifié et appel vocal réel sur ordinateur, puis smartphone physique. Affiner le rendu artistique, accessoires et Blender avant la collection V6. La PR #84 reste en brouillon. Ne pas fusionner main ni déployer automatiquement.

## V6 — Signature Collection / direction artistique (7 décembre 2026)
V5.2 qualifiée dans les workflows ciblés 47923141857 (4 scénarios Chromium dont analyse Web Audio réelle sur signal synthétique) et 47923141676 (18 tests Node, 3 scénarios Chromium). V6 : 12 profils originaux validés, chacun avec une silhouette distincte ; NOVA master proposé. Les quatre nouveaux sculpts sont nova, flame, orbit et ripple ; anciennes formes conservées. Collection sélectionnable dans le laboratoire et dans le chat, profil JSON V2 sauvegardé localement par compte/bot, choix explicite, sans écrasement du bot existant. Les versions antérieures du studio peuvent refuser les quatre nouvelles formes.
Rendu commun : studio-look.mjs (lumières, microrelief procédural, ancrage des yeux par normale de surface), art-direction.mjs (cadrage portrait), collection.mjs (profils). Le script Blender statique accepte les quatre sculpts ; Blender/GLB non exécutés ni qualifiés. Les matériaux restent stylisés, pas de vraie fourrure, pas de transmission dans le chat, pas d'assets finaux livrés.
Preuve sur commit 174ccf6845733f7e4755627acb228547e0d652c8 : Character Lab run 47926724221 réussi (22/22 tests Node et 4/4 scénarios Chromium, dont les douze sculpts), Live Companion run 47926724102 réussi (typecheck/build/i18n/touch targets, 5/5 scénarios Chromium, dont NOVA appliqué et restauré). Artefacts 16106933759 et 16106399249. La qualification générale 47926724127 doit être vérifiée séparément. 36 000 points de surface calculés sans anomalie de valeurs en V8, ce n'est pas une validation esthétique ni un benchmark.
### Priorité V6.1 — MASTER Art Pass
Les captures montrent NOVA plus grand et original, mais le rendu est encore simple : affiner la sculpture et les reflets des yeux, atténuer la surexposition du blanc, développer un velours réellement texturé pour MOCHI, rendre la flamme FLUX plus lisible, contrôler les accessoires et cadrages sous plusieurs angles. Produire des comparatifs à lumière identique et en thèmes clair/sombre, les captures de 3/4 et profil, et une courte vidéo temps réel. Valider le MASTER visuellement avant de finaliser les onze autres. Exécuter le pipeline Blender et vérifier les fichiers sources, morph targets, axes, maillage et matériaux. Ne pas annoncer une qualité de studio sans preuve visuelle. Tester avec un agent authentifié et un appel vocal réel, puis appareil mobile physique. Conserver PR #84 en brouillon, aucun déploiement ni fusion automatique.
