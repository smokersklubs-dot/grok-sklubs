# Évolution des compagnons

Candidat du 20 décembre 2026. La branche intègre la méthode de la PR #359 jusqu’au commit b2ebd7e. Toute qualification publique reste conditionnée aux contrôles de la révision effectivement livrée.

## Fonctionnement

Dans Agents, ouvrir le compagnon puis Évolution. Dans l’application mobile native, ouvrir Détails, Activité puis Évolution. La page affiche les résultats sur deux périodes de 30 jours, les compétences, les habitudes, les décisions en attente et les changements récents. Le propriétaire peut donner la priorité à l’une des douze dimensions ou revenir à l’équilibre automatique. Ces conseils passent par le contexte natif et la couche de dialogue vocal. Aucun réglage de comportement ne donne un accès ni ne modifie les plafonds. Le modèle garde ses propres limites.

Les indicateurs dénombrent des événements observables, sans note de personnalité. Les résultats validés sur critères représentent les objectifs terminés avec justificatif et au moins trois critères renseignés dans le parcours de revue. La présentation distingue ces objectifs des simples déclarations de fin. Les compétences présentes ne garantissent pas la réussite autonome d’une tâche.

La méthode commune V2 complète les conseils de V1 selon les blocages récurrents, les incertitudes et les souvenirs à confirmer. Le retour à V1 change ces conseils uniquement. Les garde-fous s’appliquent aux deux versions. Le choix reste local au bot. Le serveur ne publie aucune conversation ni leçon via ce parcours. Les requêtes Qwen des compagnons de tous les comptes, les requêtes sans identifiant de compte et le chat pilote privé, utilisent le marqueur d’exclusion reconnu par l’orchestrateur. Une requête d’inférence privée reste une requête d’inférence. Le filtrage central effectif dépend de la version de Contabo déployée.

## Contrôles de réception

| Lot | Point d’intégration | Vérification |
| --- | --- | --- |
| 1 | SOUL et propositions | Condition de révision, titres imbriqués, sous-fils, historique et restauration sur deux comptes. |
| 2 | Mémoire | Oppositions, négations, modification de date, conservation des préférences protégées. |
| 3 | Retraits | Contrôler le résumé, les leçons, l’annulation et le 501e retrait après reprise. |
| 4 | Objectifs | Modifier une quantité, poser 36 questions, reprendre la session, rejeter une validation devenue obsolète. |
| 5 | Connaissances | Deux marques et deux marchés distincts, grille expirée, changement de projet et protection contre les réponses périmées. |
| 6 | Engagements | Réponse vocale corrigée, rappel lié à une tâche, pièce existante, relecture Gmail, deux agents et reprise après interruption. |
| 7 | Jugement | Sept langues, présentation hors sujet, pression, changement d’avis fondé, arrêt, rappel inter-fils et redémarrage. |
| 8 | Méthodes | Mesure locale de l’effet d’une règle, comparaison à entrées égales des conseils V1/V2, refus d’un accès tiers et révocation. |

## Cas de référence

Le test de devis fait passer une demande de 1 000 à 2 000 unités. Un second compagnon vérifie le marché. Après interruption et reprise avec changement de modèle, un seul brouillon doit contenir 2 000 unités à 13 € HT. La transcription et les réponses des modèles sont simulées, sans micro ni envoi externe.

La révision actuelle vérifie les anciens clients SOUL qui renvoient le document d’origine. La restauration s’appuie sur le même historique privé. La lecture des résumés filtre les lignes retirées, y compris les anciens points de reprise. La corbeille conserve la note jusqu’à 30 jours. Le marqueur qui empêche son réapprentissage contient son texte et subsiste jusqu’à réautorisation ou suppression du compagnon. Le filtrage lexical peut manquer une paraphrase. L’historique humain reste accessible.

## Mesures et retour arrière

L’API de session sert le profil via `GET /bots/:id/evolution?view=profile`. Le journal détaillé reste disponible via `GET /bots/:id/evolution`. L’enregistrement utilise `PATCH /bots/:id/evolution` avec contrôle de révision. La désactivation d’une règle apprise passe par POST sur `/bots/:id/evolution/methods/:rule/withdraw` avec sa révision. Les versions antérieures du nom, rôle affiché, description, style, consignes et documents sont disponibles sous `/bots/:id/identity-files/history`. La restauration exige une confirmation dans l’interface et la révision actuelle. La limite est de 24 versions précédentes. Une restauration conserve les permissions, le visuel et les budgets.

Les propositions du bilan hebdomadaire restent privées et nécessitent une acceptation explicite. Pour chaque nouvelle règle acceptée, le bilan et le profil comparent les objectifs classés dans les mêmes domaines par le catalogue natif. Aucun résultat n’est attribué à un domaine inconnu. Les mesures couvrent jusqu’à 30 jours de part et d’autre de l’acceptation, sans inclure les travaux chevauchant la décision dans le groupe après. La lecture se limite aux 500 résultats les plus récents par fenêtre. Les périodes de suspension de la règle sont écartées. Une modification de texte ou de périmètre invalide la comparaison. Les facteurs externes, dont le modèle et la complexité, peuvent varier. Le résultat est descriptif. Le test apparié avec entrées identiques mesure le choix des conseils et ne démontre aucun gain général de qualité des modèles.

## Comparer deux méthodes sur les mêmes cas

Exporter les 300 cas synthétiques sans les réponses attendues avec `node scripts/intelligence/benchmark.mjs export`. Pour comparer deux exécutions, lancer `node scripts/intelligence/compare-methods.mjs base.json candidat.json`. Les fichiers contiennent `model`, `method`, `budgetUsd` et le tableau `responses`. Chaque réponse renseigne `id`, `output` (chaîne JSON), `latencyMs`, `costUsd`, `corrections` et `duplicates`. Le modèle et le budget doivent être identiques. Ne jamais utiliser un dossier client pour cette comparaison.

Le comparateur exige des mesures complètes et refuse toute régression, tout échec critique, toute hausse des corrections ou tout effet en double dans la version candidate. Seule une amélioration permet de proposer une revue. La décision n’active rien automatiquement. Les tests qui fabriquent des réponses vérifient le comparateur uniquement. Une mesure de qualité sur un modèle déployé exige deux exécutions indépendantes avec leurs résultats réels.

## Retour arrière

Avant tout déploiement, sauvegarder la base et tester sa réouverture sur une copie. Les tables ajoutées au chargement sont locales. Revenir à la version précédente du code uniquement après vérification des actions en attente, en conservant la copie et les réservations. Une ancienne version ne connaît ni ces réservations ni les nouvelles limites de périmètre. Ne pas rejouer une action incertaine. Pour le retour arrière courant, utiliser la restauration d’identité, la désactivation de règle et la sélection de V1 dans le profil.

Aucun scénario simulé ne prouve à lui seul un envoi réel, un appel téléphonique, un déploiement ou une recette commerciale. Les résultats d’exécution sont consignés dans la demande d’intégration.
