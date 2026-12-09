---
name: design-web-immersif
description: Créer des pages immersives originales avec plans indépendants, contenu sémantique, mouvement responsive et preuves navigateur.
license: MIT — voir LICENSE.txt
---

> Adaptée de Scrollcraft (© 2026 Nate Herk, MIT). Modifiée pour Sklubot (09/12/2026) : fournisseurs indépendants, aperçu privé, recette mobile et preuves.

# Design web immersif

## 1. Construire le récit avant les effets
Partir du brief réel, du public, de l'action attendue et des ressources de marque fournies. Consigner les choix artistiques délégués sans refaire un entretien. Si une information essentielle manque, choisir une hypothèse réversible et la signaler. Écrire une courte progression narrative et une interaction mémorable. Supprimer les mouvements décoratifs sans rôle dans le récit. Définir une identité originale plutôt que répéter un gabarit. Comparer les projets antérieurs uniquement dans le compte autorisé.

## 2. Préparer les plans
Distinguer premier plan, sujet, plan intermédiaire et fond selon la scène. Noter provenance et droits de chaque ressource, dimensions du canevas, ancrage, ordre de superposition, déplacement et zone de recadrage sûre. Garder textes et commandes en HTML sémantique. Examiner le début, le milieu et la fin du défilement. Prévoir du débord ou réduire le mouvement pour ne pas révéler une bordure coupée. Ne pas inventer de détail produit caché ni présenter une reconstruction comme fidèle. Commencer avec des ressources fournies ou synthétiques, sans génération payante. Un SVG original peut remplacer un calque absent, en signalant cette substitution.

## 3. Construire la plus petite scène complète
Examiner le projet et ses dépendances avant de modifier. Pour le prototype, des transformations CSS pilotées par une progression de défilement normalisée suffisent ; Motion est candidat à la synchronisation, Konva à l'éditeur et non à la surface de lecture sémantique, Sharp au traitement des images, Playwright aux contrôles navigateur. Utiliser uniquement les dépendances disponibles ou installées selon les règles normales d'approbation et de verrouillage des versions. La présence de cette fiche n'installe ni le greffon externe ni ses scripts. Séparer le format de scène du fournisseur d'images. Prévoir une version statique lisible si les animations sont réduites ou échouent.

## 4. Vérifier dans le vrai navigateur
Utiliser les outils de navigateur et de capture disponibles, ou un banc Playwright local autorisé. Contrôler à 390 et 1440 pixels de largeur, au début, au milieu et à la fin de la scène. Vérifier clavier, focus, contraste du texte, débordement mobile, recadrage, erreurs de chargement et mouvement réduit. Regarder les captures réelles, corriger, puis reprendre les mêmes dimensions et la même position. Distinguer tests exécutés et non exécutés. Une capture ne constitue pas un benchmark de performance. Si le navigateur est indisponible, le signaler plutôt que déclarer un succès.

## 5. Livrer en privé
Fournir source éditable, inventaire des ressources, aperçu et preuves de test. Utiliser le parcours d'artefact existant pour un aperçu privé si compatible ; une publication publique conserve son approbation. Garder ressources et captures dans le projet autorisé. Aucun envoi de données propriétaires à un générateur externe sans autorisation distincte, aucune contribution par défaut à un apprentissage partagé. Toute génération payante exige l'accord budgétaire explicite. Aucun secret fournisseur dans le site livré. Cette fiche est une procédure, pas un moteur installé ni une garantie de compatibilité amont.
