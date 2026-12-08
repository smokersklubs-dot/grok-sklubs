# Boule 01 — pilote 3D de la collection peluche

## Objectif et périmètre

La collection illustrée de 18 formes et 12 couleurs est conservée. Ce jalon fabrique un premier personnage 3D procédural, **Boule 01**, pour recevoir son apparence et ses mouvements avant de produire les dix-sept autres formes. Les douze teintes proviennent du registre existant. Les bras, pieds, yeux brillants, paupières, bouche et mèches de fourrure sont des géométries distinctes ; il ne s'agit pas de faire tourner une illustration sur un plan.

Ce pilote reste une proposition artistique à comparer au catalogue. Ce n'est pas encore un modèle Blender/GLB final, une collection de 18 modèles, une synchronisation par phonèmes ou une qualification sur téléphone physique.

## Ouvrir et examiner le pilote

```bash
npm ci
npm run dev -w web -- --host 127.0.0.1 --port 5190
```

Ouvrir `http://127.0.0.1:5190/?dev=plush-pilot&lang=fr`. La page n'est incluse que dans le mode développement. Un lien la relie à la galerie des 216 illustrations (`?dev=plush&lang=fr`). Les sept langues sont disponibles via `lang`.

- Sélectionner une des douze couleurs et observer les vues face, trois quarts, profil et dos.
- Comparer avec le portrait original, affiché par une fenêtre dans l'atlas PNG inchangé.
- Déplacer le pointeur ou le doigt, toucher le corps, puis utiliser le même bouton avec Entrée ou Espace.
- Examiner les états de repos, écoute, réflexion, parole, joie et sommeil. Ce sont des commandes de démonstration ; aucune mission IA n'est exécutée par cette page.
- Pour la parole, régler l'amplitude manuellement ou choisir un fichier audio local. Le lecteur utilise un analyseur Web Audio. Il n'ouvre aucun microphone, ne téléverse pas le fichier et ne sollicite pas d'API vocale. La bouche suit le volume mesuré, sans reconnaissance des phonèmes.
- Mettre en pause, activer les mouvements réduits du système, cacher l'onglet et déplacer la scène hors écran. Les mouvements doivent s'interrompre.

« Garder cette couleur » mémorise uniquement la couleur de cet aperçu, sous une clé distincte des préférences du chat. Cette action ne remplace aucun profil de bot et ne synchronise rien avec un serveur.

### Aperçu autonome

Après l'installation des dépendances du dépôt, produire un fichier HTML unique :

```bash
node tools/character-lab/scripts/build-plush-preview.mjs /tmp/SKLUBOT_Boule_01_Interactive.html
```

Ce fichier embarque le renderer de l'application et Three.js, avec sa licence. Il s'ouvre directement dans un navigateur compatible WebGL, sans serveur ni ressource réseau. Il propose les douze couleurs, quatre vues, six états, la réaction au pointeur/toucher/clavier, la pause et le mouvement réduit. Son curseur de bouche est une simulation explicitement signalée. Le lecteur de fichier audio, la comparaison au catalogue et la sauvegarde de couleur restent dans la page de développement de l'application.

Le générateur refuse les balises d'assets externes ; une politique de sécurité interdit les connexions réseau. Le scénario autonome de `plush-preview.spec.mjs` ouvre réellement ce fichier par `file://`, contrôle les interactions et fournit les captures de bureau et mobile. Le workflow conserve le HTML testé dans l'artefact, pour pouvoir remettre exactement les octets examinés.

## Intégration dans le chat

Dans la conversation, afficher le compagnon, ouvrir la collection, choisir **01 — Boule**, puis appliquer le choix. Le portrait reste affiché. Le bouton **Essayer Boule en 3D** active le pilote pour le panneau courant ; un second clic revient à l'illustration. Une fermeture ou un changement de compte/bot réinitialise cette activation. Les autres formes restent illustrées.

Le composant réutilise `PlushLivePortrait` et le niveau vocal existant : l'amplitude n'est lue que pour l'appel actif du même bot, pendant la parole, sans attente d'autorisation. Le mode de mesure existant reste indiqué. Aucun autre bot, microphone ou service n'est utilisé par le renderer. Une perte de contexte WebGL libère le moteur, affiche le portrait et propose une nouvelle tentative explicite.

## Répartition du code

| Fichier | Responsabilité |
| --- | --- |
| `web/src/components/plush3d/boule-renderer.mjs` | Caméra, lumières, boucle bornée à 30 images/s, entrées et cycle de vie |
| `web/src/components/plush3d/boule-model.mjs` | Corps, membres, visage, expressions et points d'attache |
| `web/src/components/plush3d/boule-fur.mjs` | Mèches courtes, couleurs et mouvement des pointes |
| `web/src/components/plush3d/BoulePilot.tsx` | Chargement différé et retour au portrait en cas d'erreur |
| `web/src/dev/PlushPilotReview.tsx` | Comparaison, palettes, angles et commandes de démonstration |
| `web/src/dev/PilotAudioTest.tsx` | Lecture et analyse locales d'un fichier audio choisi |

Le détail compact utilise environ 13 524 mèches et 95 784 triangles ; le détail supérieur 32 200 mèches et 227 016 triangles. Ces comptes caractérisent la géométrie et ne démontrent pas un débit d'images sur appareil. La densité est choisie à la création du renderer suivant la largeur et le type de pointeur. Les animations n'effectuent pas de reconstruction CPU de la fourrure.

## Accessoires à la fin

L'ordre retenu est : recevoir le corps et le visage, recevoir les mouvements, régler la performance, puis ajouter les accessoires. Cinq points d'attache nommés suivent le corps : `head`, `face`, `left`, `right`, `back`. Aucun accessoire n'est affiché à ce stade.

Le contrat local versionné `accessory-contract.mjs` accepte uniquement les déclarations de Boule 01 et des transformations finies bornées. Il refuse les champs inconnus, les identifiants invalides et les doublons. `preserveFace: true` décrit une exigence de fabrication ; cette validation ne détecte pas les collisions ou l'occultation du visage.

Commencer par un petit élément de tête, puis un casque ou des éléments latéraux. Ajuster les lunettes après les autres accessoires : elles doivent conserver la lisibilité des yeux et des clignements. Chaque nouvelle silhouette demandera son propre ajustement ; les cinq noms communs ne garantissent pas la compatibilité géométrique des dix-huit formes.

## Vérification

```bash
npm run typecheck
npm run build
npm run check:size
npm run check:i18n
npm run test -w web
npm --prefix tools/character-lab ci --workspaces=false
npm --prefix tools/character-lab test
npm --prefix tools/character-lab run build
cd tools/character-lab
npx playwright test -c playwright.live.config.mjs
```

La suite `plush-pilot.spec.mjs` complète la régression du compagnon. Les identités et événements de chat restent des données de galerie ; le signal de mesure est une fixture audio. Les captures et vidéos doivent être inspectées, puis le pilote essayé sur appareil réel et appel authentifié avant toute qualification de production.

### Contrôles locaux du 8 décembre 2026

Types et compilation web/serveur réussis ; contrôle du bundle réussi. Les tests web comptent 217 réussites et 60 scénarios navigateur ignorés par leur lanceur général. Les 19 contrôles de langues, 2 contrôles de taille et 23 tests du laboratoire réussissent, ainsi que sa compilation. Les quatre tests du contrat accessoires sont inclus dans la suite web.

Le navigateur local ne démarre pas, car l'environnement interdit le socket requis. Le lanceur de tests serveur rencontre également `listen EPERM` avant l'exécution des tests. Aucune réussite navigateur ou serveur complète n'est déduite des contrôles locaux.

### Première qualification navigateur

La révision `4e7d3af21cb74c65191b36172d5d0dbb8ba3bfd2` a réussi le workflow [Live Companion V5 — 47964414943](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47964414943) : **14 scénarios Chromium réussis**, dont quatre nouveaux pour le pilote. Ils couvrent les douze couleurs, quatre vues, comparaison au catalogue, application explicite du choix, clavier et regard, pause/mouvement réduit, écran tactile simulé de 390 px, perte et récupération WebGL, intégration volontaire dans le chat, amplitude audio mesurée sur fixture et libération des ressources. Le workflow Character Lab 3D de la même révision a également réussi ses cinq scénarios navigateur.

Les captures de face, trois quarts, comparaison au catalogue et mobile ont été inspectées. Elles confirment un personnage volumique avec visage lisible et interface sans débordement à 390 px. Le rendu reste une interprétation procédurale du catalogue : les matières et proportions peuvent être affinées lors de la réception artistique. Ces preuves ne qualifient ni un téléphone physique, ni un appel authentifié, ni une cadence d'images commerciale.

L'artefact `live-companion-evidence` de ce run porte l'identifiant `16124663118`. Son ZIP a été téléchargé et vérifié par SHA-256 : `f469f152c32566b367af2cb467c2828a54d1cf2a58f059878b95db7e6f0a11ca`. La qualification du fichier HTML autonome est un contrôle distinct, ajouté après cette première révision.

Branche de travail : `feat/plush-pilot-animation`, issue de `feat/plush-collection-216` (PR #89), elle-même empilée sur #84. Aucun déploiement ou fusion dans `main` n'est effectué par ce jalon.
