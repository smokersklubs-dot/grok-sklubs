# Bible des personnages Sklubot

> **Audit historique — ancienne identité Sklubot.** L’utilisateur a demandé ses propres personnages et un nouveau nom commercial. Ce document est conservé pour comprendre l’existant ; ses recommandations ne définissent plus la direction publique proposée. La nouvelle famille est décrite dans [PERSONNAGES-ORIGINAUX.md](PERSONNAGES-ORIGINAUX.md). L’inventaire associé reste historique et porte ce contexte dans sa colonne `contexte_audit`.

**Statut : audit de l’existant et direction proposée. Aucun visuel de ce dossier n’est un master approuvé.**

Relevé effectué le 29 novembre 2026 sur le dépôt, puis reporté sur la branche `design/experience-2026-11-30`, base `f5d099e646827b1c4db55907a88d000e23926372`. Cette bible accompagne [l’inventaire des assets](ASSETS-PERSONNAGES.csv). Elle ne modifie ni les personnages, ni leurs composants, ni leurs animations.

## 1. Direction recommandée

Sklubot possède déjà une signature reconnaissable : des formes compactes, des yeux expressifs, une couleur par agent et une matière chaleureuse. La prochaine étape consiste à rendre cette signature stable entre le produit, le mobile et les supports de communication.

La direction proposée conserve cette chaleur. Dans les écrans de travail, les personnages servent à reconnaître les agents et à accompagner leur activité. Les effets décoratifs restent discrets. Les portraits 3D trouvent leur place dans l’accueil, une présentation d’équipe, une fiche détaillée ou une communication de marque. La discussion, les listes et la supervision utilisent le rendu vectoriel adapté à leur taille.

Un personnage doit garder son identité lorsque son rôle, son modèle ou son état change. Les capacités et les autorisations viennent du produit. Le visage ne prouve ni la qualité d’une réponse, ni la réussite d’une action.

### Statut des informations

| Mention | Signification |
|---|---|
| **Observé** | Présent dans le code, les métadonnées ou les images examinées |
| **Interprétation visuelle** | Lecture de la forme, de la matière ou du caractère de l’image ; ne constitue pas une définition approuvée |
| **Proposé** | Décision de conception recommandée pour le prochain travail |
| **À valider** | Choix qui doit être fixé avant d’industrialiser les portraits et les exports |

La note historique `docs/DIRECTION-ARTISTIQUE.md` est datée du 14 novembre 2026 et porte elle-même la mention « Proposition […] à valider avant production ». Ses affirmations sur les tendances ne sont pas reprises ici comme des faits établis. L’existence d’un asset dans le dépôt ne vaut pas approbation artistique.

## 2. Périmètre et preuves

### Examen réalisé

- Lecture de la direction artistique, de `docs/DESIGN.md`, du contrat partagé, des composants web, des styles, des états et du composant mobile.
- Inspection visuelle des six JPEG de `docs/characters`, des deux affiches promotionnelles et d’aperçus des GIF de réflexion des trois familles.
- Mesure des dimensions, formats, poids, nombres d’images et durées des 32 fichiers inventoriés.
- Comparaison de la feuille de styles des personnages web et de sa copie promotionnelle : identiques sur la base examinée, hors commentaire de provenance.

La dynamique complète des GIF n’a pas été évaluée par lecture vidéo. Les états et les mouvements décrits ci-dessous viennent du code. Les critères proposés aux tailles 24, 40 et 80 px restent à vérifier dans une planche rendue et sur les appareils cibles.

### Sources internes principales

| Sujet | Sources |
|---|---|
| Intention initiale | `docs/DIRECTION-ARTISTIQUE.md`, `docs/DESIGN.md` |
| Types et valeurs par défaut | `server/src/shared.ts`, `server/src/store.ts` |
| Rendu web | `web/src/components/Character.tsx`, `web/src/styles/character.css` |
| Palette | `web/src/lib/colors.ts` |
| Configurateur | `web/src/components/CharacterEditor.tsx` |
| États et célébration | `web/src/lib/botState.ts`, `web/src/lib/cheer.ts` |
| Avatar lié au bot | `web/src/components/Avatar.tsx` |
| Avatar photo | `web/src/components/BotPhoto.tsx`, `web/src/components/BotCare.css` |
| Pointeur et mouvement réduit | `web/src/lib/pointer.ts`, `web/src/styles/base.css` |
| Premier bot | `server/src/routes.ts`, `server/src/publicsignup.ts` |
| Mobile | `mobile/src/components/Character.tsx` |
| Landing et exemples | `web/src/components/landing/kit.tsx` (`Companion`), `web/src/dev/commandFixtures.ts` |
| Promotion | `marketing/promo/README.md`, `marketing/promo/src/build/extract-characters.tsx`, `marketing/promo/src/characters.js` |

## 3. Typologies réellement disponibles

### 3.1 Trois familles

| Famille | Définition observée dans le produit | Signature | Usage proposé |
|---|---|---|---|
| `mascot` — Mascotte | Corps avec yeux, bouche et accessoire facultatifs | Objet vivant, yeux expressifs, couleur stable | Incarnation principale des membres de l’équipe |
| `dots` — Points | Visage de points dont la bouche change d’arrangement | Présence minimale, peu de détails | Préférence de sobriété, agent utilitaire, contexte dense |
| `muse` — Muse | Forme lumineuse avec halo et variations selon l’état | Présence abstraite et fluide | Voix, création et préférence d’incarnation abstraite |

**Proposé :** laisser le choix de famille indépendant du métier et du fournisseur. Un agent de recherche peut être une Mascotte, Points ou Muse. Changer de modèle ne change pas son apparence.

### 3.2 Vingt silhouettes pour Mascotte

| Groupe descriptif | Identifiants et noms |
|---|---|
| Formes organiques, 8 | `pebble` galet ; `egg` œuf ; `mochi` mochi ; `bean` haricot ; `cloud` nuage ; `cat` chat ; `bear` ourson ; `ghost` fantôme |
| Formes géométriques, 12 | `circle` cercle ; `squircle` carré arrondi ; `hexagon` hexagone ; `diamond` losange ; `shield` bouclier ; `drop` goutte ; `arch` arche ; `star` étoile ; `clover` trèfle ; `pill` capsule ; `triangle` triangle ; `octagon` octogone |

La note artistique historique décrit 12 formes. Le contrat partagé et les composants en possèdent 20. Ce groupe de formes est une bibliothèque de personnalisation ; il ne définit pas 20 personnages officiels.

### 3.3 Palette de onze couleurs

| Identifiant | Valeur observée | Emploi recommandé |
|---|---|---|
| `ink` | `var(--ink)` et `var(--ink-fg)` | Identité adaptée au thème ; contrôler sa stabilité entre supports |
| `clay` | `#A9634A` | Couleur d’identité |
| `ember` | `#DD5230` | Couleur d’identité |
| `amber` | `#C08310` | Couleur d’identité |
| `moss` | `#5A8739` | Couleur d’identité |
| `teal` | `#138A84` | Couleur d’identité |
| `sky` | `#2C86CF` | Couleur d’identité |
| `indigo` | `#525DD6` | Couleur d’identité et base suggérée pour Juno de référence |
| `plum` | `#8C4BA6` | Couleur d’identité |
| `rose` | `#CF4576` | Couleur d’identité |
| `slate` | `#607086` | Couleur d’identité et repli du code pour couleur inconnue |

Le web accepte aussi `customColor` au format `#RRGGBB`. Des règles de luminance adaptent les traits, les yeux ou le contour des couleurs extrêmes. Cela constitue une précaution de rendu, sans garantir à elle seule la lisibilité de toutes les combinaisons. La couleur du personnage ne doit pas être le seul indicateur de statut.

### 3.4 Visage, accessoires et mouvement

| Dimension | Options observées |
|---|---|
| Yeux, 7 | `googly`, `round`, `oval`, `wide`, `dot`, `sleepy`, `visor` |
| Accessoires, 6 + aucun | `antenna`, `sprout`, `bow`, `headset`, `cap`, `halo`, `none` |
| Visage | Bouche et joues activables séparément |
| Mouvement de repos, 5 | `breathe`, `float`, `sway`, `bounce`, `still` |
| Réglages | Intensité, suivi du pointeur, clignement |
| Célébration | Euphorie, cri, seuil de « pépite » |

Valeurs par défaut du contrat partagé : Mascotte, gros yeux, bouche visible, joues absentes, aucun accessoire, respiration, intensité `0.6`, suivi du pointeur et clignement actifs, euphorie et cri actifs, seuil de pépite `85`.

**Proposé :** présenter d’abord quelques combinaisons cohérentes, puis ouvrir la personnalisation avancée. Conserver toute la bibliothèque n’impose pas de montrer toutes ses options dès la création d’un agent.

## 4. Références visuelles et provenance

L’inventaire CSV contient **32 lignes : 6 JPEG de référence, 24 GIF et 2 affiches PNG**. Il conserve les chemins relatifs au dépôt, mesures, état représenté, provenance connue, limites, priorité et empreinte SHA-256. Tous les fichiers y portent le statut `reference_non_approuvee`.

Les JPEG sont des images aplaties. Aucun modèle 3D éditable, scène source, jeu de vues face/profil/dos, export transparent ou fiche d’identité approuvée n’a été trouvé dans l’ensemble examiné. Un rendu qui semble tridimensionnel n’établit pas l’existence d’un modèle 3D réutilisable.

### 4.1 Les six références JPEG

| Fichier | Dimensions | Observation | Usage proposé et limite |
|---|---:|---|---|
| `docs/characters/juno_3d.jpg` | 1024 × 1024 | Corps indigo arrondi et posé, grands yeux blancs, joues, antenne courbe à lumière jaune ; matière douce | Référence de matière et de personnalité. La note artistique nomme ce fichier comme premier essai généré via Codex ; les paramètres exacts de génération ne sont pas joints |
| `docs/characters/team_16x9.jpg` | 1600 × 900 | Groupe de 10 personnages ; couleurs chaudes, plusieurs silhouettes, Points et Muse dans la scène | Ouverture d’univers. Casting non nommé et différent de la promotion ; provenance de génération individuelle non documentée dans les sources examinées |
| `docs/characters/palette_16x9.jpg` | 1200 × 675 | 11 personnages de forme similaire, différenciés par la couleur | Référence de gamme. Les couleurs du code restent la source exacte des jetons ; paramètres de génération non documentés |
| `docs/characters/states_sheet.jpg` | 1264 × 474 | 3 rangées et 8 colonnes d’états, sans légendes intégrées | Comparaison des familles. Ajouter des légendes dans le dossier ; résolution limitée pour une grande impression ; script exact d’assemblage non identifié |
| `docs/characters/type_dots_1x1.jpg` | 1200 × 1200 | Carré blanc arrondi, yeux et bouche en billes turquoise brillantes | Référence de matière pour Points. La silhouette diffère du disque du produit ; génération individuelle non documentée |
| `docs/characters/type_muse_1x1.jpg` | 1200 × 1200 | Forme lumineuse violette et bleue, yeux fermés, fond sombre | Référence pour Muse en ambiance sombre. La matière est plus complexe que le SVG ; génération individuelle non documentée |

### 4.2 Les vingt-quatre GIF

Tous se trouvent dans `docs/characters/gifs/`. Chaque famille possède ces huit fichiers :

| Famille | Repos | Réflexion | Travail | Attente | Parole | Content | Euphorie | Sommeil |
|---|---|---|---|---|---|---|---|---|
| Mascotte | `mascot-idle.gif` | `mascot-thinking.gif` | `mascot-working.gif` | `mascot-waiting.gif` | `mascot-speaking.gif` | `mascot-happy.gif` | `mascot-euphoric.gif` | `mascot-sleeping.gif` |
| Points | `dots-idle.gif` | `dots-thinking.gif` | `dots-working.gif` | `dots-waiting.gif` | `dots-speaking.gif` | `dots-happy.gif` | `dots-euphoric.gif` | `dots-sleeping.gif` |
| Muse | `muse-idle.gif` | `muse-thinking.gif` | `muse-working.gif` | `muse-waiting.gif` | `muse-speaking.gif` | `muse-happy.gif` | `muse-euphoric.gif` | `muse-sleeping.gif` |

Métadonnées communes : 36 images, durée totale 2520 ms. Les états `sleeping` et `euphoric` sont en 200 × 200 px ; les autres fichiers sont en 199 × 200 px. L’ensemble représente 4 818 818 octets. Il n’existe pas d’export `listening` dans ce répertoire.

La note artistique indique que les GIF sont capturés depuis l’application. Les aperçus examinés correspondent à cette approche, mais le script et les paramètres de capture propres à chaque export n’ont pas été retrouvés dans les sources inspectées. Leur durée de 2,52 secondes ne correspond pas à toutes les périodes des animations CSS. **La continuité de boucle doit être contrôlée avant un nouvel usage de communication.**

Usage proposé : démonstrations de fonctionnement et dossier de conception. Le produit conserve son rendu SVG vivant. Les GIF ne servent pas de source de dessin, de portrait haute définition ou de preuve de fonctionnement en direct.

### 4.3 Les deux affiches de promotion

| Fichier | Dimensions | Provenance établie | Usage proposé |
|---|---:|---|---|
| `marketing/promo/poster.png` | 1920 × 1080 | Chaîne HTML/SVG/Chromium documentée dans `marketing/promo/README.md` ; personnages extraits du vrai composant web | Montrer le rendu actuel en communication horizontale |
| `marketing/promo/poster-9x16.png` | 1080 × 1920 | Même chaîne, composition verticale distincte | Montrer l’adaptation verticale et le groupe de six profils |

Le script `marketing/promo/src/build/extract-characters.tsx` rend `Character.tsx`, copie les styles et les jetons, puis produit `characters.js`. Le rendu du film et des images est documenté dans le README. Cette chaîne est à réutiliser après verrouillage des profils.

Les affiches ne constituent pas une nouvelle approbation de l’identité ni de leur promesse commerciale. Les noms et apparences du casting promotionnel sont des exemples documentés.

## 5. Identités et écarts à résoudre

### 5.1 Juno

| Support | Identité observée |
|---|---|
| Inscription | Nom par défaut Juno, rôle par défaut traduit depuis « Chief of staff », apparence `pebble` + `indigo` |
| Personnage par défaut | Gros yeux, bouche, pas de joues, pas d’accessoire |
| Portrait 3D | Interprétation visuelle : galet indigo, gros yeux, joues et antenne courbe à extrémité jaune lumineuse |
| Promotion | `circle` + `indigo`, yeux `round`, antenne et joues ; extrémité d’antenne rose |
| Fixture du centre de commande | `mochi` + `ember`, casque et joues ; données d’exemple |

La note historique décrit son essai Juno comme un rond indigo aux yeux ronds. L’image paraît plus proche d’un galet en volume avec de grands yeux. Cette lecture visuelle ne remplace pas une définition de géométrie.

**Proposé :** distinguer « Juno de référence », personnage de communication, et « premier agent personnel », que l’utilisateur peut renommer et personnaliser. Les captures officielles de Juno de référence doivent utiliser un même profil. Les démonstrations de personnalisation peuvent montrer d’autres variantes, explicitement légendées.

**Base suggérée à valider :** famille Mascotte, galet indigo `#525DD6`, gros yeux, petite bouche, joues discrètes, antenne unique. Il faut fixer la courbure de l’antenne, la couleur de son extrémité, les proportions et le traitement des yeux avant de produire un portrait définitif.

### 5.2 Points

**Observé :** le portrait 3D représente un carré blanc arrondi. Le produit et les GIF utilisent un disque pâle. L’écart contredit la règle historique de silhouette stable entre rendus.

**Proposé :** conserver le disque existant comme base de l’interface, puis produire un portrait conforme après validation. Si le carré est préféré, modifier ensuite tous les rendus de manière coordonnée. Ne pas mélanger les deux silhouettes sous une même fiche de référence.

### 5.3 Muse

**Observé :** le portrait sombre montre des couches fluides lumineuses et des yeux fermés ; le SVG montre une forme plus compacte avec des marques oculaires généralement verticales. La différence de pose peut représenter un état. La différence de matière et d’occupation du cadre doit être réglée dans une fiche de rendu.

**Proposé :** maintenir une forme abstraite douce, une lumière de teinte stable et deux marques oculaires. Définir l’état précis du portrait, l’enveloppe maximale du halo et les variantes claire/sombre. Réserver le halo riche aux grandes tailles ; employer une présence plus nette dans les listes.

### 5.4 Équipes d’exemple

L’équipe 3D réunit dix personnages sans noms. La promotion utilise six profils distincts :

| Nom | Rôle d’exemple | Forme | Couleur | Détails |
|---|---|---|---|---|---|
| Juno | Coordination, agent principal | Cercle | Indigo | Yeux ronds, antenne, joues |
| Max | SEO | Chat | Teal | Casque |
| Léa | Prospection | Galet | Ember | Yeux ovales, casquette |
| Noé | Service client | Nuage | Sky | Casque, joues |
| Iris | Réseaux sociaux | Ourson | Plum | Nœud, yeux grands ouverts |
| Oscar | Administratif | Carré arrondi | Amber | Visière, pousse |

La landing possède aussi les profils de repli Paloma, Capucine, Basile et Ernest. Ce sont des exemples supplémentaires, pas des identités à fusionner automatiquement avec les six profils promotionnels.

**Proposé :** choisir une équipe courte pour la communication et documenter les autres comme modèles métier. Une même identité ne change pas de silhouette et de couleur entre deux supports officiels. Les variations doivent être des variantes nommées et versionnées.

### 5.5 Marque et agent

Le mobile définit un logo « S » blanc dans un carré orange. Certaines surfaces web emploient une Mascotte carrée orange dans leur marque. Les deux usages existent, mais leurs fonctions doivent être précisées : signe de marque, personnage ambassadeur et agent d’un utilisateur sont trois éléments distincts.

Cette bible concerne Sklubot. Les identités Rhyno et ANGLE MORT ne font pas partie du système proposé.

## 6. États : contrat commun à l’interface

### 6.1 Neuf états web observés

| Identifiant | Cause dans `botState.ts` | Expression / mouvement du web | Limite actuelle |
|---|---|---|---|
| `idle` | État par défaut | Mouvement de repos choisi, visage détendu | Ne signifie pas nécessairement que tous les services sont disponibles |
| `thinking` | Exécution active, activité de réflexion ou activité absente | Regard vers le haut, inclinaison, points ou variation de lumière | L’absence d’activité renseignée est aussi interprétée comme réflexion |
| `working` | Exécution active avec une autre activité | Regard concentré, petits mouvements, vagues ou halo | Mouvement distinct du progrès réellement mesuré |
| `waiting` | `live.awaiting` présent | Bulle `?` aux tailles suffisantes, expression d’attente | Peut être supplanté par l’euphorie |
| `speaking` | Appel actif et sortie parlée | Bouche ou lumière pilotée par le niveau audio | Pas de statut photo équivalent |
| `listening` | Appel actif, micro non coupé, sans état prioritaire | Regard attentif, inclinaison, yeux plus ouverts | Absent des boutons d’essai de l’éditeur et des GIF |
| `happy` | Fin de tour avec nouveau message assistant | Bref saut ou expression satisfaite | 1500 ms en usage réel, 1700 ms dans l’aperçu de l’éditeur |
| `sleeping` | Bureau Linux correspondant fermé | Yeux fermés, respiration lente, z aux tailles suffisantes | Bureau fermé et agent inactif ne sont pas des notions équivalentes |
| `euphoric` | Événement de célébration | Arc-en-ciel, yeux étoilés, sauts, halo, son facultatif | 6000 ms par défaut ; priorité sur tous les autres états |

Il n’existe pas d’état de personnage `error`, `paused` ou `offline`. Les écrans de supervision possèdent un contrat opérationnel plus riche. L’expression du personnage ne doit pas devenir la source de vérité de la supervision.

### 6.2 Séparer trois informations

| Information | Exemples | Règle proposée |
|---|---|---|
| État opérationnel | Prêt, en cours, attend une décision, en pause, erreur, indisponible | Toujours lisible par texte et icône ; garder cause et action attendue |
| Interaction | Écoute, parle | Visible pendant l’appel, lié à l’état audio réel |
| Retour expressif | Content, célébration | Bref et secondaire ; ne masque pas une intervention requise |

**Priorité proposée :** une demande d’intervention, une erreur ou une indisponibilité garde sa visibilité. Une célébration peut accompagner un résultat sans remplacer le statut opérationnel. Une photo et les trois familles utilisent le même composant extérieur de statut.

La célébration est liée à un score de « pépite » fourni par le bot, avec un seuil réglable. Son expression ne doit pas être présentée comme un score de confiance ou une preuve de résultat vérifié.

### 6.3 Avatar photo

`BotPhoto.tsx` remplace le personnage par une image ronde, servie par Sklubot, en conservant taille, sélection et étoile du bot principal. Il ne conserve pas le rendu d’état ni le libellé accessible d’état du personnage normal.

**Proposé :** porter le statut à l’extérieur de l’image. Conserver le recadrage, le nom, le rôle et un libellé d’activité identiques quelle que soit l’apparence. Un portrait photo ne doit pas priver l’utilisateur d’une information disponible avec une Mascotte.

## 7. Taille, lisibilité et occupation de l’écran

### Seuils actuels

Le SVG web utilise une grille de 100 × 100, avec débordement visible pour les accessoires et symboles. La taille par défaut est 36 px. Le mode « petit » s’applique sous 32 px. Les bulles et symboles de statut apparaissent à partir de 44 px.

Exemples de tailles utilisées : 14–24 px dans certains éléments de contexte, 38 px dans la liste latérale, 46 px dans le centre de commande, 72 px dans les fiches et 148 px dans l’éditeur. À 38 ou 40 px, le visage peut bouger sans afficher la bulle d’attente. Le texte voisin est indispensable.

### Bible proposée par taille

| Taille | Rendu proposé | Mouvement proposé | Contrôle à effectuer |
|---|---|---|---|
| 16–24 px | Silhouette, couleur, yeux simplifiés ; texture retirée ; accessoire seulement s’il reste lisible | Statique par défaut dans les listes denses | Reconnaissance sans couleur seule ; aucun détail ne devient un bruit visuel |
| 40 px | Visage complet simplifié, accessoire net, contour adapté au fond | Mouvement bref lors d’un changement d’état | Nom et statut restent prioritaires ; pas de débordement sur les lignes voisines |
| 80 px | Matière discrète, microexpression, accessoire complet | Respiration lente et parole synchronisée si pertinente | Personnalité visible, proportions stables, halo contenu |
| 160 px et plus | Portrait détaillé ou scène de présentation | Expression délibérée, boucle courte ou pose statique | Rendu conforme à l’identité, composition adaptée au contexte |

Une taille d’avatar ne définit pas la taille de la cible tactile. La recommandation de `docs/DESIGN.md` pour les cibles tactiles reste à appliquer aux contrôles parents.

### Planche de contrôle requise

Montrer chaque profil de référence à 24, 40 et 80 px, en clair et en sombre, puis en niveaux de gris. Ajouter une forme étroite, une étoile, un triangle, une couleur libre très claire, une couleur très sombre et un avatar photo. Vérifier au repos, en attente, en parole et en erreur avec le statut extérieur proposé.

Une [première planche statique issue du vrai composant](../../design/experience/character-proof/index.html) couvre les trois familles et les trois définitions existantes de Juno, aux tailles 24/40/80 px sur clair et sombre. Tous les rendus sont au repos, les animations sont figées et aucune géométrie n’est redessinée. Les cas supplémentaires ci-dessus, l’inspection visuelle en navigateur et la validation des comportements restent à effectuer. La génération de cette planche ne constitue pas un test visuel déjà passé.

## 8. Mouvement et son

### Socle observé

Le web possède des couches distinctes pour le mouvement d’état, la déformation du corps et la parole. Il utilise un écouteur de pointeur partagé, limite les détails aux petites tailles et suspend les microgestes hors écran ou lorsque la page est cachée. Le clignement est aléatoire. La parole peut suivre le niveau audio réel.

La petite taille conserve une respiration lente. L’euphorie constitue une exception avec mouvements rapides et changements de couleurs même en liste. La valeur d’intensité est bornée avec un minimum effectif de `0.08` dans le rendu ; un réglage à zéro n’équivaut donc pas à un arrêt général.

### Limites du mouvement réduit

Le CSS arrête les animations et transitions sous `prefers-reduced-motion`. Les effets JavaScript consultent la préférence au démarrage, mais ne s’abonnent pas à son changement. Un réglage système changé pendant une session peut donc laisser des effets JavaScript déjà lancés actifs jusqu’à une nouvelle évaluation du composant.

Le réglage `still` coupe certains mouvements de repos. Il ne constitue pas un mode global sans mouvement : des expressions, microregards ou mouvements de bouche peuvent subsister. Les commandes de clignement et de suivi ne couvrent pas tous les gestes.

### Contrat proposé

| Mode | Comportement |
|---|---|
| **Calme**, défaut recommandé | Visages stables dans les listes ; respiration discrète aux grandes tailles ; transition courte quand un état change ; aucune compétition avec les contenus |
| **Expressif** | Microgestes et célébrations autorisés dans les limites du contexte ; statut opérationnel toujours visible |
| **Sans mouvement** | Pose statique par état ; pas de suivi du pointeur, clignement, transformation, halo pulsant ou boucle audio décorative |

Respecter immédiatement la préférence système, y compris lorsqu’elle change en cours de session. Prévoir un réglage de son séparé. La désactivation des sons conserve toutes les informations utiles par texte et icône. La célébration sonore ne doit pas être confondue avec une demande urgente.

**À valider :** maintien de l’euphorie, intensité par défaut, durée, son activé ou non par défaut et place de l’arc-en-ciel. Recommandation : conserver une célébration courte et optionnelle, avec une apparence calme dans les vues de supervision.

## 9. Parité mobile

| Dimension | Web observé | Mobile observé | Priorité proposée |
|---|---|---|---|
| Silhouettes | 20 | 20, reprises en SVG natif | Conserver un référentiel commun |
| Familles | Mascotte, Points, Muse | Le composant ne lit pas `character.type` | P0 : conserver l’identité choisie |
| États | 9 | 4 déclarés ; `stateOf()` ne renvoie que repos, travail et attente | P0 : contrat de statut partagé |
| Accessoires | 6 + aucun | Antenne, halo et pousse dessinés ; les autres ne sont pas rendus | P1 : même identité entre appareils |
| Visage | Yeux, bouche, joues | Yeux et bouche ; joues non utilisées | P1 |
| Réglages de mouvement | Plusieurs paramètres | Mouvement de travail/réflexion simplifié ; intensité et choix de repos non utilisés | P1 |
| Mouvement réduit | CSS et vérification JS initiale | Aucun traitement repéré dans `mobile/src` | P0 |
| Photo d’agent | Remplacement via `BotPhoto.tsx` | Aucun rendu équivalent dans le composant examiné | P1 |
| Cadrage | `viewBox="0 0 100 100"` | `viewBox="-8 -14 116 116"` | P1 : occupation visuelle à harmoniser |
| Accessibilité | Libellé du nom et de l’état | Composant décoratif, caché à l’accessibilité | Contrôler les noms et statuts sur les composants parents |

Cette matrice décrit les composants inspectés, sans prétendre valider toute l’expérience mobile en exécution.

## 10. Identité stable : nom, rôle, modèle et statut

| Élément | Ce qu’il identifie | Ce qu’il ne doit pas impliquer |
|---|---|---|
| Identifiant stable | Un agent ou un profil de référence | Un fournisseur de modèle |
| Nom | Manière de désigner cet agent | Une compétence ou une autorisation |
| Silhouette et couleur | Reconnaissance de l’agent | Son état de réussite, une urgence ou sa fiabilité |
| Rôle | Mission et instructions de travail | Un modèle précis ou une personnalité imposée |
| Modèle | Moteur sélectionné pour le travail | Un changement automatique de visage |
| Voix | Préférence d’interaction audio | Un métier, un genre ou une capacité déduits de l’apparence |
| Statut | Situation opérationnelle actuelle | Une émotion supposée du système |

Un casque peut contribuer à reconnaître Noé dans l’équipe de référence. Il ne signifie pas que ce bot possède obligatoirement une fonction téléphonique. Une couleur orange n’indique pas une alerte. Une Muse n’est pas un modèle plus puissant. Ces distinctions doivent rester visibles dans la fiche agent.

### Structure proposée de la fiche agent

1. Identité compacte : nom, rôle, avatar et état opérationnel avec action attendue si nécessaire.
2. Identité et comportement : instructions, métier, façon de répondre.
3. Apparence : famille, profils proposés, personnalisation avancée, aperçu 24/40/80 px et états.
4. Moteur et outils : modèle, effort, outils, limites et permissions.
5. Voix et mouvement : choix audio, mode calme/expressif/sans mouvement, sons séparés.

L’apparence est une préférence durable. Les réglages qui déterminent réellement ce que l’agent peut faire restent clairement identifiés.

## 11. Référentiel de production proposé

Chaque profil officiel doit posséder un manifeste versionné. Il peut reprendre les champs du contrat partagé, complétés par les informations de production nécessaires.

| Champ | Exemple ou règle |
|---|---|
| Identifiant | `juno_reference`, stable même si un libellé est traduit |
| Version | Version explicite de la définition artistique |
| Statut | Proposition, validé, remplacé ; avec décision datée lorsqu’elle existe |
| Nom et rôle d’exemple | Séparés de l’apparence |
| Famille et forme | Valeurs exactes du contrat partagé |
| Palette | Couleur nommée et valeurs contrôlées clair/sombre |
| Visage | Style d’yeux, proportions, bouche, joues |
| Accessoire | Un seul, géométrie et couleur fixées |
| Mouvement | Modes, amplitudes, durées et exceptions autorisées |
| Rendus | SVG par taille, pose statique, portrait conforme, cadrages |
| Sources | Configuration, prompt éventuel, paramètres connus, fichier source éditable s’il existe |
| Contrôles | Planche de tailles, états, thèmes et mouvement réduit |

**Proposé :** le manifeste alimente le produit, les exemples, la galerie et la promotion. Les images 3D sont ensuite produites à partir de la même définition. La chaîne de rendu promotionnelle existante est conservée et enrichie, plutôt que de maintenir des redessins indépendants.

## 12. Décisions et priorités

### P0 — cohérence de l’information

| Action | Résultat attendu | Vérification nécessaire |
|---|---|---|
| Séparer statut opérationnel et expression | Attente, erreur et pause restent lisibles pendant toute animation | Une célébration ne masque pas une demande d’intervention |
| Garder le statut avec une photo | Même information quelle que soit l’apparence | Nom, état, cause et action disponibles avec les quatre rendus |
| Aligner les familles sur mobile | L’agent garde son identité sur tous les appareils | Mascotte, Points et Muse correspondent au profil enregistré |
| Définir un vrai mode sans mouvement | Préférence accessible et immédiatement appliquée | Activation à l’ouverture et pendant une session ; absence de boucle JS/CSS active |

### P1 — identité et confort visuel

| Action | Décision recommandée |
|---|---|
| Fixer Juno de référence | Base galet indigo, grands yeux, visage chaleureux ; accessoires et proportions à valider |
| Fixer Points | Préférence pour le disque actuel du produit ; choix final à valider |
| Fixer Muse | Silhouette lumineuse stable, halo contenu, variantes claire/sombre explicites |
| Choisir le casting de communication | Conserver une équipe courte et définir les autres comme modèles métier |
| Harmoniser mobile et web | Accessoires, cadrage, visage et état communs |
| Composer la planche de tailles | 24/40/80 px, clair/sombre, statut extérieur |
| Clarifier marque et ambassadeur | Usage distinct du logo S, de Juno de référence et des agents personnels |

### P2 — production des images et exports

| Action | Livrable attendu |
|---|---|
| Produire les portraits conformes | Portraits alignés sur des profils validés, avec cadrages et fonds définis |
| Compléter les états | Écoute incluse dans les aperçus et exports |
| Refaire les exports de démonstration | Dimensions homogènes, légendes, boucle vérifiée et version source |
| Mettre les documents à jour | Note artistique, casting et README marketing cohérents avec le produit |

Ces priorités sont proposées pour organiser le travail. Elles ne déclarent pas les corrections effectuées et ne fixent pas un calendrier de livraison.

## 13. Six légendes prêtes pour le dossier visuel

Toutes ces images doivent être introduites comme **références existantes non approuvées**.

| Visuel | Légende courte |
|---|---|
| `docs/characters/juno_3d.jpg` | **Juno — la chaleur du personnage de référence, avant harmonisation avec l’application.** |
| `docs/characters/team_16x9.jpg` | **L’univers Sklubot — dix silhouettes réunies dans une scène chaleureuse.** |
| `docs/characters/palette_16x9.jpg` | **Onze couleurs d’identité — une gamme à stabiliser sur tous les supports.** |
| `docs/characters/type_dots_1x1.jpg` | **Points — une présence minimale dont la silhouette reste à aligner avec le produit.** |
| `docs/characters/type_muse_1x1.jpg` | **Muse — une présence lumineuse pour les moments de voix et de création.** |
| `docs/characters/states_sheet.jpg` | **Trois familles, huit états illustrés — l’écoute reste à ajouter aux exports.** |

Pour montrer le rendu actuel du produit dans la communication, ajouter séparément une affiche `marketing/promo/poster.png` avec la légende : **« L’équipe promotionnelle actuelle, rendue avec les vrais personnages de l’application. »** Cette affiche est elle aussi une référence non approuvée dans le cadre de cette bible.
