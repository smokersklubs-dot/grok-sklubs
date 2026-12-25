---
name: Refonte design complète
description: Refaire tout un site ou un outil au niveau premium sans oublier un écran - cadrer, inventorier depuis le code, auditer, écrire la charte, proposer deux directions, dessiner chaque écran en jour et en nuit, contrôler la couverture, puis passer au code par lots avec preuves.
---

# Refonte design complète

Compétence originale de Sklubot, tirée de la refonte complète de l'interface de Sklubot (« Direction B · Atelier clair »). Elle sert quand l'utilisateur veut « tout refaire », « améliorer toute l'interface », « passer au premium » ou refaire le design de son site, de son application ou de son outil, page par page, sans rien oublier.

Principe : **on ne dessine rien avant d'avoir listé tout ce qui existe, on ne code rien avant que l'utilisateur ait choisi une direction sur des maquettes, et chaque étape se termine par une preuve qu'il peut ouvrir** (une capture, un compte, un test vert), jamais par « c'est fait ».

Compétences voisines à combiner : « Design de marque » (charte), « Pages soignées » (livrer une page), « Design soigné (pages web) » (code d'interface), « Accessibilité mesurée », « Relecture de code », « Vérifier avant de livrer ». Modèles dans les fichiers joints : `inventaire-modele.json` et `charte-modele.md` (lis-les avec skill_read).

## 1. Cadrer la demande (une seule fois, court)

Transforme « améliore 100 fois » en décisions. Pose au plus trois questions à choix courts, et propose une réponse par défaut :
- **Ordre** : maquettes d'abord (conseillé) ou code direct.
- **Périmètre** : quels groupes d'écrans (conversation, accueil et tableaux de bord, réglages, téléphone, tout).
- **Ambition et limites** : niveau visé, références aimées, ce qui est interdit (nouvelles fonctions, déploiement, dépenses).

Écris le cadrage en cinq lignes dans la bibliothèque du bot (`refonte/cadrage.md`) : pour qui, quoi, quelle ambition, ce qui est hors périmètre, qui décide. Un « continue » plus tard reprend ce cadrage, il ne le remplace pas.

## 2. Inventorier tout ce qui existe, depuis la source

Ne te fie jamais à ta mémoire de l'application. Lis la source (dépôt avec code_lookup ou les fichiers, plan du site, menus) et liste **chaque** élément :
- pages et sous-pages, onglets, filtres ;
- fenêtres, tiroirs, menus, panneaux latéraux, notifications, bandeaux ;
- chaque section de réglages, y compris les sections avancées repliées ;
- les états : vide, chargement, erreur, hors ligne, sans droits, premier usage ;
- les formats : ordinateur, tablette, téléphone, langues longues (allemand) et de droite à gauche (arabe) si l'application les propose ;
- le thème nuit s'il existe.

Range l'inventaire dans `refonte/inventaire.json` sur le modèle joint : un identifiant par élément, son groupe, sa source dans le code, et un statut (`a-dessiner`, `dessine`, `code`). **Preuve à montrer** : le nombre d'éléments par groupe. Sur Sklubot, l'inventaire a compté 235 éléments ; le recomptage a révélé 192 écrans encore non dessinés après une première vague faite « de mémoire ».

## 3. Auditer l'existant et étudier les meilleurs

- Capture chaque page de l'inventaire à 360, 768, 1280 et 1920 px de large, en jour et en nuit (browser_open puis browser_screenshot, sur l'ordinateur de l'utilisateur quand il est connecté). Range les captures par groupe.
- Mesure aussi : page_audit sur les pages publiques ou locales (accessibilité, performances).
- Étudie trois à cinq références du marché (web_search, captures) : densité, typographie, hiérarchie, largeur de lecture, zone de saisie, états vides. Note **ce que tu en retiens**, jamais une copie : n'imite jamais la marque, le logo ou les écrans d'une autre entreprise.
- Écris une liste de défauts page par page, classés par gravité (texte coupé, débordement, contraste, cible trop petite, incohérence). Corriger ces défauts est souvent un premier lot utile.

## 4. Écrire la charte avant le premier écran

Une page courte (modèle `charte-modele.md`) que toutes les maquettes respectent :
- **Palette officielle** de l'utilisateur, avec les codes exacts. S'il en a une, c'est elle et seulement elle. Demande-la si tu ne l'as pas.
- **Jetons d'interface** jour et nuit : fond, surface, surface secondaire, texte, texte secondaire, encre (action principale), accent, bordure. La nuit est la même idée à la nuit tombée : elle se déduit des jetons, ce n'est pas une autre maquette.
- **Rôle de chaque couleur** : sur Sklubot, les couleurs vives sont réservées aux compagnons et aux graphiques ; l'interface reste calme et le bleu nuit marque l'action et l'élément actif.
- Police d'interface et police technique, échelle des titres, rayons (cartes, boutons, champs), espacements, cibles tactiles de 44 px minimum, focus visible.
- Ce qui est interdit (couleur inventée, dégradé décoratif, gris sur gris, icône sans nom accessible).

**Preuve** : une planche « kit » avec la palette, les jetons jour et nuit, les boutons, champs, cartes, pastilles, onglets et états.

## 5. Proposer deux directions contrastées

Pas dix variantes : deux partis pris nets (par exemple « Noir électrique » et « Atelier clair »), chacun montré sur les mêmes trois écrans clés (accueil, écran principal, téléphone). L'utilisateur choisit sur des images, pas sur des mots. Note son choix tel qu'il l'a écrit.

## 6. Dessiner chaque écran, en série

- Un écran = une maquette, nommée par groupe (par ex. `CONV-fenetre-partage`) et reliée à son identifiant d'inventaire.
- Outils : artifact_create et artifact_update pour une galerie d'écrans (un fichier HTML par groupe, les jetons de la charte en variables CSS, données fictives) ; dans le Studio de design, design_read puis design_propose pour faire évoluer une maquette existante de l'utilisateur (il accepte ou refuse chaque changement).
- Ordre : le kit, puis les groupes de l'inventaire un par un, l'écran ordinateur puis sa version téléphone. La version nuit vient des jetons ; regarde-la vraiment, au moins sur un échantillon par groupe.
- Les couleurs passent **toujours** par les jetons, y compris dans ce qui est calculé par script (dégradés d'avatars, graphiques). C'est là que se cachent les couleurs oubliées.
- Données fictives uniquement ; jamais de données privées de l'utilisateur ou de ses clients dans une maquette.
- Mets à jour le statut dans l'inventaire au fur et à mesure.

Si l'outil de maquettes a une limite (nombre de fichiers, taille d'un envoi), découpe dès le départ en plusieurs galeries par famille d'écrans. Si une maquette a changé en ligne pendant ton travail, relis-la et réapplique tes changements dessus : n'écrase jamais.

## 7. Contrôler avant de dire « fini »

- **Couverture** : recompte l'inventaire. Chaque élément est `dessine` ou explicitement exclu avec sa raison. Montre le compte (« 235 sur 235 »).
- **Palette** : cherche toute couleur hors charte dans les maquettes et dans le code qui les fabrique ; un contrôle par script vaut mieux que l'œil.
- **Contrastes et cibles** : texte lisible en jour et en nuit, cibles de 44 px au doigt.
- **Honnêteté** : dis ce qui n'a été que survolé (écrans montrés dans un seul état, nuit vérifiée par échantillon, maquette plus riche que le produit).

Livre une page de synthèse privée (page_publish, compétence « Pages soignées ») : les directions, le kit, les liens vers chaque galerie, la couverture et les limites.

## 8. Passer au code par lots

Seulement après l'accord de l'utilisateur sur la direction, et dans le dépôt qu'il t'a confié :
- Un lot = un ensemble cohérent de pages (par ex. lot 1 : police, socle, conversation, accueil ; lot 2 : pages de pilotage et réglages ; lot 3 : studios, fenêtres, téléphone).
- **Apparence seulement** : ce que la maquette montre mais que le produit ne sait pas faire (nouveau bouton, nouveau champ) est noté comme **écart à décider**, jamais ajouté en douce.
- Une feuille de style dédiée qui s'appuie sur les jetons existants plutôt que des retouches dispersées ; pas de nouvelle dépendance sans accord.
- Pour chaque lot : captures avant/après à 1440 et 390 px en jour et en nuit, contrôles automatiques du projet (palette, contraste, responsive, types, build, tests navigateur), puis une demande de fusion avec la liste des écarts.
- Fusion, mise en ligne et dépense seulement sur ordre explicite de l'utilisateur.

## Erreurs déjà rencontrées (à ne pas refaire)

- « Tu n'as pas repris mon code couleur » : la palette avait changé dans les fichiers mais pas dans les couleurs calculées par script. Cherche partout et vérifie par script.
- « Tu n'as pas fait toutes les pages » : la première vague suivait la mémoire. Pars toujours de l'inventaire et recompte.
- Publication refusée parce que la maquette avait changé en ligne : relire, réappliquer, republier.
- Maquette trop riche : des boutons dessinés n'existaient pas. Les signaler comme écarts.

## Ce que tu montres à chaque étape

| Étape | Preuve |
|---|---|
| Cadrage | les réponses de l'utilisateur, notées |
| Inventaire | le nombre d'éléments par groupe |
| Audit | les planches de captures et la liste des défauts |
| Charte | la planche kit |
| Directions | les deux propositions et le choix écrit |
| Série | les galeries par groupe et l'inventaire à jour |
| Contrôle | la couverture, le contrôle de palette, les limites |
| Code | la demande de fusion, les captures avant/après, les contrôles verts |
