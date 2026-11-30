# Vérification du dossier et du prototype Zouvane

Date : **30 novembre 2026, Europe/Paris**. Base du travail : `main` à `f5d099e646827b1c4db55907a88d000e23926372` ; ajouts PR #10 distingués au commit `6f5e59a886ff07a824d4da4df0072ee469afd5df`. PR #10 est toujours ouverte et non fusionnée lors du dernier contrôle.

## Vérifications documentaires

- La matrice contient **142 lignes, 142 identifiants uniques et 19 colonnes**, répartis dans 17 familles.
- Les huit colonnes originales sont identiques au catalogue source de PR #10, dans le même ordre. Les onze colonnes ajoutées décrivent provenance et présentation.
- Répartition conservée : **91 BASE, 16 AJOUT, 9 PARTIEL, 18 A_FAIRE, 8 EXTERNE**. Ces statuts ne certifient pas un déploiement ou une disponibilité fournisseur.
- Les **32 fichiers historiques** ont été vérifiés : chemins, dimensions, poids et empreintes SHA-256. Les 24 GIF ont chacun 36 images et une durée de 2 520 ms. La colonne `contexte_audit` distingue maintenant explicitement ce système historique.
- Les références de la bible historique et de l’architecture existent dans main ou PR #10, selon leur provenance.
- Les cinq nouveaux PNG et leurs empreintes sont consignés dans `design/experience/identity/README.md`. La planche est opaque ; les quatre portraits sont en RGBA avec alpha 0–255. Les prompts exacts sont archivés ; le prompt final de Tav remplace sa première tentative.
- Le repérage de noms est documenté dans `IDENTITE-DE-MARQUE.md`. Il ne constitue ni une recherche juridique d’antériorités ni une vérification des domaines disponibles.

## Planche des composants historiques

`design/experience/character-proof/index.html` contient **36 rendus SSR du vrai Character.tsx** : familles et variantes historiques à 24/40/80 pixels, clair et sombre. Les identifiants SVG sont uniques et leurs références résolues. Les styles injectés par le composant sont intégrés.

La page a été ouverte et inspectée dans le navigateur. Sa capture est `captures/historical-character-proof.jpg`. Les animations sont figées : cette preuve ne qualifie ni le suivi du pointeur, ni le clignement, ni l’audio, ni une application mobile native. Elle décrit l’ancien système Sklubot, pas les futures versions vectorielles d’Oru, Vek, Nim et Tav.

## Correction applicative ciblée

`TrajectoryCard.css` remplace le blanc littéral sur la couleur de marque par `var(--on-strong)`. La paire est ajoutée au contrôle de contraste existant.

Résultat observé : **102 paires valides (51 dans chacun des deux thèmes)**. L’étape active passe de **2,27:1 à 7,82:1 en sombre** ; elle reste à **5,80:1 en clair**. Ce correctif se trouve dans la branche de proposition ; aucun déploiement de l’application n’est affirmé.

## Vérification dans le navigateur

Le prototype autonome a été ouvert via l’aperçu officiel Sites. Les comportements suivants ont été vérifiés dans l’édition Zouvane :

| Parcours | Résultat observé |
| --- | --- |
| Identité et images | Les quatre agents apparaissent avec les nouveaux noms, rôles et portraits. Les cinq images se chargent. Le casting et les portraits sont lisibles sur les fonds inspectés, clairs et sombres. |
| Filtres des agents | Le filtre Exécution laisse une seule carte, Tav ; sa fiche s’ouvre avec son portrait, son rôle et l’état En pause. |
| Dialogue au clavier | Échap ferme la fiche d’agent. |
| Validation d’Oru | La proposition passe à Terminé et 100 %. La barre latérale affiche Oru Disponible lorsqu’aucune autre mission active ne lui est attribuée. |
| Mission neuve de Tav | À 0 %, aucun brief traité ni résultat accompli n’est annoncé. Le détail indique Brief à examiner et Aucun résultat pour l’instant. |
| Reprise de Tav | Reprendre fait passer la mission et le statut de Tav à En cours. Aucun travail serveur n’est lancé. |
| Onglets de l’atelier | Code s’ouvre ; Flèche droite sélectionne Versions et affiche ses trois choix. |
| Brouillon | Un texte saisi reste présent après navigation Conversations → Agents → Conversations, dans la même session. |
| Export HTML | Un téléchargement réel a été effectué. Le fichier final fait 3 304 octets pour l’exemple v3 inspecté ; il contient le même markup de prévisualisation, ses styles et sa version. |
| Formats | Inspection visuelle à 390 × 844, 768 × 1024 et 1440 × 900 pixels CSS ; vue longue 1440 × 1600 pour le casting complet. Les documents mobile et tablette inspectés n’ont pas de débordement horizontal. |

Le journal consulté ne contenait pas d’erreur provenant de l’application. Des messages d’une extension du navigateur ont été distingués de ceux du prototype ; ils ne sont pas attribués au code produit.

L’édition initiale Sklubot avait également permis de contrôler création locale de mission, pause/reprise, sélection de version, filtres des créations et désactivation d’une application d’exemple. Ces essais ne constituent pas une recette de fournisseurs ou de connecteurs réels.

## Défauts détectés et corrigés pendant cette vérification

1. **Empaquetage JavaScript** : les remplacements HTML interprétaient certains caractères spéciaux et l’hôte d’aperçu rencontrait des fermetures HTML dans des chaînes JavaScript. Les callbacks de remplacement et l’échappement des fermetures dans le script intégré corrigent ces deux causes. La syntaxe du script extrait du HTML final est valide.
2. **États des agents** : les valeurs auparavant fixes sont maintenant dérivées des missions, avec la priorité À valider → En cours → En pause → Disponible, commune à la barre latérale et aux fiches.
3. **Chronologie à 0 %** : les étapes non réalisées ne sont plus racontées comme des faits accomplis.
4. **Lecture mobile** : un espace est conservé lorsque le saut de ligne de la carte de décision disparaît. Le texte a été revérifié à 390 pixels.
5. **Export** : le premier fichier ne contenait que le texte de la page. L’onglet Code et le téléchargement utilisent désormais `previewSite()` et les règles CSS de prévisualisation, y compris les règles responsives, pour conserver la composition et la version choisie.
6. **Singulier** : le filtre d’image unique affiche « 1 création d’exemple ».

## Captures conservées

Les captures proviennent du navigateur et sont conservées sans retouche d’image dans `design/experience/captures`.

| Fichier | Vue |
| --- | --- |
| home-desktop-light.jpg | Accueil, viewport 1440 × 900, clair |
| atelier-desktop-dark.jpg | Discussion et aperçu, viewport 1440 × 900, sombre |
| agents-desktop-light.jpg | Équipe complète : extrait de 1440 × 1230 d’un viewport 1440 × 1600 |
| home-mobile-light.jpg | Accueil et décision, viewport 390 × 844, clair |
| agents-mobile-dark.jpg | Présentation de l’équipe, viewport 390 × 844, sombre |
| agent-profile-mobile-dark.jpg | Fiche de Tav, viewport 390 × 844, sombre |
| atelier-tablet-dark.jpg | Conversation et versions, viewport 768 × 1024, sombre |
| historical-character-proof.jpg | Planche historique des vrais composants, page complète |

Les vues du prototype montrent des scénarios fictifs, des budgets illustratifs et des résultats locaux. Les captures avant/après l’évolution de marque ne sont pas assimilées à des sessions de production.

## Dossier illustré

Le PDF final `ZOUVANE_Direction_Produit_2026-11-30.pdf` compte **32 pages** et **10 176 581 octets**. Les 32 pages ont été rendues avec Poppler et inspectées visuellement. Un en-tête de colonne coupé et une ponctuation isolée en début de ligne ont été corrigés ; les pages 12 et 30 ont été rendues et contrôlées à nouveau. Aucun chevauchement, texte coupé ou image étirée n’a été relevé sur les pages finales examinées. Le générateur reproductible est `design/experience/build_dossier.py` ; le PDF est livré séparément du dépôt.

## Publication du prototype

Le prototype a été publié avec succès le 30 novembre 2026, avec un accès privé réservé au propriétaire : [Zouvane — Marque, personnages et expérience](https://sklubot-experience-2026-11-30.guccimex.chatgpt.site).

Cette publication utilise le commit source Sites `e5e23c2c4487d23a02eaf8d533501463636113a5`. Le statut de déploiement retourné est `succeeded`. Elle porte sur le prototype de conception à données locales ; elle ne déploie ni le backend du produit, ni PR #10.

## Limites

Le prototype manipule uniquement des exemples locaux. Il ne qualifie pas les fournisseurs IA, l’authentification, les connecteurs, les budgets réels, la reprise backend ou une instance de production. Les 16 scénarios du dossier d’architecture sont des critères de réalisation future, pas 16 tests de production annoncés comme réussis.

Les concepts raster ne livrent ni modèles 3D, ni rig, ni animations, ni système vectoriel final. Le contrôle ciblé de contraste et les inspections visuelles ne constituent pas une certification WCAG complète. Aucun test sur téléphone physique ou lecteur d’écran n’est revendiqué.
