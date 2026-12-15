# Vérification de toutes les pages — 15 décembre 2026

Captures réelles de l'application (build web local, serveur local, données fictives : Léa, Juno, Nova, Atlas), format des
maquettes du propriétaire : 1320 × 826, clair, fr-FR. Script : `node scripts/shots-pages.mjs` (après `npm run build -w web`).

`compare-*.png` : à gauche la maquette Pixel Close (`docs/product/pixel-close-references`), à droite l'application.
Comparaison **visuelle**, pas une qualification pixel : les données ne sont pas les mêmes (la maquette montre 8 agents,
des missions et des incidents ; le compte de test est presque vide), donc `scripts/pixel_close.py` ne peut pas donner 0.

## Pages avec maquette

| Page | Ce qui correspond | Écarts visibles |
|---|---|---|
| 01 Accueil | onglets Synthèse…Annonces, titre + pastille, 4 indicateurs, Décisions, Incidents, Vue équipe, Capacité, Activité, Actions rapides | bandeau dégradé plus petit (coin droit seulement) ; pas de pastilles de tendance sur les indicateurs ; colonne gauche plus large dans la maquette |
| 02 Applications | titre, 4 indicateurs, Appareils et canaux, Services de création, À connecter, Ce que fait l'application | pastilles « +1 / Gérer / Opérationnel / Disponibles » absentes ; ordre des cartes Appareils / Services inversé |
| 03 Connaissances | recherche, Mémoire des agents, Mémoire de Juno, Fichiers | **carte Fichiers trop étroite : « Dossier d'équipe (~/team) » se casse sur 3 lignes** ; Collections, Notes, Archives, Qui lit quoi, Ajouter et régler absents quand il n'y a pas de données |
| 04 Missions | titre, 4 indicateurs, filtres, Vue d'ensemble, Charge par agent, Échéances | petites courbes des indicateurs absentes ; bouton filtres réglages absent |
| 05 Agents | titre, boutons, indicateurs, cartes d'agent (Discuter, Réglages, …), Compétences de l'équipe | cartes de compétences par domaine (Création de contenu, SEO…) remplacées par une liste ; section « Ce que l'équipe peut utiliser » en plus |
| 06 Atelier (création ouverte) | titre, Code / Brouillon / agent, Atelier + Enregistré, onglets Aperçu / Code / Versions, Éditer / Améliorer / Paramètres | boutons Partager / Enregistrer en haut absents ; sans version, pas d'aperçu ni d'Édition rapide (normal sans fichier) |

Écarts communs : la barre latérale de l'application n'a pas le bloc « CONVERSATIONS » (Au travail : 3, filtres Tous /
Non lus / T'attendent…) ni « PARTAGÉS AVEC MOI » quand le compte n'a pas ces données ; le texte de l'application est un peu
plus grand que celui des maquettes.

## Pages sans maquette

07 Conversations, 08 Décisions (À valider), 06 Créations (liste « Documents partagés »), 10 Automatisations, 11 Social
Studio : elles n'ont pas l'en-tête dégradé + indicateurs des pages ci-dessus (sauf Social Studio, déjà proche). Des
maquettes Higgsfield dans la même direction artistique ont été faites pour elles : `docs/product/mockups-higgsfield/`.

## Corrigé pendant la vérification

- Agenda : les titres longs des échéances se cassaient mot par mot dans la colonne du jour ; ils tiennent maintenant sur
  une ligne avec « … » (titre complet au survol).

## Limites

- Données fictives et compte presque vide : beaucoup d'écarts viennent des données, pas de l'interface.
- Rien n'a été modifié dans les pages autres que l'Agenda.
