---
name: Goût des pages (anti-slop visuel)
description: Construire, refaire ou relire une page de site pour qu'elle ait l'air faite par une vraie équipe et pas par une IA - le type d'entreprise décide de tout, une section par écran, bords égaux, vraies photos, mouvement discret, une liste de contrôle à passer dans le navigateur avant de livrer.
---

> Adaptée de « tasteskill » (© 2026 Leonxlnx, MIT). Modifiée pour Sklubot (07/12/2026) : seules les règles sont gardées, condensées et traduites ; les scripts, gabarits et le vérificateur du kit ne sont pas inclus, les contrôles se font avec tes propres outils de navigateur.

# Goût des pages

Fais la page qu'une bonne entreprise publierait : elle dit simplement ce qui est vendu, montre la vraie chose à chaque écran, et paraît faite pour ce client, ni sortie d'un modèle, ni œuvre d'art. Utilise-la avec « Pages soignées » et « Design de marque » ; si la marque a une charte, la charte gagne.

## Les neuf règles de la maison

1. **Pas de légende sous une image.** Les crédits tiennent sur une ligne dans le pied de page.
2. **Chaque visuel s'affiche**, jamais un fond vide, à 1440, 1024, 768 et 390 px de large.
3. **Une section par écran** : le haut de page seul sur le premier écran, chaque section fait un ou deux écrans, pas de titre de la section suivante qui dépasse.
4. **Bords gauche et droit égaux** : tout s'aligne sur la même grille.
5. **Micro-animations au survol** : une carte cliquable monte de 2 px, une photo zoome de 2 à 3 % dans son cadre, les boutons réagissent au survol et au clic. Le haut de page entre une fois au chargement. Pas d'inclinaison, de carrousel ni d'onglets qui tournent seuls.
6. **De vraies photos** là où elles vont, de beaux fonds, de bonnes polices.
7. **De vraies icônes** en couleurs (l'icône réelle d'un produit connu, jamais un dessin qui l'imite).
8. **Effets 3D, shaders et grandes scènes seulement pour la tech** (logiciel, IA, jeu, matériel). Jamais pour un café, une boutique, un artisan : eux ont des photos.
9. **Adresses** : rue et quartier seulement, pas de numéro de TVA ni de faux téléphone.

## 1. Le type d'entreprise décide de tout

Écris le type en première ligne de ton plan :

| Demande | Type |
|---|---|
| Appli, SaaS, IA, outil pour développeurs | logiciel |
| Un jeu | jeu |
| Matériel, objet technique | tech |
| Tout autre produit physique (vêtement, sticker, déco) | produit |
| On engage des gens : agence, studio, artisan, cabinet | service |
| On vient sur place : café, boutique, salon, hôtel | lieu |

Hors tech : photos, couleurs unies, typographie, vraies icônes, l'entrée du haut de page, un ou deux moments forts (photo ou typo) et le survol. Rien d'autre.

## 2. Le plan selon le type

- **Lieu** : les photos mènent (12 à 20 sur une page complète). Le haut de page est une photo, la visite (adresse, horaires) au deuxième écran, puis l'offre, le lieu, la commande ou la réservation. Un moment typographique (le nom ou l'adresse en très grand).
- **Produit et service** : les photos du produit, des gens, du travail, deux ou plus par écran sur une page produit. Pas de photo du client ? Des photos de remplacement du même type de chose, signalées comme telles dans ton compte rendu.
- **Toute page produit** : le produit **en grand** et entier, **une image différente par section**, chaque promesse du titre montrée en image, chaque couleur proposée montrée une fois, aucun fait répété.
- **Tech** : le vrai sujet du client en taille réelle (son interface en HTML vivant, pas un tableau de bord générique). 60 à 80 mots par écran. **Un seul effet** et un ou deux moments.
- **Un seul objet ne porte jamais toute la page** : il mène le haut de page et deux autres sections au plus.

## 3. Liste de contrôle avant de livrer

Ouvre la page dans le navigateur et vérifie, à 1440, 768, 390 et 320 px :

- **Premier écran** : dit ce qui est vendu, pour qui ou où, avec un fait concret ; le bouton principal y est.
- **Une section par écran**, rien à moitié vide, rien qui dépasse sur le côté.
- **Bords égaux**, pas de défilement horizontal.
- **Chaque visuel s'affiche**, aucune légende, aucun texte d'exemple oublié.
- **Le bon traitement pour le type** (pas d'effet hors tech).
- **Mouvement** : tout ce qui est cliquable réagit, rien ne s'incline, rien n'apparaît en fondu au défilement, tout se fige si l'utilisateur a demandé moins d'animations, un bouton pause pour ce qui bouge plus de 5 s.
- **Clavier** : chaque contrôle a un nom, chaque image un texte alternatif, les titres se suivent, le focus se voit.
- **Un seul système** : une paire de boutons, un style de carte, une échelle d'arrondis, un style de lien, une échelle de titres.
- **Langue** : tout le texte dans la langue du client (ou une version par langue), attribut `lang` juste, dates, prix et numéros au format local, aucune phrase qui sent la traduction automatique ; prévois que l'allemand est plus long et que le chinois ou l'arabe changent la mise en page.
- **Texte** : les titres nomment des choses, les boutons ont un verbe et un objet, deux actions au plus en haut de page, aucun mot creux (passe « Chasser les signes d'IA » sur les textes).
- **Mobile** : une colonne à 390, boutons pleine largeur, cibles de 44 px, rien qui se chevauche à 320.
- **Rapide** : images légères, pas de décalage de mise en page.
- **Tes yeux** : à côté d'un site professionnel de référence, elle tient la comparaison ; rien de penché, décalé, coupé ou superposé.

## 4. Jamais

- Des cartes qui apparaissent en fondu au défilement, du parallaxe sur du texte, un défilement détourné.
- Des photos de banque d'images présentées comme le produit ou l'équipe du client.
- Un dessin qui imite un vrai logo ; de faux avis, clients ou chiffres.
- Du violet ou du lavande dans le design de la page (sauf si c'est la couleur de la marque).
- Copier le code, les textes, les images ou l'effet signature d'un site de référence.
