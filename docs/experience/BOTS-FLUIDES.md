# Handoff — bots fluides

Date : **30 novembre 2026, Europe/Paris**. Statut : direction demandée par l’utilisateur, réalisation proposée à évaluer. Aucune approbation artistique ni marque commerciale n’est déduite de ce document.

## Correction qui gouverne ce lot

L’utilisateur a précisé le principe recherché : **des formes qui bougent, ondulent et s’expriment avec les yeux**. Le personnage reste une silhouette abstraite. Sa présence vient de la tension du contour, de son inertie et de son regard.

La V1 céramique a été rejetée. La V2 géométrique a été jugée trop basique et insuffisamment expressive. La planche V3 de créatures avec corps et membres s’écartait du contexte. Ces explorations restent historiques ; elles ne doivent pas guider l’anatomie de ce lot.

La suite active se trouve dans [design/bots-fluid](../../design/bots-fluid/README.md). Les audits de capacités, d’architecture et de parcours antérieurs conservent leur valeur documentaire séparée de ces choix graphiques.

## Invariants visuels

- Une forme colorée continue et deux yeux, sans bouche, membres, oreilles, armure ou accessoires.
- Quatre contours reconnaissables, avec des noms de travail : `onda`, `pico`, `milo`, `nima`.
- Déformation locale du contour, accordée à l’expression des yeux.
- Identité stable pendant la déformation ; aucune forme ne doit se disloquer ou devenir méconnaissable.
- Lisibilité du regard à petite taille ; la liste de démonstration utilise des avatars de 32 px.
- Fond, contrôles et mise en page au service de l’observation du mouvement.

L’émotion doit être perceptible dans une courte interaction. Une animation décorative permanente, une silhouette simplement tournée ou un déplacement du bloc entier ne démontrent pas à eux seuls la souplesse demandée.

## Comportements à réaliser et à vérifier

| Situation | Comportement attendu | Signal qui doit rester lisible |
| --- | --- | --- |
| Repos | Ondulation faible, clignement occasionnel. | Identité et attention calme. |
| Curiosité | Regard dirigé et légère réponse locale au pointeur. | La forme s’intéresse à la zone visée. |
| Concentration | Contour plus stable et expression resserrée. | L’intensité diminue sans perdre la présence. |
| Joie | Une réaction élastique contrôlée, suivie d’un retour au calme. | La réaction se lit par le contour et les yeux. |
| Pression / relâchement | Compression puis restitution amortie. | La forme paraît souple, avec une inertie cohérente. |
| Mouvement réduit | Pose expressive et contrôles utilisables avec animation limitée ou arrêtée. | L’état reste écrit et perceptible. |

L’utilisateur doit pouvoir relancer une réaction sans attendre un cycle automatique. Au clavier, l’aperçu interactif répond à Espace et Entrée. Au toucher, une interaction sur la forme ne doit pas rendre la page impossible à faire défiler.

## Architecture de la proposition

`fluid.js` partage le catalogue, le rendu statique et le moteur SVG. `FluidAvatar` conserve une instance entre les changements d’options ; `set()` met à jour son état, `pulse()` relance une réaction, `toSVG()` exporte une pose fixe et `destroy()` termine son activité. L’export pur `renderMotionFrame()` permet d’échantillonner la même géométrie pour un aperçu animé, sans être nécessaire à l’interface. La structure de l’atelier et ses réglages restent dans `index.html`, `styles.css` et `app.js`.

Le mouvement associe une déformation du contour, une réponse élastique à la pression et un regard orienté. La forme et les yeux doivent rester bornés dans leur espace. Le moteur doit gérer la pause, la préférence de mouvement réduit et la fin de vie de ses instances.

Les quatre identifiants d’état de cette démo sont `idle`, `curious`, `focused` et `joyful`. Ce sont des états visuels locaux. Ils ne prouvent aucune recherche, exécution d’outil, réflexion d’un modèle ou réussite de mission.

## Frontière avec le produit

Le lot démontre une direction de personnages et leur comportement graphique. Il ne connecte ni fournisseur IA, ni données OpenAI, ni mémoire, ni outils, ni autorisations, ni budget. L’intégration future devra associer les états visuels à des événements réels et garder un libellé textuel de l’activité.

L’export SVG représente une pose fixe. Le comportement animé nécessite le moteur et sa gestion de cycle de vie. Le dossier `generated/` et son répertoire `exports/` constituent la sortie de publication ; le paquet ZIP doit être vérifié après génération.

## Recette navigateur du 30 novembre 2026

Les contrôles suivants portent sur l’aperçu du HTML autonome, avec des actions et lectures du navigateur :

| Contrôle | Résultat observé |
| --- | --- |
| Contour | L’attribut SVG `d` évolue entre deux lectures sans changement d’état. La déformation est donc portée par le chemin, au-delà d’une transformation du bloc. |
| Regard | Après ciblage à droite, le début du chemin de l’œil passe de `M105.895 121.724` à `M118.334 119.69`. |
| Pression et relâchement | Un appui de 650 ms, puis son relâchement, produit une réaction de la forme. |
| Clavier | Espace déclenche la réaction. Une flèche dans le choix de forme fait passer d’Onda à Pico. |
| Structure | Les quatre formes inspectées contiennent exactement trois chemins : contour, œil gauche, œil droit. |
| Conservation de l’état | L’état Joyeux reste sélectionné lors des changements de forme. |
| Intensité | Le curseur atteint 0 et 100 %. |
| Pause | Deux lectures du contour donnent exactement le même `d` ; la relance est désactivée et l’aperçu interactif expose `aria-disabled`. |
| Formats | Cadres de 390 × 844, 768 × 1024 et 1440 × 900 px inspectés sans débordement horizontal ; largeurs utiles de 375, 753 et 1425 px. |
| Thèmes | Thème sombre inspecté sur bureau ; thème clair confirmé sur bureau et mobile. |
| Export SVG | Fichier réellement téléchargé, ouvert et contrôlé : 512 × 512 px, trois chemins, aucun script. |
| Archive | Premier ZIP réellement téléchargé : 15 entrées, contrôle CRC réussi. L’ajout ultérieur du script d’échantillonnage porte le paquet final à 16 entrées ; un contrôle local de son intégrité CRC et de la présence de `source/render-sample.mjs` réussit également. |
| Journal | Pas d’erreur de l’application dans le journal consulté ; les erreurs provenant d’une extension sont séparées de cette observation. |

### Corrections pendant la recette

1. Un espace est conservé autour du saut de ligne du titre pour éviter de joindre les mots dans les formats où ce saut disparaît.
2. L’impulsion automatique n’est plus déclenchée pour tous les états : elle accompagne l’entrée dans Joyeux. La commande de relance reste explicite.
3. La pause expose aussi `aria-disabled` sur l’aperçu interactif ; l’export statique retire cet attribut d’interaction.
4. La hauteur de composition sur bureau a été resserrée pour donner une place utile à la scène ; le titre a été revérifié après correction de son espacement.

### Échantillon GIF

`design/bots-fluid/render-sample.mjs` utilise `renderMotionFrame()`, `sharp` et Python/Pillow pour produire `generated/formes-en-mouvement.gif`, ainsi qu’une image fixe `formes-apercu.png`. Les dépendances de conversion sont facultatives pour le produit : le navigateur et le build HTML/ZIP n’en dépendent pas.

Fichier contrôlé : **1000 × 340 px, 112 images, 5,6 secondes, 1 083 802 octets**. Le scénario fixe des orientations de regard, clignements et impulsions pour échantillonner la géométrie commune. Il ne s’agit pas d’une capture du navigateur et il ne qualifie pas à lui seul la réponse au pointeur ou la fluidité sur un appareil donné.

### Limites de cette recette

Les formats mobiles et tablette sont des cadres de navigateur ; aucun essai tactile sur appareil physique n’est revendiqué. La préférence de mouvement réduit n’a pas été activée dans le système pendant cette passe : son traitement a été relu dans le code uniquement. Ces contrôles ne constituent ni une certification d’accessibilité, ni une validation de tous les navigateurs, ni une recette des fournisseurs IA.

### Captures conservées

Les deux captures proviennent du navigateur et sont conservées à l’identique, sans retouche :

| Fichier | Vue |
| --- | --- |
| [atelier-desktop-dark.jpg](../../design/bots-fluid/captures/atelier-desktop-dark.jpg) | Bureau, thème sombre, 1440 × 900 px |
| [atelier-mobile-light.jpg](../../design/bots-fluid/captures/atelier-mobile-light.jpg) | Mobile, thème clair, 390 × 844 px |

Ces images documentent le rendu du prototype. Le contrôle du chemin SVG et les interactions consignées plus haut apportent la preuve complémentaire du mouvement.

### Adresse de l’aperçu

L’[aperçu privé du projet](https://sklubot-experience-2026-11-30.guccimex.chatgpt.site) conserve son adresse existante. Le résultat de publication de la nouvelle édition doit être suivi séparément ; ce document ne revendique pas encore de nouveau déploiement réussi.

## Références publiques

- [xAI — Designing Grok Bot](https://x.ai/news/designing-grok-bot).
- [xAI — Création et gestion des Bots](https://docs.x.ai/grok-bot/bots).

La correction formulée par l’utilisateur gouverne ce lot. Les références documentent le produit public ; aucune architecture interne ou technologie propriétaire de xAI n’est revendiquée.
